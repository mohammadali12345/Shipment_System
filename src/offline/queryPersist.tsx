import { PersistQueryClientProvider, removeOldestQuery } from '@tanstack/react-query-persist-client'
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister'
import type { ReactNode } from 'react'
import { queryClient } from '../app/providers/QueryProvider'

const persister = createSyncStoragePersister({
  storage: window.localStorage,
  key: 'ship_erp_query_cache',
  throttleTime: 2000,
  // When the device's storage is full, drop the oldest lists instead of saving nothing at all.
  retry: removeOldestQuery,
})

/**
 * Query roots that MUST NOT be persisted offline.
 * Documented for Phase J.1 cache security review.
 */
export const BLOCKED_PERSIST_ROOT_KEYS = new Set([
  'accounts',
  'account-ledger',
  'reports',
  'expenses',
  'settlements',
  'dashboard',
  'collections',
  'auth',
  'import-jobs',
  'settings',
])

/** Roots allowed for continuity when previously fetched online. */
export const ALLOWED_PERSIST_ROOT_KEYS = [
  'customers',
  'customer',
  'areas',
  'goods-types',
  'currencies',
  'airports-ports',
  'pricing-rules',
  'merchants',
  'merchants-domain',
  'merchant',
  'employees',
  'employee',
  'drivers',
  'driver',
  'receivings',
  'receiving',
  'shipments',
  'shipment',
  'loads',
  'load',
  'deliveries',
  'delivery',
  // Depot work, and the driver's own money (read only: money is never changed offline).
  'depot',
  'driver-money',
] as const

export function shouldPersistQuery(queryKey: readonly unknown[]): boolean {
  const root = String(queryKey[0] ?? '')
  if (BLOCKED_PERSIST_ROOT_KEYS.has(root)) return false
  // Detail views must not be restored from localStorage — they go stale after edits.
  if (root === 'customer' && queryKey.length >= 2) return false
  if (root === 'driver-money' && queryKey[1] !== 'mine') return false
  // Each search would keep another copy of the same customers.
  if (root === 'depot' && queryKey[1] === 'customers' && queryKey[2]) return false
  return (ALLOWED_PERSIST_ROOT_KEYS as readonly string[]).includes(root)
}

export function PersistedQueryProvider({ children }: { children: ReactNode }) {
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: 1000 * 60 * 60 * 24,
        dehydrateOptions: {
          shouldDehydrateQuery: (query) =>
            query.state.status === 'success' && shouldPersistQuery(query.queryKey),
        },
      }}
    >
      {children}
    </PersistQueryClientProvider>
  )
}
