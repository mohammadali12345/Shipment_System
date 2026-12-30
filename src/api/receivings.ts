import { apiRequest, buildQuery, newClientMutationId } from './client'
import type {
  ApiReceivingDetail,
  ApiReceivingListItem,
  ListParams,
  PaginatedResponse,
  ReceivingListSummary,
  ReceivingListParams,
} from './types'

export interface ReceivingOrderRef { id: string; orderNumber: string; customerId: string; description: string }

export interface ReceivingLineInput {
  customerId: string
  merchantId?: string | null
  goodsTypeId?: string | null
  description?: string
  pieces: number
  /** Omit if weight not yet measured. */
  weightKg?: string
  goodsInvoiceValue?: string
  noGoodsValue?: boolean
  goodsCurrencyId: string
  /** Shared carton: the order this customer's goods belong to. */
  merchantOrderId?: string | null
  customerOrderId?: string | null
}

export interface CreateReceivingInput {
  customerId: string
  merchantId: string
  goodsTypeId: string
  description: string
  parcels: number
  pieces: number
  /** Leave blank/omit if weight not yet measured; the record will be saved as INCOMPLETE. */
  weightKg?: string
  /** Leave out only together with noGoodsValue. */
  goodsInvoiceValue?: string
  noGoodsValue?: boolean
  goodsCurrencyId: string
  goodsPaymentStatus?: 'UNCONFIRMED' | 'UNPAID' | 'PARTIAL' | 'PAID'
  goodsPaymentArrangement?: 'FULL_PAYMENT' | 'DEPOSIT_PARTIAL' | 'CREDIT_DEBT'
  goodsAmountPaid?: string
  externalDocumentNumber?: string
  receivedAt?: string
  notes?: string
  packageBagNumber?: string
  referenceAirportNumber?: string
  clientMutationId?: string
  /** Refuse with POSSIBLE_DUPLICATE when the same goods seem to be recorded already. */
  duplicateCheck?: boolean
  /** Link this receiving to an open merchant order (pre-arrival order fulfilment). */
  merchantOrderId?: string | null
  /** Customer order linked directly (no merchant order). */
  customerOrderId?: string | null
  /** Multi-customer lines. When provided the header fields apply to the batch; each line describes one customer's portion. */
  lines?: ReceivingLineInput[]
}

export interface CreateShipmentFromReceivingInput {
  overrideReason?: string
  method: 'AIR' | 'SEA' | 'LAND'
  shippingCurrencyId: string
  deliveryFee?: string
  additionalFees?: string
  discount?: string
  manualRateOverride?: boolean
  manualRateOverrideReason?: string
  shippingRatePerKg?: string
  clientMutationId?: string
  /** For multi-customer receivings: the specific line to create a shipment for. */
  lineId?: string
}

export type ReceivingListResponse = PaginatedResponse<ApiReceivingListItem> & {
  summary: ReceivingListSummary
}

/** Per-entry outcome of a bulk confirmation: confirmed entries are saved even when others are refused. */
export interface BulkConfirmResult {
  confirmed: number
  failed: number
  results: Array<{ id: string; ok: boolean; code?: string; message?: string }>
}

export const receivingsApi = {
  list: (params: ReceivingListParams = {}) =>
    apiRequest<ReceivingListResponse>(
      `/receivings${buildQuery({
        queue: params.queue,
        page: params.page,
        pageSize: params.pageSize,
        search: params.search,
        status: params.status,
        customerId: params.customerId,
        merchantId: params.merchantId,
        goodsTypeId: params.goodsTypeId,
        receivedFrom: params.receivedFrom,
        receivedTo: params.receivedTo,
      })}`,
      { signal: params.signal },
    ),

  get: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiReceivingDetail>(`/receivings/${id}`, { signal }),

  /** `orders`: the order each customer's goods went into (a new one when none was chosen). */
  create: (input: CreateReceivingInput) =>
    apiRequest<ApiReceivingDetail & { orders?: ReceivingOrderRef[] }>('/receivings', {
      method: 'POST',
      body: { ...input, clientMutationId: input.clientMutationId ?? newClientMutationId() },
    }),

  confirmGoods: (
    id: string,
    input: {
      responsibility: 'CUSTOMER_DIRECT' | 'COMPANY_ADVANCES'
      /** Part of the goods value we fund. Leave out for the whole value. */
      fundedAmount?: string
      /** Commission percent on the funded part. */
      commissionPercent?: number
      /** Money-transfer fee percent on the funded part, charged to the customer. */
      transferFeePercent?: number
      companyPaidNow?: string
      cashboxAccountId?: string
    },
  ) =>
    apiRequest<{ id: string }>(`/receivings/${id}/confirm-goods`, { method: 'POST', body: input }),

  createShipment: (id: string, input: CreateShipmentFromReceivingInput) =>
    apiRequest<{ id: string; shipmentNumber: string }>(`/receivings/${id}/create-shipment`, {
      method: 'POST',
      body: { ...input, clientMutationId: input.clientMutationId ?? newClientMutationId() },
    }),

  /** `lineWeights` (by line id) is needed when two or more customers' lines have no weight yet. */
  confirmWeight: (id: string, weightKg: string, lineWeights?: Record<string, string>) =>
    apiRequest<{ id: string; weightKg: string; status: string }>(`/receivings/${id}/confirm-weight`, {
      method: 'PATCH',
      body: lineWeights ? { weightKg, lineWeights } : { weightKg },
    }),

  /** Confirms the weight of several entries; each is checked and saved on its own. */
  bulkConfirmWeight: (items: Array<{ id: string; weightKg: string }>) =>
    apiRequest<BulkConfirmResult>('/receivings/bulk/confirm-weight', { method: 'POST', body: { items } }),

  /** Says who pays the merchant for several entries; each posts its goods money once, on its own. */
  bulkConfirmGoods: (ids: string[], responsibility: 'CUSTOMER_DIRECT' | 'COMPANY_ADVANCES', commissionPercent?: number | string, transferFeePercent?: number) =>
    apiRequest<BulkConfirmResult>('/receivings/bulk/confirm-goods', { method: 'POST', body: { ids, responsibility, ...(commissionPercent != null ? { commissionPercent } : {}), ...(transferFeePercent ? { transferFeePercent } : {}) } }),

  confirmWhatsapp: (id: string) =>
    apiRequest<{ id: string; whatsappNotifiedAt: string }>(`/receivings/${id}/confirm-whatsapp`, {
      method: 'POST',
    }),

  addLines: (id: string, lines: ReceivingLineInput[]) =>
    apiRequest<ApiReceivingDetail>(`/receivings/${id}/lines`, {
      method: 'POST',
      body: { lines },
    }),
}

export type { ListParams }
