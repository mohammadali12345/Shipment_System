import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  deliveriesApi,
  type AssignDriverInput,
  type PlanOptions,
  type UpdateDeliveryStatusInput,
} from '../../api/deliveries'
import type { DeliveryListParams } from '../../api/types'
import { queryKeys } from './keys'
import { refreshMoney } from './refreshMoney'

export function useWarehouseDistribution(params: { driverId?: string; loadId?: string; status?: string } = {}) {
  return useQuery({
    queryKey: ['warehouse-distribution', params],
    queryFn: ({ signal }) => deliveriesApi.warehouseDistribution(params, signal),
    placeholderData: (prev) => prev,
  })
}

export function useDeliveries(filters: DeliveryListParams = {}, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.deliveries.list(filters),
    queryFn: ({ signal }) => deliveriesApi.list({ ...filters, signal }),
    placeholderData: (prev) => prev,
    enabled,
  })
}

const DRIVER_PAGE_SIZE = 100
/**
 * All of a driver's own jobs in one list: every job still to do, or the finished ones page by page (`pages`).
 * Kept on the device, so the list also opens with no connection.
 */
export function useDriverJobs(queue: 'todo' | 'done', pages = Infinity) {
  const page = (n: number) => ({
    queryKey: queryKeys.deliveries.list({ queue, page: n, pageSize: DRIVER_PAGE_SIZE }),
    queryFn: ({ signal }: { signal: AbortSignal }) => deliveriesApi.list({ queue, page: n, pageSize: DRIVER_PAGE_SIZE, signal }),
    staleTime: 0,
    refetchInterval: queue === 'todo' ? 20_000 : 60_000,
    refetchOnWindowFocus: 'always' as const,
  })
  const first = useQuery(page(1))
  const totalPages = first.data?.pagination.totalPages ?? 1
  const more = useQueries({ queries: Array.from({ length: Math.max(0, Math.min(pages, totalPages) - 1) }, (_, i) => page(i + 2)) })
  const seen = new Set<string>()
  // A job can move between two pages while they load: show it once.
  const jobs = [first, ...more].flatMap((q) => q.data?.data ?? []).filter((d) => !seen.has(d.id) && Boolean(seen.add(d.id)))
  return { jobs, total: first.data?.pagination.total ?? 0, hasMore: totalPages > pages, first, incomplete: more.some((q) => !q.data) }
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
    onSuccess: () => refreshMoney(queryClient),
  })
}

export function useUpdateDeliveryStatus() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ deliveryId, input }: { deliveryId: string; input: UpdateDeliveryStatusInput }) =>
      deliveriesApi.updateStatus(deliveryId, input),
    // Finishing a delivery also books the driver's earning.
    onSuccess: () => refreshMoney(queryClient),
  })
}
