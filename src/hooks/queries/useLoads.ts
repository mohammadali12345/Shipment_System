import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { loadsApi, type CreateLoadInput, type UpdateLoadInput } from '../../api/loads'
import type { LoadListParams } from '../../api/types'
import { queryKeys } from './keys'

export function useLoads(filters: LoadListParams = {}) {
  return useQuery({
    queryKey: queryKeys.loads.list(filters),
    queryFn: ({ signal }) => loadsApi.list({ ...filters, signal }),
    placeholderData: (prev) => prev,
  })
}

export function useLoad(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.loads.detail(id ?? ''),
    queryFn: ({ signal }) => loadsApi.get(id!, signal),
    enabled: Boolean(id),
  })
}

export function useCreateLoad() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateLoadInput) => loadsApi.create(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['loads'] })
    },
  })
}

export function useUpdateLoad(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateLoadInput) => loadsApi.update(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.loads.detail(id) })
      queryClient.invalidateQueries({ queryKey: ['loads'] })
    },
  })
}

export function useUpdateLoadStatus(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (status: 'PREPARING' | 'LOADING' | 'ON_THE_WAY' | 'ARRIVED' | 'UNLOADING' | 'READY_FOR_DELIVERY' | 'CLOSED') =>
      loadsApi.updateStatus(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.loads.detail(id) })
      queryClient.invalidateQueries({ queryKey: ['loads'] })
      queryClient.invalidateQueries({ queryKey: ['deliveries'] })
      queryClient.invalidateQueries({ queryKey: ['depot'] })
    },
  })
}

export function useProcessLoadArrival(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => loadsApi.processArrival(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.loads.detail(id) })
      queryClient.invalidateQueries({ queryKey: ['loads'] })
      queryClient.invalidateQueries({ queryKey: ['shipments'] })
      queryClient.invalidateQueries({ queryKey: ['deliveries'] })
      queryClient.invalidateQueries({ queryKey: ['depot'] })
      queryClient.invalidateQueries({ queryKey: ['receivings'] })
      queryClient.invalidateQueries({ queryKey: ['customer'] })
    },
  })
}
