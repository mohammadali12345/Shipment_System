import { useQuery } from '@tanstack/react-query'
import { workApi, type WorkArea } from '../../api/work'

/** Queue counts for a department workspace. Refreshes every minute and whenever the window regains focus. */
export function useWorkSummary(area: WorkArea, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['work', 'summary', area],
    queryFn: ({ signal }) => workApi.summary(area, signal),
    refetchInterval: 60_000,
    enabled: options.enabled ?? true,
  })
}
