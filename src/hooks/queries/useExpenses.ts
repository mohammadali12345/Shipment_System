import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { expensesApi, type CreateExpenseInput } from '../../api/expenses'
import type { ExpenseListParams } from '../../api/types'
import { ONLINE_REQUIRED, assertOnlineForMutation } from '../../offline/requireOnline'
import { queryKeys } from './keys'

export function useExpenses(filters: ExpenseListParams = {}) {
  return useQuery({
    queryKey: queryKeys.expenses.list(filters as Record<string, unknown>),
    queryFn: ({ signal }) => expensesApi.list({ ...filters, signal }),
    placeholderData: (prev) => prev,
  })
}

export function useCreateExpense() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: CreateExpenseInput) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return expensesApi.create(input)
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] })
      if (variables.loadId) {
        queryClient.invalidateQueries({ queryKey: queryKeys.loads.detail(variables.loadId) })
        queryClient.invalidateQueries({ queryKey: ['loads'] })
      }
      if (variables.driverId) {
        queryClient.invalidateQueries({ queryKey: queryKeys.drivers.all })
        queryClient.invalidateQueries({ queryKey: ['driver'] })
      }
      if (variables.employeeId) {
        queryClient.invalidateQueries({ queryKey: queryKeys.employees.all })
        queryClient.invalidateQueries({ queryKey: ['employee'] })
      }
    },
  })
}
