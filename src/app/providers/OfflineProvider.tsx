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
import { getCurrentUserId } from '../../offline/offlineIdentity'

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
    // Only the signed-in person's own saved work is shown and counted.
    const me = getCurrentUserId()
    const items = await listActiveQueueItems()
    setQueueItems(me ? items.filter((i) => i.userId === me) : [])
  }, [])

  const probeApi = useCallback(async (): Promise<boolean> => {
    if (!navigator.onLine) {
      setApiReachable(false)
      window.__SHIP_API_REACHABLE = false
      return false
    }
    const ok = await checkApiHealth()
    setApiReachable(ok)
    window.__SHIP_API_REACHABLE = ok
    return ok
  }, [])

  // Work already saved is always sent, even if offline saving was switched off in Settings afterwards.
  const triggerSync = useCallback(async () => {
    await runSyncQueue()
    await refreshQueue()
  }, [refreshQueue])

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
    // Every check that finds the server answering also sends any saved work. This covers the cases where the
    // browser never reported "offline" (Wi-Fi with no internet, the server asleep) and the app was reopened later.
    const probeAndSend = () => void probeApi().then((ok) => (ok ? triggerSync() : undefined))
    probeAndSend()
    const interval = window.setInterval(probeAndSend, 30_000)
    void refreshQueue()
    const unsub = subscribeSync((s) => setSyncing(s.syncing))
    const onQueue = () => void refreshQueue()
    window.addEventListener('ship-erp-queue-changed', onQueue)
    const onPref = () => setOfflineEnabledState(getOfflineEnabled())
    window.addEventListener('ship-erp-offline-pref-changed', onPref)
    // Sign-in changed: show that person's saved work and send it if the server answers.
    const onUser = () => {
      void refreshQueue()
      probeAndSend()
    }
    window.addEventListener('ship-erp-user-changed', onUser)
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
      window.removeEventListener('ship-erp-user-changed', onUser)
    }
  }, [probeApi, refreshQueue, triggerSync])

  // Failed items still wait to be sent (they are tried again on every send), so they count as waiting too.
  const pendingCount = queueItems.filter((i) => i.status === 'PENDING' || i.status === 'SYNCING' || i.status === 'FAILED').length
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
