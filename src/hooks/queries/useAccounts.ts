import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  accountsApi,
  type CreateTransferInput,
  type RecordChargeInput,
  type RecordPaymentInput,
} from '../../api/accounts'
import type { AccountLedgerParams, AccountListParams } from '../../api/types'
import { ONLINE_REQUIRED, assertOnlineForMutation } from '../../offline/requireOnline'
import { queryKeys } from './keys'

export function useAccounts(filters: AccountListParams = {}) {
  return useQuery({
    queryKey: queryKeys.accounts.list(filters as Record<string, unknown>),
    queryFn: ({ signal }) => accountsApi.list({ ...filters, signal }),
    placeholderData: (prev) => prev,
  })
}

export function useAccountLedger(accountId: string | undefined, filters: AccountLedgerParams = {}) {
  return useQuery({
    queryKey: queryKeys.accounts.ledger(accountId ?? '', filters as Record<string, unknown>),
    queryFn: ({ signal }) => accountsApi.ledger(accountId!, { ...filters, signal }),
    enabled: Boolean(accountId),
    placeholderData: (prev) => prev,
  })
}

export function useRecordPayment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: RecordPaymentInput) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return accountsApi.recordPayment(input)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] })
      queryClient.invalidateQueries({ queryKey: ['account-ledger'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.all })
      queryClient.invalidateQueries({ queryKey: ['customer'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.merchantsDomain.all })
      queryClient.invalidateQueries({ queryKey: ['merchant'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all })
      queryClient.invalidateQueries({ queryKey: ['settlements'] })
    },
  })
}

export function useRecordCharge() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: RecordChargeInput) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return accountsApi.recordCharge(input)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] })
      queryClient.invalidateQueries({ queryKey: ['account-ledger'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.all })
      queryClient.invalidateQueries({ queryKey: ['customer'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.merchantsDomain.all })
      queryClient.invalidateQueries({ queryKey: ['merchant'] })
    },
  })
}

export function useCreateTransfer() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: CreateTransferInput) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return accountsApi.createTransfer(input)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] })
      queryClient.invalidateQueries({ queryKey: ['account-ledger'] })
    },
  })
}
