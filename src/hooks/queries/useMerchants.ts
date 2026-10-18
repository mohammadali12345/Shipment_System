import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  merchantsApi,
  type CreateMerchantInput,
  type UpdateMerchantInput,
} from '../../api/merchants'
import type { MerchantListParams } from '../../api/types'
import { queryKeys } from './keys'

export function useMerchantsList(filters: MerchantListParams = {}) {
  return useQuery({
    queryKey: queryKeys.merchantsDomain.list(filters as Record<string, unknown>),
    queryFn: ({ signal }) => merchantsApi.list({ ...filters, signal }),
    placeholderData: (prev) => prev,
  })
}

export function useMerchant(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.merchantsDomain.detail(id ?? ''),
    queryFn: ({ signal }) => merchantsApi.get(id!, signal),
    enabled: Boolean(id),
  })
}

export function useCreateMerchant() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateMerchantInput) => merchantsApi.create(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.merchantsDomain.all })
      queryClient.invalidateQueries({ queryKey: ['accounts'] })
    },
  })
}

export function useMerchantDeleteEligibility(id: string | undefined, enabled = false) {
  return useQuery({
    queryKey: [...queryKeys.merchantsDomain.detail(id ?? ''), 'delete-eligibility'] as const,
    queryFn: ({ signal }) => merchantsApi.deleteEligibility(id!, signal),
    enabled: Boolean(id) && enabled,
  })
}

export function useDeleteMerchant() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => merchantsApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.merchantsDomain.all })
    },
  })
}

export function useUpdateMerchant(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateMerchantInput) => merchantsApi.update(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.merchantsDomain.all })
      queryClient.invalidateQueries({ queryKey: queryKeys.merchantsDomain.detail(id) })
      queryClient.invalidateQueries({ queryKey: ['merchant'] })
    },
  })
}
