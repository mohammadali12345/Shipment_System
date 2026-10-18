import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  employeesApi,
  type CreateEmployeeInput,
  type RecordAdvanceInput,
  type RecordRepaymentInput,
  type UpdateEmployeeInput,
} from '../../api/employees'
import type { EmployeeListParams } from '../../api/types'
import { ONLINE_REQUIRED, assertOnlineForMutation } from '../../offline/requireOnline'
import { queryKeys } from './keys'

export function useEmployeesList(filters: EmployeeListParams = {}) {
  return useQuery({
    queryKey: queryKeys.employees.list(filters as Record<string, unknown>),
    queryFn: ({ signal }) => employeesApi.list({ ...filters, signal }),
    placeholderData: (prev) => prev,
  })
}

export function useEmployee(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.employees.detail(id ?? ''),
    queryFn: ({ signal }) => employeesApi.get(id!, signal),
    enabled: Boolean(id),
  })
}

export function useCreateEmployee() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateEmployeeInput) => employeesApi.create(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all })
      queryClient.invalidateQueries({ queryKey: ['accounts'] })
    },
  })
}

export function useUpdateEmployee(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateEmployeeInput) => employeesApi.update(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all })
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.detail(id) })
    },
  })
}

export function useRecordAdvance() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: RecordAdvanceInput) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return employeesApi.recordAdvance(input)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all })
      queryClient.invalidateQueries({ queryKey: ['employee'] })
      queryClient.invalidateQueries({ queryKey: ['accounts'] })
      queryClient.invalidateQueries({ queryKey: ['account-ledger'] })
      queryClient.invalidateQueries({ queryKey: ['settlements'] })
    },
  })
}

export function useRecordRepayment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: RecordRepaymentInput) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return employeesApi.recordRepayment(input)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all })
      queryClient.invalidateQueries({ queryKey: ['employee'] })
      queryClient.invalidateQueries({ queryKey: ['accounts'] })
      queryClient.invalidateQueries({ queryKey: ['account-ledger'] })
      queryClient.invalidateQueries({ queryKey: ['settlements'] })
    },
  })
}
