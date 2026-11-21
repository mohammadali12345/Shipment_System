import { apiRequest, buildQuery } from './client'
import type { PaginatedResponse } from './types'

export type CustomerOrderStatus = 'OPEN' | 'IN_PROGRESS' | 'FULLY_RECEIVED' | 'PARTIALLY_SHIPPED' | 'SHIPPED' | 'COMPLETED' | 'CANCELLED'
export type MerchantOrderStatus = 'PENDING' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'ASSIGNED_TO_SHIPMENT' | 'SHIPPED'
/** Derived from the ledger by the server (charges vs deposits and collections for this order). */
export type PaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID'

export const paymentStatusLabel: Record<PaymentStatus, string> = { UNPAID: 'Unpaid', PARTIAL: 'Partially Paid', PAID: 'Paid' }

/** What this order has been charged and paid, per currency, from posted ledger entries only (never estimates). */
export interface OrderPaymentLine {
  currencyId: string
  code: string
  goods: string
  commission: string
  shipping: string
  charged: string
  paid: string
  remaining: string
}

export interface ApiMerchantOrderSummary {
  id: string
  merchantOrderNumber: string
  status: MerchantOrderStatus
  merchant: { id: string; name: string }
  expectedArrivalDate: string | null
  actualArrivalDate: string | null
  whatsappNotifiedAt: string | null
}

export interface ApiCustomerOrderListItem {
  id: string
  orderNumber: string
  status: CustomerOrderStatus
  paymentStatus: PaymentStatus
  payment?: { paymentStatus: PaymentStatus; byCurrency: OrderPaymentLine[] } | null
  depositCollected: string
  whatsappNotifiedAt: string | null
  description: string
  estimatedGoodsValue: string | null
  confirmedGoodsValue: string | null
  goodsCurrencyId: string | null
  goodsCurrency: { id: string; code: string; symbol: string } | null
  expectedCompletionDate: string | null
  notes: string | null
  internalNotes: string | null
  customerId: string
  customer: { id: string; name: string; code: string }
  createdAt: string
  updatedAt: string
  createdBy: { id: string; name: string }
  merchantOrders: ApiMerchantOrderSummary[]
}

export type GoodsResponsibility = 'COMPANY_ADVANCES' | 'CUSTOMER_DIRECT'
export type GoodsPaymentStatus = 'UNCONFIRMED' | 'UNPAID' | 'PARTIAL' | 'PAID'

export interface ApiReceivingFinancial {
  id: string
  receivingNumber: string
  createdAt: string
  goodsInvoiceValue: string
  goodsFundedAmount: string | null
  goodsCommissionAmount: string | null
  goodsCommissionRate: string | null
  goodsResponsibility: GoodsResponsibility | null
  goodsPaymentStatus: GoodsPaymentStatus
  goodsPostedAt: string | null
  noGoodsValue: boolean
  parcels: number
  weightKg: string | null
  goodsCurrencyId: string
  goodsCurrency: { id: string; code: string; symbol: string }
  shipment: {
    id: string
    status: string
    finalShippingCharge: string
    deliveryFee: string
    shippingCurrencyId: string
    shippingCurrency: { id: string; code: string; symbol: string }
  } | null
}

export interface ApiMerchantOrderWithFinancials {
  id: string
  merchantOrderNumber: string
  status: MerchantOrderStatus
  merchant: { id: string; name: string; code: string }
  description: string | null
  estimatedGoodsValue: string | null
  confirmedGoodsValue: string | null
  goodsCurrencyId: string | null
  goodsCurrency: { id: string; code: string; symbol: string } | null
  expectedArrivalDate: string | null
  actualArrivalDate: string | null
  whatsappNotifiedAt: string | null
  receivings: ApiReceivingFinancial[]
}

export type ApiCustomerOrderDetail = Omit<ApiCustomerOrderListItem, 'merchantOrders'> & {
  merchantOrders: ApiMerchantOrderWithFinancials[]
}

export interface ApiOpenMerchantOrder {
  id: string
  merchantOrderNumber: string
  status: MerchantOrderStatus
  description: string | null
  expectedArrivalDate: string | null
  customerOrder: { id: string; orderNumber: string }
  customer: { id: string; name: string }
}

export interface ApiMerchantOrderDetail {
  id: string
  merchantOrderNumber: string
  status: MerchantOrderStatus
  description: string | null
  estimatedGoodsValue: string | null
  confirmedGoodsValue: string | null
  goodsCurrencyId: string | null
  goodsCurrency: { id: string; code: string; symbol: string } | null
  expectedArrivalDate: string | null
  actualArrivalDate: string | null
  notes: string | null
  merchantId: string
  merchant: { id: string; name: string; code: string }
  customerId: string
  customerOrderId: string
  customerOrder: { id: string; orderNumber: string }
  createdAt: string
  updatedAt: string
  createdBy: { id: string; name: string }
  receivings: Array<{ id: string; receivingNumber: string; createdAt: string }>
}

export interface CreateCustomerOrderInput {
  customerId: string
  description: string
  estimatedGoodsValue?: string | null
  goodsCurrencyId?: string | null
  expectedCompletionDate?: string | null
  notes?: string | null
  internalNotes?: string | null
  clientMutationId?: string
}

export interface UpdateCustomerOrderInput {
  description?: string
  estimatedGoodsValue?: string | null
  confirmedGoodsValue?: string | null
  goodsCurrencyId?: string | null
  expectedCompletionDate?: string | null
  notes?: string | null
  internalNotes?: string | null
  status?: CustomerOrderStatus
  paymentStatus?: PaymentStatus
}

export interface CreateMerchantOrderInput {
  customerOrderId: string
  merchantId: string
  description?: string | null
  estimatedGoodsValue?: string | null
  goodsCurrencyId?: string | null
  expectedArrivalDate?: string | null
  notes?: string | null
}

export interface UpdateMerchantOrderInput {
  description?: string | null
  estimatedGoodsValue?: string | null
  confirmedGoodsValue?: string | null
  goodsCurrencyId?: string | null
  expectedArrivalDate?: string | null
  actualArrivalDate?: string | null
  notes?: string | null
  status?: MerchantOrderStatus
}

export interface CustomerOrderListParams {
  page?: number
  pageSize?: number
  search?: string
  status?: string
  customerId?: string
  signal?: AbortSignal
}

export const customerOrdersApi = {
  list: (params: CustomerOrderListParams = {}) =>
    apiRequest<PaginatedResponse<ApiCustomerOrderListItem>>(
      `/customer-orders${buildQuery({
        page: params.page,
        pageSize: params.pageSize,
        search: params.search,
        status: params.status,
        customerId: params.customerId,
      })}`,
      { signal: params.signal },
    ),

  get: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiCustomerOrderDetail>(`/customer-orders/${id}`, { signal }),

  create: (input: CreateCustomerOrderInput) =>
    apiRequest<ApiCustomerOrderListItem>('/customer-orders', { method: 'POST', body: input }),

  update: (id: string, input: UpdateCustomerOrderInput) =>
    apiRequest<ApiCustomerOrderListItem>(`/customer-orders/${id}`, { method: 'PATCH', body: input }),

  createMerchantOrder: (input: CreateMerchantOrderInput) =>
    apiRequest<ApiMerchantOrderDetail>('/customer-orders/merchant-orders', { method: 'POST', body: input }),

  updateMerchantOrder: (id: string, input: UpdateMerchantOrderInput) =>
    apiRequest<ApiMerchantOrderDetail>(`/customer-orders/merchant-orders/${id}`, { method: 'PATCH', body: input }),

  listOpenMerchantOrders: (merchantId: string, signal?: AbortSignal) =>
    apiRequest<ApiOpenMerchantOrder[]>(
      `/customer-orders/merchant-orders/open?merchantId=${merchantId}`,
      { signal },
    ),

  issueOrderInvoice: (id: string, notes?: string) =>
    apiRequest<{ id: string; invoiceNumber: string }>(`/customer-orders/${id}/invoice`, {
      method: 'POST',
      body: { notes: notes ?? null },
    }),

  confirmWhatsapp: (id: string) =>
    apiRequest<{ ok: boolean }>(`/customer-orders/${id}/confirm-whatsapp`, { method: 'POST', body: {} }),

  confirmMerchantWhatsapp: (id: string) =>
    apiRequest<{ ok: boolean }>(`/customer-orders/merchant-orders/${id}/confirm-whatsapp`, { method: 'POST', body: {} }),

  recordDeposit: (id: string, input: { amount: string; notes?: string; cashboxAccountId: string; clientMutationId: string }) =>
    apiRequest<{ ok: boolean }>(`/customer-orders/${id}/deposit`, { method: 'POST', body: input }),
}
