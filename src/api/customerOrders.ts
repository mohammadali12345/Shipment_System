import { apiRequest, buildQuery } from './client'
import type { CustomerMoneyRow } from './operationsFlow'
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
  /** Fee for sending the goods money outside. */
  transferFee?: string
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
  /** What was received for this order (only its own part of a shared carton). */
  goods?: { entries: number; cartons: number; pieces: number; weightKg: string; toWeigh: number; value: Array<{ code: string; value: string; toConfirm: string }> } | null
  /** All the customer's money, per currency; null for people who may not see it. */
  customerMoney?: CustomerMoneyRow[] | null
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
  goodsTransferFeeAmount?: string | null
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
  /** Goods received for the order directly, without a merchant order. */
  receivings?: Array<ApiReceivingFinancial & { receivedAt: string; status: string; description: string; pieces: number; customerParcelSeq: number; merchant: { id: string; name: string }; shipment: (NonNullable<ApiReceivingFinancial['shipment']> & { shipmentNumber: string }) | null }>
}

export interface ApiOpenMerchantOrder {
  id: string
  merchantOrderNumber: string
  status: MerchantOrderStatus
  description: string | null
  expectedArrivalDate: string | null
  customerOrder: { id: string; orderNumber: string }
  customer: { id: string; name: string; code: string }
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
  /** Optional: an order can be opened before the goods are known. */
  description?: string | null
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
  /** Work queue key (server/src/services/workspace/workQueues.ts). */
  queue?: string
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
        queue: params.queue,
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

  /** Only an order with no goods, shipments or money; the server refuses the others (cancel them instead). */
  remove: (id: string) =>
    apiRequest<{ ok: true; orderNumber: string }>(`/customer-orders/${id}`, { method: 'DELETE' }),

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

  recordDeposit: (id: string, input: { amount: string; notes?: string; cashboxAccountId: string; clientMutationId: string; transferFee?: string; feeBorneBy?: 'CUSTOMER' | 'COMPANY' }) =>
    apiRequest<{ ok: boolean }>(`/customer-orders/${id}/deposit`, { method: 'POST', body: input }),

  /** Order Workspace (preview): the whole chain for one order, read only. */
  workspace: (id: string) => apiRequest<OrderWorkspace>(`/customer-orders/${id}/workspace`),

  listDeposits: (id: string) =>
    apiRequest<{ data: OrderDeposit[]; canReverse: boolean }>(`/customer-orders/${id}/deposits`),

  reverseDeposit: (id: string, entryId: string, reason: string) =>
    apiRequest<{ id: string; reversalNumber: string }>(`/customer-orders/${id}/deposits/${entryId}/reverse`, { method: 'POST', body: { reason } }),
}

/** One deposit recorded on an order (the customer-side ledger entry). */
export interface OrderDeposit {
  id: string
  entryNumber: string
  description: string
  amount: string
  occurredAt: string
  reversalId: string | null
  currency: { code: string }
  createdBy: { name: string } | null
  reversal: { reversalNumber: string; reason: string; createdAt: string; createdBy: { name: string } | null } | null
}

/** Order Workspace (preview). Parts the person may not read are left out; `hidden` says which. */
export interface OrderWorkspace {
  order: {
    id: string
    orderNumber: string
    status: string
    paymentStatus: string
    createdAt: string
    customer: { id: string; code: string; name: string; paymentRule: string }
  }
  merchantOrders: Array<{
    id: string
    merchantOrderNumber: string
    status: string
    createdAt: string
    merchant: { id: string; code: string; name: string }
    receivings: Array<{
      id: string
      receivingNumber: string
      status: string
      receivedAt: string
      weightKg: string | null
      parcels: number
      shared: boolean
      goodsPaymentStatus: string
      goodsResponsibility: string | null
      goodsConfirmed: boolean
      lines: Array<{ id: string; pieces: number; weightKg: string | null; shipmentId: string | null }>
    }>
  }>
  shipments: Array<{
    id: string
    shipmentNumber: string
    status: string
    method: string
    weightKg: string
    parcels: number
    finalShippingCharge: string
    receivingId: string | null
    receivingLineId: string | null
    createdAt: string
    shippingCurrency: { code: string }
    plannedDriver: { id: string; name: string } | null
    load?: { id: string; loadNumber: string; status: string; arrivalProcessedAt: string | null; readyForDeliveryAt: string | null } | null
    delivery: {
      id: string
      deliveryNumber: string
      deliveryStatus: string
      paymentStatus: string
      amountDue: string
      amountCollected: string
      deliveredAt: string | null
      failureReason: string | null
      driver: { id: string; name: string } | null
      plannedDriver: { id: string; name: string } | null
      officeCredit: string
      depositCredit?: string
      remainingAtDoor: string
    } | null
  }>
  hidden: { shipments: boolean; loads: boolean; deliveries: boolean }
}
