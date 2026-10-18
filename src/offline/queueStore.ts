import { getOfflineDb } from './idb'
import type { QueueItem, QueueStatus } from './types'

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000

export async function enqueueItem(item: QueueItem): Promise<void> {
  const db = await getOfflineDb()
  await db.put('mutation_queue', item)
}

export async function updateQueueItem(id: string, patch: Partial<QueueItem>): Promise<void> {
  const db = await getOfflineDb()
  const existing = await db.get('mutation_queue', id)
  if (!existing) return
  await db.put('mutation_queue', { ...existing, ...patch })
}

export async function getQueueItem(id: string): Promise<QueueItem | undefined> {
  const db = await getOfflineDb()
  return db.get('mutation_queue', id)
}

export async function listQueueItems(status?: QueueStatus): Promise<QueueItem[]> {
  const db = await getOfflineDb()
  if (status) {
    return db.getAllFromIndex('mutation_queue', 'by-status', status)
  }
  return db.getAll('mutation_queue')
}

export async function listActiveQueueItems(): Promise<QueueItem[]> {
  const all = await listQueueItems()
  return all.filter((i) => ['PENDING', 'SYNCING', 'FAILED', 'CONFLICT'].includes(i.status))
}

export async function purgeOldSynced(): Promise<number> {
  const db = await getOfflineDb()
  const all = await db.getAll('mutation_queue')
  const cutoff = Date.now() - RETENTION_MS
  let removed = 0
  for (const item of all) {
    if (item.status === 'SYNCED' && new Date(item.createdAt).getTime() < cutoff) {
      await db.delete('mutation_queue', item.id)
      removed++
    }
  }
  return removed
}

export async function setTempIdMapping(tempId: string, serverId: string, kind: string): Promise<void> {
  const db = await getOfflineDb()
  await db.put('temp_id_map', { tempId, serverId, kind, mappedAt: new Date().toISOString() })
}

export async function resolveTempId(tempId: string): Promise<string | undefined> {
  const db = await getOfflineDb()
  const row = await db.get('temp_id_map', tempId)
  return row?.serverId
}
