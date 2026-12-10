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

/** One row of the customer picker. No money: the picker is used by Turkey staff too. */
export interface CustomerLookupRow {
  id: string
  code: string
  name: string
  phone: string
  secondaryPhone: string | null
  area: string | null
  address: string | null
  status: CustomerStatus
  openOrders: number
  goodsWaiting: number
}

export type MerchantOrderStage = 'PENDING' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'SHIPPED'
export type GoodsStage = 'INCOMPLETE' | 'WAITING' | 'IN_SHIPMENT' | 'SHIPPED'

export interface ReceivingContextShipmentRef { id: string; shipmentNumber: string; status: string; method: string; loadNumber: string | null }

export interface ReceivingContextShipment {
  id: string
  shipmentNumber: string
  status: string
  method: string
  parcels: number
  weightKg: string | null
  packageBagNumber: string | null
  createdAt: string
  loadNumber: string | null
  merchant: string | null
  orderNumber: string | null
  receivingNumber: string | null
}

export interface ReceivingContextGoods {
  id: string
  receivingNumber: string
  status: string
  stage: GoodsStage
  shared: boolean
  description: string | null
  merchant: { id: string; code: string; name: string } | null
  goodsType: string | null
  parcels: number | null
  pieces: number
  weightKg: string | null
  packageBagNumber: string | null
  externalDocumentNumber: string | null
  receivedAt: string
  merchantOrderId: string | null
  /** The customer order the goods belong to (directly or through a merchant order). */
  customerOrderId: string | null
  orderNumber: string | null
  /** This customer's parcel numbers on the entry (#from–#to); null on another customer's shared carton. */
  parcelNumbers: { from: number; to: number } | null
  shipments: ReceivingContextShipmentRef[]
  canConfirmWeight: boolean
}

export interface ReceivingContextMerchantOrder {
  id: string
  merchantOrderNumber: string
  description: string | null
  status: string
  stage: MerchantOrderStage
  merchant: { id: string; code: string; name: string }
  expectedArrivalDate: string | null
  actualArrivalDate: string | null
  received: { receivings: number; parcels: number; pieces: number; weightKg: string | null; missingWeight: number; notShipped: number }
  receivingNumbers: string[]
}

export interface ReceivingContextOrder {
  id: string
  orderNumber: string
  description: string | null
  status: string
  expectedCompletionDate: string | null
  createdAt: string
  closed: boolean
  /** Goods received for the order directly, without a merchant order. */
  direct: { receivings: number; parcels: number; pieces: number; weightKg: string | null; missingWeight: number; notShipped: number; receivingNumbers: string[] }
  merchantOrders: ReceivingContextMerchantOrder[]
}

export interface CustomerReceivingContext {
  customer: { id: string; code: string; name: string; phone: string; secondaryPhone: string | null; address: string | null; locationNotes: string | null; status: CustomerStatus; statusReason: string | null; area: string | null }
  summary: { openOrders: number; pendingMerchantOrders: number; partiallyReceived: number; goodsWaiting: number; missingWeight: number; inShipment: number; shipped: number }
  orders: ReceivingContextOrder[]
  /** The first parcel number the next entry for this customer takes (numbers run on per customer). */
  nextParcelNumber: number
  goods: ReceivingContextGoods[]
  shipments: ReceivingContextShipment[]
}

export const customersApi = {
  /** Ranked search by name, code or either phone (digits only also match). */
  lookup: (params: { q?: string; activeOnly?: boolean; limit?: number }, signal?: AbortSignal) =>
    apiRequest<{ data: CustomerLookupRow[] }>(
      `/customers/lookup${buildQuery({ q: params.q || undefined, activeOnly: params.activeOnly === false ? 'false' : undefined, limit: params.limit })}`,
      { signal },
    ),

  receivingContext: (id: string, signal?: AbortSignal) =>
    apiRequest<CustomerReceivingContext>(`/customers/${id}/receiving-context`, { signal }),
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
