import { QueryClient, onlineManager } from '@tanstack/react-query'

// The data library assumes "online" when the app starts and only learns otherwise from a later offline event.
// Opened with no connection, every page then tried to load and showed an error instead of the saved lists.
if (typeof navigator !== 'undefined') onlineManager.setOnline(navigator.onLine)

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => {
        if (error && typeof error === 'object' && 'status' in error) {
          const status = (error as { status: number }).status
          if (status === 401 || status === 403 || status === 404) return false
        }
        return failureCount < 2
      },
    },
    mutations: {
      retry: false,
      // Never hold a save while the browser is offline. Holding it left the button on "Saving…" forever, kept
      // offline saving (customers, goods received) from queueing the work, and would have sent a money change
      // later by surprise. Each save now runs at once: it is queued where that is allowed, otherwise it fails
      // with "needs a connection".
      networkMode: 'always',
    },
  },
})
