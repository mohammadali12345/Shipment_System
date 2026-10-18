import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  driversApi,
  type CreateDriverInput,
  type UpdateDriverInput,
} from '../../api/drivers'
import type { DriverListParams } from '../../api/types'
import { queryKeys } from './keys'

export function useDriversList(filters: DriverListParams = {}, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.drivers.list(filters),
    queryFn: ({ signal }) => driversApi.list({ ...filters, signal }),
    placeholderData: (prev) => prev,
    enabled: options.enabled ?? true,
  })
}

export function useDriver(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.drivers.detail(id ?? ''),
    queryFn: ({ signal }) => driversApi.get(id!, signal),
    enabled: Boolean(id),
  })
}

export function useCreateDriver() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateDriverInput) => driversApi.create(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.drivers.all })
    },
  })
}

export function useUpdateDriver(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateDriverInput) => driversApi.update(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.drivers.all })
      queryClient.invalidateQueries({ queryKey: queryKeys.drivers.detail(id) })
    },
  })
}
