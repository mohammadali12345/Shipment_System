import { apiRequest, buildQuery, newClientMutationId } from './client'
import type {
  ApiShipmentDetail,
  ApiShipmentListItem,
  DeleteEligibility,
  PaginatedResponse,
  ShipmentEditPolicy,
  ShipmentListParams,
  ShipmentListSummary,
} from './types'

export interface CreateShipmentInput {
  /** Written reason when a manager approves a customer rule exception. */
  overrideReason?: string
  customerId: string
  merchantId: string
  goodsTypeId: string
  method: 'AIR' | 'SEA' | 'LAND'
  description: string
  parcels: number
  pieces: number
  weightKg: string
  /** Leave out only together with noGoodsValue. */
  goodsValue?: string
  noGoodsValue?: boolean
  goodsCurrencyId: string
  shippingCurrencyId: string
  deliveryFee?: string
  additionalFees?: string
  discount?: string
  manualRateOverride?: boolean
  manualRateOverrideReason?: string
  shippingRatePerKg?: string
  loadId?: string
  receivedAt?: string
  clientMutationId?: string
}

export interface AssignShipmentsToLoadInput {
  shipmentIds: string[]
  loadId: string
}

export type ShipmentListResponse = PaginatedResponse<ApiShipmentListItem> & {
  summary: ShipmentListSummary
}

export const shipmentsApi = {
  list: (params: ShipmentListParams = {}) =>
    apiRequest<ShipmentListResponse>(
      `/shipments${buildQuery({
        queue: params.queue,
        page: params.page,
        pageSize: params.pageSize,
        search: params.search,
        status: params.status,
        loadId: params.loadId,
        customerId: params.customerId,
        method: params.method,
        loadAssignment: params.loadAssignment,
      })}`,
      { signal: params.signal },
    ),

  get: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiShipmentDetail>(`/shipments/${id}`, { signal }),

  create: (input: CreateShipmentInput) =>
    apiRequest<ApiShipmentDetail>('/shipments', {
      method: 'POST',
      body: { ...input, clientMutationId: input.clientMutationId ?? newClientMutationId() },
    }),

  assignToLoad: (input: AssignShipmentsToLoadInput) =>
    apiRequest<{ data: ApiShipmentListItem[] }>('/shipments/assign-load', {
      method: 'POST',
      body: input,
    }),

  unassignFromLoad: (input: AssignShipmentsToLoadInput) =>
    apiRequest<{ data: ApiShipmentListItem[] }>('/shipments/unassign-load', {
      method: 'POST',
      body: input,
    }),

  editPolicy: (id: string, signal?: AbortSignal) =>
    apiRequest<ShipmentEditPolicy>(`/shipments/${id}/edit-policy`, { signal }),

  deleteEligibility: (id: string, signal?: AbortSignal) =>
    apiRequest<DeleteEligibility>(`/shipments/${id}/delete-eligibility`, { signal }),

  update: (id: string, input: UpdateShipmentInput) =>
    apiRequest<ApiShipmentDetail>(`/shipments/${id}`, { method: 'PATCH', body: input }),

  confirm: (id: string) =>
    apiRequest<ApiShipmentDetail>(`/shipments/${id}/confirm`, { method: 'POST', body: {} }),

  archive: (id: string) =>
    apiRequest<ApiShipmentDetail>(`/shipments/${id}/archive`, { method: 'POST', body: {} }),

  restore: (id: string) =>
    apiRequest<ApiShipmentDetail>(`/shipments/${id}/restore`, { method: 'POST', body: {} }),

  delete: (id: string) => apiRequest<{ ok: true }>(`/shipments/${id}`, { method: 'DELETE' }),
}

export interface UpdateShipmentInput {
  description?: string
  externalDocumentNumber?: string | null
  packageBagNumber?: string | null
  airportReference?: string | null
  receivedAt?: string
  merchantId?: string
  customerId?: string
  method?: 'AIR' | 'SEA' | 'LAND'
  goodsTypeId?: string
  parcels?: number
  pieces?: number
  weightKg?: string
  goodsValue?: string
  noGoodsValue?: boolean
  deliveryFee?: string
  additionalFees?: string
  discount?: string
  manualRateOverride?: boolean
  manualRateOverrideReason?: string | null
  shippingRatePerKg?: string
}
