import { apiRequest, buildQuery, newClientMutationId } from './client'
import type { ApiCreditNote } from './creditNotes'
import type { ApiCustomerDetail, ApiCustomerListItem, CustomerListSummary, CustomerStatus, ListParams, PaginatedResponse, PaymentRule } from './types'

export type CustomerListResponse = PaginatedResponse<ApiCustomerListItem> & {
  summary: CustomerListSummary
}

export interface CreateCustomerInput {
  name: string
  phone: string
  address?: string
  areaId?: string
  paymentTerms?: string
  goodsPaymentArrangement?: 'FULL_PAYMENT' | 'DEPOSIT_PARTIAL' | 'CREDIT_DEBT'
  airShippingRatePerKg?: string | null
  seaShippingRatePerKg?: string | null
  landShippingRatePerKg?: string | null
  notes?: string
  paymentRule?: PaymentRule
  creditLimit?: string | null
  paymentDueDays?: number | null
  /** Admin only: a number to use for the customer code (for example 200). */
  codeNumber?: number
  clientMutationId?: string
}

export interface UpdateCustomerInput extends Partial<CreateCustomerInput> {
  status?: CustomerStatus
  statusReason?: string | null
}

export interface CustomerDuplicateCheckResult {
  phoneMatches: Array<{ id: string; code: string; name: string; phone: string }>
  similarNames: Array<{ id: string; code: string; name: string; phone: string }>
}

export interface CustomerDeleteEligibility {
  canHardDelete: boolean
  blockers: string[]
  suggestArchive: boolean
}

export const customersApi = {
  list: (params: ListParams = {}) =>
    apiRequest<CustomerListResponse>(
      `/customers${buildQuery({
        page: params.page,
        pageSize: params.pageSize,
        search: params.search,
        status: params.status,
        areaId: params.areaId,
        balanceFilter: params.balanceFilter,
        activeOnly: params.activeOnly ? 'true' : undefined,
      })}`,
      { signal: params.signal },
    ),

  get: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiCustomerDetail>(`/customers/${id}`, { signal }),

  /** Customer 360: one chronological history across the customer's records (read-only). */
  timeline: (id: string, signal?: AbortSignal) =>
    apiRequest<{ events: ApiTimelineEvent[]; truncated: boolean }>(`/customers/${id}/timeline`, { signal }),

  creditNotes: (id: string, signal?: AbortSignal) =>
    apiRequest<{ data: ApiCreditNote[] }>(`/customers/${id}/credit-notes`, { signal }),

  create: (input: CreateCustomerInput) =>
    apiRequest<ApiCustomerListItem>('/customers', {
      method: 'POST',
      body: { ...input, clientMutationId: input.clientMutationId ?? newClientMutationId() },
    }),

  update: (id: string, input: UpdateCustomerInput) =>
    apiRequest<ApiCustomerListItem>(`/customers/${id}`, { method: 'PATCH', body: input }),

  codeCheck: (number: number, signal?: AbortSignal) =>
    apiRequest<{ code: string; available: boolean; usedBy: string | null }>(`/customers/code-check${buildQuery({ number })}`, { signal }),

  codePreview: (signal?: AbortSignal) =>
    apiRequest<{ preview: string }>('/customers/code-preview', { signal }),

  duplicateCheck: (params: { phone?: string; name?: string; excludeId?: string }, signal?: AbortSignal) =>
    apiRequest<CustomerDuplicateCheckResult>(
      `/customers/duplicate-check${buildQuery(params)}`,
      { signal },
    ),

  deleteEligibility: (id: string, signal?: AbortSignal) =>
    apiRequest<CustomerDeleteEligibility>(`/customers/${id}/delete-eligibility`, { signal }),

  delete: (id: string) => apiRequest<{ ok: boolean }>(`/customers/${id}`, { method: 'DELETE' }),
}

export interface ApiTimelineEvent {
  id: string
  at: string
  kind: 'CUSTOMER' | 'ORDER' | 'MERCHANT_ORDER' | 'RECEIVING' | 'SHIPMENT' | 'DELIVERY' | 'MONEY' | 'INVOICE' | 'CREDIT_NOTE' | 'GOODS_RETURN'
  title: string
  detail: string | null
  amount: string | null
  currency: string | null
  link: { type: 'order' | 'receiving' | 'shipment' | 'load' | 'delivery' | 'invoice' | 'customer'; id: string; label: string } | null
  by: string | null
}
