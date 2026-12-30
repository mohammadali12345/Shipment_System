import { useQuery } from '@tanstack/react-query'
import { cashboxesApi, type CashboxPurpose } from '../../api/cashboxes'

/**
 * Cashboxes the signed-in user may pick. Office staff only see their own office, except for a purpose with a fixed
 * office: customers always pay into Lebanon, merchants are always paid from Turkey.
 */
export function useCashboxes(options: { enabled?: boolean; purpose?: CashboxPurpose } = {}) {
  return useQuery({
    queryKey: ['cashboxes', options.purpose ?? 'all'],
    queryFn: ({ signal }) => cashboxesApi.list(options.purpose, signal),
    staleTime: 15_000,
    enabled: options.enabled ?? true,
  })
}
