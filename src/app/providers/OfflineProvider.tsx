import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { checkApiHealth } from '../../api/client'
import { listActiveQueueItems } from '../../offline/queueStore'
import { runSyncQueue, subscribeSync } from '../../offline/syncEngine'
import type { QueueItem } from '../../offline/types'
import { getOfflineEnabled } from '../../offline/preferences'

interface OfflineContextValue {
  offlineEnabled: boolean
  browserOnline: boolean
  apiReachable: boolean
  syncing: boolean
  pendingCount: number
  queueItems: QueueItem[]
  refreshQueue: () => Promise<void>
  triggerSync: () => Promise<void>
  usingCachedData: boolean
}

const OfflineContext = createContext<OfflineContextValue | null>(null)

export function OfflineProvider({ children }: { children: ReactNode }) {
  const [browserOnline, setBrowserOnline] = useState(navigator.onLine)
  const [apiReachable, setApiReachable] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [queueItems, setQueueItems] = useState<QueueItem[]>([])
  const [offlineEnabled, setOfflineEnabledState] = useState(getOfflineEnabled())

  const refreshQueue = useCallback(async () => {
    const items = await listActiveQueueItems()
    setQueueItems(items)
  }, [])

  const probeApi = useCallback(async () => {
    if (!navigator.onLine) {
      setApiReachable(false)
      window.__SHIP_API_REACHABLE = false
      return
    }
    const ok = await checkApiHealth()
    setApiReachable(ok)
    window.__SHIP_API_REACHABLE = ok
  }, [])

  const triggerSync = useCallback(async () => {
    if (!offlineEnabled) return
    await runSyncQueue()
    await refreshQueue()
  }, [offlineEnabled, refreshQueue])

  useEffect(() => {
    const onOnline = () => {
      setBrowserOnline(true)
      void probeApi().then(() => triggerSync())
    }
    const onOffline = () => {
      setBrowserOnline(false)
      setApiReachable(false)
      window.__SHIP_API_REACHABLE = false
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    void probeApi()
    const interval = window.setInterval(probeApi, 30_000)
    void refreshQueue()
    const unsub = subscribeSync((s) => setSyncing(s.syncing))
    const onQueue = () => void refreshQueue()
    window.addEventListener('ship-erp-queue-changed', onQueue)
    const onPref = () => setOfflineEnabledState(getOfflineEnabled())
    window.addEventListener('ship-erp-offline-pref-changed', onPref)
    const onApiUnreachable = () => {
      setApiReachable(false)
      window.__SHIP_API_REACHABLE = false
    }
    window.addEventListener('ship-erp-api-unreachable', onApiUnreachable)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      window.clearInterval(interval)
      unsub()
      window.removeEventListener('ship-erp-queue-changed', onQueue)
      window.removeEventListener('ship-erp-offline-pref-changed', onPref)
      window.removeEventListener('ship-erp-api-unreachable', onApiUnreachable)
    }
  }, [probeApi, refreshQueue, triggerSync])

  const pendingCount = queueItems.filter((i) => i.status === 'PENDING' || i.status === 'SYNCING').length
  const usingCachedData = offlineEnabled && (!browserOnline || !apiReachable)

  const value = useMemo(
    () => ({
      offlineEnabled,
      browserOnline,
      apiReachable,
      syncing,
      pendingCount,
      queueItems,
      refreshQueue,
      triggerSync,
      usingCachedData,
    }),
    [
      offlineEnabled,
      browserOnline,
      apiReachable,
      syncing,
      pendingCount,
      queueItems,
      refreshQueue,
      triggerSync,
      usingCachedData,
    ],
  )

  return <OfflineContext.Provider value={value}>{children}</OfflineContext.Provider>
}

export function useOffline() {
  const ctx = useContext(OfflineContext)
  if (!ctx) throw new Error('useOffline must be used within OfflineProvider')
  return ctx
}
