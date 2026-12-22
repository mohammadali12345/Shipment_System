import { newClientMutationId } from '../api/client'
import type { CreateCustomerInput } from '../api/customers'
import type { CreateReceivingInput } from '../api/receivings'
import { enqueueItem, listActiveQueueItems, updateQueueItem } from './queueStore'
import type { QueueItem, QueueOperation } from './types'
import { isTempId, newTempId } from './types'
import { isQueueableOperation } from './actionRegistry'
import { getOfflineEnabled } from './preferences'

export function canQueueOffline(): boolean {
  return getOfflineEnabled() && (!navigator.onLine || !window.__SHIP_API_REACHABLE)
}

export async function voidOrThrowIfFinancial(): Promise<never> {
  throw new Error('This financial operation requires a connection to the server.')
}

export async function enqueueCustomerCreate(
  input: CreateCustomerInput,
  user: { id: string; email: string },
): Promise<{ queued: true; tempId: string; queueId: string }> {
  if (!getOfflineEnabled()) {
    throw new Error('Offline queue is disabled in Settings.')
  }
  const clientMutationId = newClientMutationId()
  const tempId = newTempId('customer')
  const item: QueueItem = {
    id: crypto.randomUUID(),
    operation: 'CUSTOMER_CREATE',
    payload: { ...input },
    clientMutationId,
    tempEntityId: tempId,
    userId: user.id,
    userEmail: user.email,
    createdAt: new Date().toISOString(),
    retryCount: 0,
    status: 'PENDING',
  }
  await enqueueItem(item)
  window.dispatchEvent(new CustomEvent('ship-erp-queue-changed'))
  return { queued: true, tempId, queueId: item.id }
}

export async function enqueueReceivingCreate(
  input: CreateReceivingInput,
  user: { id: string; email: string },
): Promise<{ queued: true; tempId: string; queueId: string }> {
  if (!getOfflineEnabled()) {
    throw new Error('Offline queue is disabled in Settings.')
  }
  // Keep the form's id: an online save whose answer was lost may already be recorded, and the same id is recorded once.
  const clientMutationId = input.clientMutationId ?? newClientMutationId()
  const tempId = newTempId('receiving')
  const dependsOnTempIds = isTempId(input.customerId) ? [input.customerId] : undefined
  const item: QueueItem = {
    id: crypto.randomUUID(),
    operation: 'RECEIVING_CREATE',
    // Nobody is there to answer "is this another delivery?" when the queue is sent, so that question is left out.
    payload: { ...input, duplicateCheck: undefined },
    clientMutationId,
    tempEntityId: tempId,
    dependsOnTempIds,
    userId: user.id,
    userEmail: user.email,
    createdAt: new Date().toISOString(),
    retryCount: 0,
    status: 'PENDING',
  }
  await enqueueItem(item)
  window.dispatchEvent(new CustomEvent('ship-erp-queue-changed'))
  return { queued: true, tempId, queueId: item.id }
}

/** A carton count made with no connection: kept with the time it was made, so it never replaces a newer count. */
export async function enqueueDepotCount(
  input: { shipmentId: string; receivedParcels: number; damagedParcels: number; cartons?: number[]; note?: string },
  user: { id: string; email: string },
): Promise<void> {
  if (!getOfflineEnabled()) {
    throw new Error('Offline queue is disabled in Settings.')
  }
  const now = new Date().toISOString()
  // Counting the same goods again replaces the count that was not sent yet.
  for (const old of await listActiveQueueItems()) {
    if (old.operation === 'DEPOT_COUNT' && old.userId === user.id && old.payload.shipmentId === input.shipmentId && old.status !== 'SYNCING') {
      await updateQueueItem(old.id, { status: 'CANCELLED' })
    }
  }
  const { shipmentId, receivedParcels, damagedParcels, cartons, note } = input
  await enqueueItem({
    id: crypto.randomUUID(),
    operation: 'DEPOT_COUNT',
    payload: { shipmentId, receivedParcels, damagedParcels, cartons, note, countedAt: now },
    clientMutationId: newClientMutationId(),
    userId: user.id,
    userEmail: user.email,
    createdAt: now,
    retryCount: 0,
    status: 'PENDING',
  })
  window.dispatchEvent(new CustomEvent('ship-erp-queue-changed'))
}

export function assertQueueableOperation(op: QueueOperation): void {
  if (!isQueueableOperation(op)) {
    throw new Error('Operation is not available offline.')
  }
}

declare global {
  interface Window {
    __SHIP_API_REACHABLE?: boolean
  }
}
