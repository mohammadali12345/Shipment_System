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

// Work lists people need with no connection stay on the device for a day (normally a list is dropped five minutes
// after its page is closed, and was then missing when the connection was lost).
const DAY = 24 * 60 * 60 * 1000
for (const queryKey of [['depot'], ['driver-money', 'mine'], ['deliveries', { queue: 'todo' }], ['deliveries', { queue: 'done' }]]) {
  queryClient.setQueryDefaults(queryKey, { gcTime: DAY })
}
