import { useQuery } from '@tanstack/react-query'
import { cashboxesApi } from '../../api/cashboxes'

/** Cashboxes the signed-in user may pick. Office staff only see their own office. */
export function useCashboxes(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['cashboxes'],
    queryFn: ({ signal }) => cashboxesApi.list(signal),
    staleTime: 15_000,
    enabled: options.enabled ?? true,
  })
}
