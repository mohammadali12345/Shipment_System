import { apiRequest, buildQuery, newClientMutationId } from './client'
import type {
  ApiLoadDetail,
  ApiLoadListItem,
  LoadListParams,
  LoadListSummary,
  PaginatedResponse,
} from './types'

export interface UpdateLoadInput {
  origin?: string | null
  destination?: string | null
  airportPortId?: string | null
  departureDate?: string | null
  estimatedArrivalDate?: string | null
  capacityKg?: string | null
  notes?: string | null
}

export interface CreateLoadInput {
  method: 'AIR' | 'SEA' | 'LAND'
  origin?: string
  destination?: string
  airportPortId?: string
  departureDate?: string
  estimatedArrivalDate?: string
  capacityKg?: string
  notes?: string
  clientMutationId?: string
}

export type LoadListResponse = PaginatedResponse<ApiLoadListItem> & {
  summary: LoadListSummary
}

export const loadsApi = {
  list: (params: LoadListParams = {}) =>
    apiRequest<LoadListResponse>(
      `/loads${buildQuery({
        queue: params.queue,
        page: params.page,
        pageSize: params.pageSize,
        search: params.search,
        status: params.status,
        method: params.method,
        needsProcessing: params.needsProcessing ? 'true' : undefined,
        arrivalProcessed: params.arrivalProcessed === undefined ? undefined : String(params.arrivalProcessed),
      })}`,
      { signal: params.signal },
    ),

  get: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiLoadDetail>(`/loads/${id}`, { signal }),

  deleteEligibility: (id: string, signal?: AbortSignal) =>
    apiRequest<{ canHardDelete: boolean; blockers: string[] }>(`/loads/${id}/delete-eligibility`, { signal }),

  remove: (id: string) => apiRequest<{ ok: true }>(`/loads/${id}`, { method: 'DELETE' }),

  create: (input: CreateLoadInput) =>
    apiRequest<ApiLoadListItem>('/loads', {
      method: 'POST',
      body: { ...input, clientMutationId: input.clientMutationId ?? newClientMutationId() },
    }),

  update: (id: string, input: UpdateLoadInput) =>
    apiRequest<ApiLoadListItem>(`/loads/${id}`, { method: 'PATCH', body: input }),

  updateStatus: (id: string, status: 'PREPARING' | 'LOADING' | 'ON_THE_WAY' | 'ARRIVED' | 'UNLOADING' | 'READY_FOR_DELIVERY' | 'CLOSED') =>
    apiRequest<ApiLoadListItem>(`/loads/${id}/status`, { method: 'PATCH', body: { status } }),

  processArrival: (id: string, clientMutationId?: string) =>
    apiRequest<{ created: unknown[]; idempotent: boolean }>(`/loads/${id}/process-arrival`, {
      method: 'POST',
      body: { clientMutationId: clientMutationId ?? newClientMutationId() },
    }),
}
