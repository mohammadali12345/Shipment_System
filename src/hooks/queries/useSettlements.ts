import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { settlementsApi, type CreateSettlementInput } from '../../api/settlements'
import type { SettlementListParams } from '../../api/types'
import { ONLINE_REQUIRED, assertOnlineForMutation } from '../../offline/requireOnline'
import { queryKeys } from './keys'

export function useSettlements(filters: SettlementListParams = {}) {
  return useQuery({
    queryKey: queryKeys.settlements.list(filters as Record<string, unknown>),
    queryFn: ({ signal }) => settlementsApi.list({ ...filters, signal }),
    placeholderData: (prev) => prev,
  })
}

export function useCreateSettlement() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: CreateSettlementInput) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return settlementsApi.create(input)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settlements'] })
      queryClient.invalidateQueries({ queryKey: ['accounts'] })
      queryClient.invalidateQueries({ queryKey: ['account-ledger'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all })
      queryClient.invalidateQueries({ queryKey: queryKeys.drivers.all })
    },
  })
}
