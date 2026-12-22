export type QueueStatus = 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED' | 'CONFLICT' | 'CANCELLED'

export type QueueOperation = 'CUSTOMER_CREATE' | 'RECEIVING_CREATE' | 'DEPOT_COUNT'

export interface QueueItem {
  id: string
  operation: QueueOperation
  payload: Record<string, unknown>
  clientMutationId: string
  tempEntityId?: string
  /** Temp IDs that must resolve before this item can sync (e.g. local:customer:…). */
  dependsOnTempIds?: string[]
  userId: string
  userEmail?: string
  createdAt: string
  retryCount: number
  status: QueueStatus
  lastError?: string
  serverEntityId?: string
  conflictDetail?: string
}

export type ConnectivityPhase =
  | 'online'
  | 'browser-offline'
  | 'api-unreachable'
  | 'syncing'

export const TEMP_ID_PREFIX = 'local:'

export function isTempId(id: string): boolean {
  return id.startsWith(TEMP_ID_PREFIX)
}

export function newTempId(kind: 'customer' | 'receiving'): string {
  return `${TEMP_ID_PREFIX}${kind}:${crypto.randomUUID()}`
}
