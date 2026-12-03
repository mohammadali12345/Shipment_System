import { apiRequest, buildQuery } from './client'
import type {
  ApiDeliveryDetail,
  ApiDeliveryListItem,
  DeliveryListParams,
  DeliveryListSummary,
  PaginatedResponse,
} from './types'

export interface AssignDriverInput {
  deliveryIds: string[]
  driverId: string
  overrideReason?: string
  /** Required when a delivery already has another driver (kept in the audit). */
  reason?: string
}

export interface PlanOptions {
  /** Planned delivery day (YYYY-MM-DD); null clears it; leave out to keep it. */
  plannedDeliveryDate?: string | null
  reason?: string
}

export interface UpdateDeliveryStatusInput {
  status: 'READY' | 'ASSIGNED' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED' | 'DELAYED' | 'RESCHEDULED' | 'CANCELLED' | 'RETURNED'
  failureReason?: string
  /** Why (Delayed, Rescheduled, Cancelled, Returned). */
  reason?: string
  /** New planned day (YYYY-MM-DD) for Rescheduled. */
  rescheduledFor?: string
  overrideReason?: string
}

export type DeliveryListResponse = PaginatedResponse<ApiDeliveryListItem> & {
  summary: DeliveryListSummary
}

export const deliveriesApi = {
  list: (params: DeliveryListParams = {}) =>
    apiRequest<DeliveryListResponse>(
      `/deliveries${buildQuery({
        queue: params.queue,
        page: params.page,
        pageSize: params.pageSize,
        search: params.search,
        status: params.status,
        paymentStatus: params.paymentStatus,
        driverId: params.driverId,
        areaId: params.areaId,
        loadId: params.loadId,
        customerId: params.customerId,
        method: params.method,
        assignment: params.assignment,
        view: params.view,
      })}`,
      { signal: params.signal },
    ),

  get: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDeliveryDetail>(`/deliveries/${id}`, { signal }),

  assignDriver: (deliveryId: string, driverId: string, overrideReason?: string, reason?: string) =>
    apiRequest<ApiDeliveryListItem>(`/deliveries/${deliveryId}/assign-driver`, {
      method: 'POST',
      body: { driverId, overrideReason, reason },
    }),

  bulkAssignDriver: (input: AssignDriverInput) =>
    apiRequest<{ data: ApiDeliveryListItem[] }>('/deliveries/bulk-assign-driver', {
      method: 'POST',
      body: input,
    }),

  /** Plans a driver for shipments whose load has not arrived yet; nothing is activated. */
  bulkPlanShipmentDriver: (shipmentIds: string[], driverId: string | null, options: PlanOptions = {}) =>
    apiRequest<{ data: Array<{ id: string; plannedDriverId: string | null }> }>('/deliveries/bulk-plan-shipment-driver', {
      method: 'POST',
      body: { shipmentIds, driverId, ...options },
    }),

  bulkPlanDriver: (deliveryIds: string[], driverId: string | null, options: PlanOptions = {}) =>
    apiRequest<{ data: ApiDeliveryListItem[] }>('/deliveries/bulk-plan-driver', {
      method: 'POST',
      body: { deliveryIds, driverId, ...options },
    }),

  updateStatus: (deliveryId: string, input: UpdateDeliveryStatusInput) =>
    apiRequest<ApiDeliveryListItem>(`/deliveries/${deliveryId}/status`, {
      method: 'PATCH',
      body: input,
    }),

  setDriverEarning: (deliveryId: string, amount: string) =>
    apiRequest<ApiDeliveryListItem>(`/deliveries/${deliveryId}/driver-earning`, {
      method: 'PATCH',
      body: { amount },
    }),

  warehouseDistribution: (params: { driverId?: string; loadId?: string; status?: string } = {}, signal?: AbortSignal) =>
    apiRequest<WarehouseDistributionGroup[]>(
      `/deliveries/warehouse-distribution${buildQuery({ driverId: params.driverId, loadId: params.loadId, status: params.status })}`,
      { signal },
    ),
}

export interface WarehouseDistributionDelivery {
  id: string
  deliveryNumber: string | null
  driverId: string | null
  plannedDriverId?: string | null
  plannedDriver?: { id: string; name: string } | null
  deliveryStatus: string
  paymentStatus: string
  amountDue: string
  amountCollected: string
  customer: { id: string; code: string; name: string; phone: string | null }
  area: { id: string; name: string } | null
  shipment: { id: string; shipmentNumber: string; parcels: number; weightKg: string; method: string } | null
  currency: { id: string; code: string }
}

export interface WarehouseDistributionGroup {
  driverId: string | null
  driverName: string
  deliveries: WarehouseDistributionDelivery[]
}
