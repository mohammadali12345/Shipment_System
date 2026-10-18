import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  shipmentsApi,
  type AssignShipmentsToLoadInput,
  type CreateShipmentInput,
  type UpdateShipmentInput,
} from '../../api/shipments'
import type { ShipmentListParams } from '../../api/types'
import { queryKeys } from './keys'

export function useShipments(filters: ShipmentListParams = {}) {
  return useQuery({
    queryKey: queryKeys.shipments.list(filters),
    queryFn: ({ signal }) => shipmentsApi.list({ ...filters, signal }),
    placeholderData: (prev) => prev,
  })
}

export function useShipment(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.shipments.detail(id ?? ''),
    queryFn: ({ signal }) => shipmentsApi.get(id!, signal),
    enabled: Boolean(id),
  })
}

export function useCreateShipment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateShipmentInput) => shipmentsApi.create(input),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['shipments'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.detail(data.customerId) })
    },
  })
}

export function useShipmentEditPolicy(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.shipments.editPolicy(id ?? ''),
    queryFn: ({ signal }) => shipmentsApi.editPolicy(id!, signal),
    enabled: Boolean(id),
  })
}

export function useShipmentDeleteEligibility(id: string | undefined, enabled = false) {
  return useQuery({
    queryKey: queryKeys.shipments.deleteEligibility(id ?? ''),
    queryFn: ({ signal }) => shipmentsApi.deleteEligibility(id!, signal),
    enabled: Boolean(id) && enabled,
  })
}

export function useUpdateShipment(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateShipmentInput) => shipmentsApi.update(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shipments'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.shipments.detail(id) })
    },
  })
}

export function useConfirmShipment(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => shipmentsApi.confirm(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shipments'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.shipments.detail(id) })
    },
  })
}

export function useArchiveShipment(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => shipmentsApi.archive(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shipments'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.shipments.detail(id) })
    },
  })
}

export function useRestoreShipment(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => shipmentsApi.restore(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shipments'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.shipments.detail(id) })
    },
  })
}

export function useDeleteShipment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => shipmentsApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shipments'] })
    },
  })
}

export function useAssignShipmentsToLoad() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: AssignShipmentsToLoadInput) => shipmentsApi.assignToLoad(input),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['shipments'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.loads.detail(variables.loadId) })
      queryClient.invalidateQueries({ queryKey: ['loads'] })
      queryClient.invalidateQueries({ queryKey: ['receivings'] })
    },
  })
}

export function useUnassignShipmentsFromLoad() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: AssignShipmentsToLoadInput) => shipmentsApi.unassignFromLoad(input),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['shipments'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.loads.detail(variables.loadId) })
      queryClient.invalidateQueries({ queryKey: ['loads'] })
      queryClient.invalidateQueries({ queryKey: ['receivings'] })
    },
  })
}
