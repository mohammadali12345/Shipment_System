import { apiRequest, buildQuery } from './client'
import type {
  ApiLedgerEntry,
  ApiMerchantListItem,
  DeleteEligibility,
  MerchantListParams,
  MerchantListSummary,
  PaginatedResponse,
} from './types'

export interface CreateMerchantInput {
  name: string
  phone?: string
  address?: string
  notes?: string
  merchantType?: 'MERCHANT' | 'SUPPLIER' | 'TRADER'
}

export interface UpdateMerchantInput extends Partial<CreateMerchantInput> {
  status?: 'ACTIVE' | 'INACTIVE'
}

export type MerchantListResponse = PaginatedResponse<ApiMerchantListItem> & {
  summary: MerchantListSummary
}

export const merchantsApi = {
  list: (params: MerchantListParams = {}) =>
    apiRequest<MerchantListResponse>(
      `/merchants${buildQuery({
        page: params.page,
        pageSize: params.pageSize,
        search: params.search,
        status: params.status,
        merchantType: params.merchantType,
      })}`,
      { signal: params.signal },
    ),

  get: (id: string, signal?: AbortSignal) =>
    apiRequest<{
      merchant: ApiMerchantListItem
      accountId: string | null
      balance: { debit: string; credit: string; balance: string } | null
      shipments: Array<{ id: string; shipmentNumber: string; customer?: { name: string; code: string } }>
      receivings: Array<{ id: string; receivingNumber: string; customer?: { name: string; code: string } }>
      ledgerEntries: ApiLedgerEntry[]
    }>(`/merchants/${id}`, { signal }),

  create: (input: CreateMerchantInput) =>
    apiRequest<ApiMerchantListItem>('/merchants', { method: 'POST', body: input }),

  update: (id: string, input: UpdateMerchantInput) =>
    apiRequest<ApiMerchantListItem>(`/merchants/${id}`, { method: 'PATCH', body: input }),

  deleteEligibility: (id: string, signal?: AbortSignal) =>
    apiRequest<DeleteEligibility>(`/merchants/${id}/delete-eligibility`, { signal }),

  delete: (id: string) => apiRequest<{ ok: true }>(`/merchants/${id}`, { method: 'DELETE' }),
}
