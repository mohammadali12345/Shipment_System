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

  assignDriver: (deliveryId: string, driverId: string, overrideReason?: string) =>
    apiRequest<ApiDeliveryListItem>(`/deliveries/${deliveryId}/assign-driver`, {
      method: 'POST',
      body: { driverId, overrideReason },
    }),

  bulkAssignDriver: (input: AssignDriverInput) =>
    apiRequest<{ data: ApiDeliveryListItem[] }>('/deliveries/bulk-assign-driver', {
      method: 'POST',
      body: input,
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
}
