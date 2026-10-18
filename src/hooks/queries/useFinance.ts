import { useMutation, useQueryClient } from '@tanstack/react-query'
import { financeApi, type RecordPaymentInput } from '../../api/finance'
import type { CreateExpenseInput } from '../../api/expenses'
import { ONLINE_REQUIRED, assertOnlineForMutation } from '../../offline/requireOnline'
import { queryKeys } from './keys'

export function useRecordPayment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: RecordPaymentInput) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return financeApi.recordPayment(input)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] })
      queryClient.invalidateQueries({ queryKey: ['account-ledger'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.all })
      queryClient.invalidateQueries({ queryKey: ['customer'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.merchantsDomain.all })
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all })
      queryClient.invalidateQueries({ queryKey: ['settlements'] })
    },
  })
}

export function useCreateExpense() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: CreateExpenseInput) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return financeApi.createExpense(input)
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] })
      if (variables.loadId) {
        queryClient.invalidateQueries({ queryKey: queryKeys.loads.detail(variables.loadId) })
        queryClient.invalidateQueries({ queryKey: ['loads'] })
      }
    },
  })
}
