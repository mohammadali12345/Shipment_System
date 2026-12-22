import { ApiError, apiRequest, checkApiHealth, hasSession } from '../api/client'
import type { CreateCustomerInput } from '../api/customers'
import { queryClient } from '../app/providers/QueryProvider'
import { queryKeys } from '../hooks/queries/keys'
import {
  listActiveQueueItems,
  purgeOldSynced,
  setTempIdMapping,
  updateQueueItem,
  resolveTempId,
} from './queueStore'
import type { QueueItem } from './types'
import { isTempId } from './types'
import { clearFormDraft } from './formDrafts'
import { getCurrentUserId } from './offlineIdentity'

type SyncListener = (state: { syncing: boolean; lastError?: string }) => void

let listeners: SyncListener[] = []
let syncInProgress = false

export function subscribeSync(listener: SyncListener): () => void {
  listeners.push(listener)
  return () => {
    listeners = listeners.filter((l) => l !== listener)
  }
}

function notify(partial: { syncing: boolean; lastError?: string }) {
  for (const l of listeners) l(partial)
}

/** Sort so CUSTOMER_CREATE runs before dependent RECEIVING_CREATE. */
function sortByDependency(items: QueueItem[]): QueueItem[] {
  const rank = (op: QueueItem['operation']) => (op === 'CUSTOMER_CREATE' ? 0 : 1)
  return [...items].sort((a, b) => {
    const r = rank(a.operation) - rank(b.operation)
    if (r !== 0) return r
    return a.createdAt.localeCompare(b.createdAt)
  })
}

async function processCustomerCreate(item: QueueItem): Promise<void> {
  const payload = item.payload as unknown as CreateCustomerInput & { clientMutationId?: string }
  const body = { ...payload, clientMutationId: item.clientMutationId }
  const created = await apiRequest<{ id: string; code: string }>('/customers', { method: 'POST', body })
  if (item.tempEntityId) {
    await setTempIdMapping(item.tempEntityId, created.id, 'customer')
  }
  await updateQueueItem(item.id, {
    status: 'SYNCED',
    serverEntityId: created.id,
    lastError: undefined,
  })
  clearFormDraft('customer-new')
}

async function processReceivingCreate(item: QueueItem): Promise<'synced' | 'deferred'> {
  const payload = { ...item.payload } as Record<string, unknown>
  const customerId = typeof payload.customerId === 'string' ? payload.customerId : ''

  if (isTempId(customerId)) {
    const resolved = await resolveTempId(customerId)
    if (!resolved) {
      // Keep PENDING — never send temp ID to the API.
      await updateQueueItem(item.id, {
        status: 'PENDING',
        lastError: 'Waiting for customer sync before receiving can upload.',
      })
      return 'deferred'
    }
    payload.customerId = resolved
  }

  for (const dep of item.dependsOnTempIds ?? []) {
    const resolved = await resolveTempId(dep)
    if (!resolved) {
      await updateQueueItem(item.id, {
        status: 'PENDING',
        lastError: 'Waiting for related offline record to sync.',
      })
      return 'deferred'
    }
  }

  // Align HTML date inputs / empty description with API expectations.
  if (typeof payload.description !== 'string' || !payload.description.trim()) {
    payload.description = 'Goods received'
  }
  if (typeof payload.receivedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.receivedAt)) {
    payload.receivedAt = `${payload.receivedAt}T00:00:00.000Z`
  }

  const created = await apiRequest<{ id: string }>('/receivings', {
    method: 'POST',
    body: { ...payload, clientMutationId: item.clientMutationId },
  })
  await updateQueueItem(item.id, {
    status: 'SYNCED',
    serverEntityId: created.id,
    lastError: undefined,
  })
  return 'synced'
}

async function processDepotCount(item: QueueItem): Promise<void> {
  const { shipmentId, ...body } = item.payload
  await apiRequest(`/depot/shipments/${String(shipmentId)}/check`, { method: 'POST', body })
  await updateQueueItem(item.id, { status: 'SYNCED', serverEntityId: String(shipmentId), lastError: undefined })
}

async function processItem(item: QueueItem): Promise<'synced' | 'deferred'> {
  await updateQueueItem(item.id, { status: 'SYNCING', lastError: undefined })
  try {
    switch (item.operation) {
      case 'CUSTOMER_CREATE':
        await processCustomerCreate(item)
        return 'synced'
      case 'RECEIVING_CREATE':
        return processReceivingCreate(item)
      case 'DEPOT_COUNT':
        await processDepotCount(item)
        return 'synced'
      default:
        throw new Error(`Unknown operation ${item.operation}`)
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Sync failed'
    let status: QueueItem['status'] = 'FAILED'
    if (e instanceof ApiError) {
      if (e.status === 409) status = 'CONFLICT'
      if (e.status === 401) {
        await updateQueueItem(item.id, {
          status: 'PENDING',
          lastError: 'Sign in required to sync.',
        })
        throw e
      }
      if (e.status === 403) {
        status = 'FAILED'
      }
    }
    await updateQueueItem(item.id, {
      status,
      retryCount: item.retryCount + 1,
      lastError: message,
      conflictDetail: status === 'CONFLICT' ? message : undefined,
    })
    throw e
  }
}

export async function runSyncQueue(): Promise<{ synced: number; failed: number; deferred: number }> {
  if (syncInProgress) return { synced: 0, failed: 0, deferred: 0 }
  if (!hasSession()) {
    notify({ syncing: false, lastError: 'Sign in required to sync.' })
    return { synced: 0, failed: 0, deferred: 0 }
  }
  if (!getCurrentUserId()) return { synced: 0, failed: 0, deferred: 0 }
  if (!navigator.onLine) return { synced: 0, failed: 0, deferred: 0 }
  const healthy = await checkApiHealth()
  if (!healthy) return { synced: 0, failed: 0, deferred: 0 }

  const lockName = 'ship-erp-sync-queue'
  if (navigator.locks) {
    return navigator.locks.request(lockName, async () => executeSync())
  }
  return executeSync()
}

async function executeSync(): Promise<{ synced: number; failed: number; deferred: number }> {
  syncInProgress = true
  notify({ syncing: true })
  let synced = 0
  let failed = 0
  let deferred = 0
  try {
    // Recover items left SYNCING after a crashed/interrupted prior run.
    for (const stuck of await listActiveQueueItems()) {
      if (stuck.status === 'SYNCING') {
        await updateQueueItem(stuck.id, { status: 'PENDING', lastError: 'Recovered interrupted sync.' })
      }
    }
    const items = sortByDependency(
      // Only this person's own work: someone else's saved items wait until they sign in on this device again.
      (await listActiveQueueItems()).filter(
        (i) => (i.status === 'PENDING' || i.status === 'FAILED') && i.userId === getCurrentUserId(),
      ),
    )
    for (const item of items) {
      try {
        const result = await processItem(item)
        if (result === 'deferred') deferred++
        else synced++
      } catch (e) {
        failed++
        if (e instanceof ApiError && e.status === 401) break
      }
    }
    await purgeOldSynced()
    await queryClient.invalidateQueries({ queryKey: queryKeys.customers.all })
    await queryClient.invalidateQueries({ queryKey: ['receivings'] })
    if (items.some((i) => i.operation === 'DEPOT_COUNT')) await queryClient.invalidateQueries({ queryKey: ['depot'] })
  } finally {
    syncInProgress = false
    notify({ syncing: false })
  }
  return { synced, failed, deferred }
}

export async function discardQueueItem(id: string): Promise<void> {
  await updateQueueItem(id, { status: 'CANCELLED' })
}

export async function retryQueueItem(id: string): Promise<void> {
  await updateQueueItem(id, { status: 'PENDING', lastError: undefined })
  await runSyncQueue()
}
