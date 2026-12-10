import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  deliveriesApi,
  type AssignDriverInput,
  type PlanOptions,
  type UpdateDeliveryStatusInput,
} from '../../api/deliveries'
import type { DeliveryListParams } from '../../api/types'
import { queryKeys } from './keys'

export function useWarehouseDistribution(params: { driverId?: string; loadId?: string; status?: string } = {}) {
  return useQuery({
    queryKey: ['warehouse-distribution', params],
    queryFn: ({ signal }) => deliveriesApi.warehouseDistribution(params, signal),
    placeholderData: (prev) => prev,
  })
}

/** `live`: never trust the saved copy, and keep up with the depot while the page is open (a driver waiting for the handover). */
export function useDeliveries(filters: DeliveryListParams = {}, { live = false }: { live?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.deliveries.list(filters),
    queryFn: ({ signal }) => deliveriesApi.list({ ...filters, signal }),
    placeholderData: (prev) => prev,
    ...(live ? { staleTime: 0, refetchInterval: 20_000, refetchOnWindowFocus: 'always' as const } : {}),
  })
}

export function useDelivery(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.deliveries.detail(id ?? ''),
    queryFn: ({ signal }) => deliveriesApi.get(id!, signal),
    enabled: Boolean(id),
  })
}

export function useAssignDriver() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: AssignDriverInput) =>
      input.deliveryIds.length === 1
        ? deliveriesApi.assignDriver(input.deliveryIds[0]!, input.driverId, input.overrideReason, input.reason).then((d) => [d])
        : deliveriesApi.bulkAssignDriver(input).then((r) => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['deliveries'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.drivers.all })
      queryClient.invalidateQueries({ queryKey: ['driver'] })
      queryClient.invalidateQueries({ queryKey: ['loads'] })
      queryClient.invalidateQueries({ queryKey: ['customer'] })
    },
  })
}

export function usePlanDriver() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ deliveryIds, driverId, ...options }: { deliveryIds: string[]; driverId: string | null } & PlanOptions) =>
      deliveriesApi.bulkPlanDriver(deliveryIds, driverId, options),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['deliveries'] })
    },
  })
}

export function usePlanShipmentDriver() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ shipmentIds, driverId, ...options }: { shipmentIds: string[]; driverId: string | null } & PlanOptions) =>
      deliveriesApi.bulkPlanShipmentDriver(shipmentIds, driverId, options),
    onSuccess: () => {
      for (const key of [['loads'], ['load'], ['shipments']]) queryClient.invalidateQueries({ queryKey: key })
    },
  })
}

export function useSetDriverEarning() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ deliveryId, amount }: { deliveryId: string; amount: string }) =>
      deliveriesApi.setDriverEarning(deliveryId, amount),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['deliveries'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.deliveries.detail(variables.deliveryId) })
      queryClient.invalidateQueries({ queryKey: queryKeys.drivers.all })
      queryClient.invalidateQueries({ queryKey: ['driver'] })
    },
  })
}

export function useUpdateDeliveryStatus() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ deliveryId, input }: { deliveryId: string; input: UpdateDeliveryStatusInput }) =>
      deliveriesApi.updateStatus(deliveryId, input),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['deliveries'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.deliveries.detail(variables.deliveryId) })
      queryClient.invalidateQueries({ queryKey: queryKeys.drivers.all })
      queryClient.invalidateQueries({ queryKey: ['driver'] })
      queryClient.invalidateQueries({ queryKey: ['customer'] })
    },
  })
}
