import { useOffline } from '../app/providers/OfflineProvider'
import { useApp } from '../app/providers/AppProvider'

export function useOnlineOnlyAction() {
  const { browserOnline, apiReachable } = useOffline()
  const { showToast } = useApp()

  const requireOnline = (): boolean => {
    if (navigator.onLine && apiReachable) return true
    showToast('This financial operation requires a connection to the server.', 'error')
    return false
  }

  return { requireOnline, isOnline: browserOnline && apiReachable }
}
