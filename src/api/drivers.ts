import { apiRequest, buildQuery } from './client'
import type {
  ApiDriverDetail,
  ApiDriverListItem,
  DriverListParams,
  DriverListSummary,
  PaginatedResponse,
} from './types'

export interface CreateDriverInput {
  name: string
  phone: string
  areaIds: string[]
  notes?: string
  defaultDeliveryEarning?: string
}

export interface UpdateDriverInput extends Partial<Omit<CreateDriverInput, 'defaultDeliveryEarning'>> {
  status?: 'ACTIVE' | 'UNAVAILABLE' | 'OFF_DUTY'
  defaultDeliveryEarning?: string | null
}

export type DriverListResponse = PaginatedResponse<ApiDriverListItem> & {
  summary: DriverListSummary
}

export const driversApi = {
  list: (params: DriverListParams = {}) =>
    apiRequest<DriverListResponse>(
      `/drivers${buildQuery({
        page: params.page,
        pageSize: params.pageSize,
        search: params.search,
        status: params.status,
        areaId: params.areaId,
      })}`,
      { signal: params.signal },
    ),

  get: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDriverDetail>(`/drivers/${id}`, { signal }),

  create: (input: CreateDriverInput) =>
    apiRequest<ApiDriverListItem>('/drivers', { method: 'POST', body: input }),

  update: (id: string, input: UpdateDriverInput) =>
    apiRequest<ApiDriverListItem>(`/drivers/${id}`, { method: 'PATCH', body: input }),

  deleteEligibility: (id: string, signal?: AbortSignal) =>
    apiRequest<{ canHardDelete: boolean; blockers: string[]; suggestArchive: boolean }>(
      `/drivers/${id}/delete-eligibility`,
      { signal },
    ),

  delete: (id: string) => apiRequest<{ ok: true }>(`/drivers/${id}`, { method: 'DELETE' }),
}
