import { apiRequest, newClientMutationId } from './client'

/** Merchant goods returns and refunds (owner decisions 26 Nov 2026). Admin and Owner decide and record the money. */
export interface ApiGoodsReturn {
  id: string
  returnNumber: string
  receivingId: string
  receivingNumber: string
  receivingLineId: string | null
  customer: { id: string; code: string; name: string }
  merchant: { id: string; code: string; name: string }
  currencyCode: string
  goodsValue: string
  fundedValue: string
  commissionValue: string
  returnedValue: string
  pieces: number | null
  reason: string
  physicalStatus: 'REQUESTED' | 'SENT_BACK' | 'RECEIVED_BY_MERCHANT' | 'REJECTED_BY_MERCHANT' | 'CANCELLED'
  refundStatus: 'NOT_APPLICABLE' | 'PENDING_APPROVAL' | 'REJECTED' | 'APPROVED' | 'PARTLY_SETTLED' | 'SETTLED' | 'CLOSED_COMPANY_ABSORBED' | 'CLOSED_CUSTOMER_BEARS'
  approvedValue: string | null
  refundGoods: string | null
  refundCommission: string | null
  settledGoods: string
  settledCommission: string
  outstandingGoods: string
  decisionNote: string | null
  closeReason: string | null
  createdAt: string
  settlements: Array<{ id: string; number: string; method: 'MERCHANT_DEDUCTION' | 'MERCHANT_CASH' | 'COMPANY_WRITE_OFF'; goods: string; commission: string; at: string; reversed: boolean; note: string | null }>
}

const base = '/receivings/goods-returns'
export const goodsReturnsApi = {
  queue: (which: 'open' | 'pending') => apiRequest<{ data: ApiGoodsReturn[]; canDecide: boolean; canSettle: boolean }>(`/receivings/goods-returns?${which}=true`),
  listForMerchant: (merchantId: string) => apiRequest<{ data: ApiGoodsReturn[]; canDecide: boolean }>(`/receivings/goods-returns?merchantId=${merchantId}&open=true`),
  listForCustomer: (customerId: string) => apiRequest<{ data: ApiGoodsReturn[]; canDecide: boolean }>(`/receivings/goods-returns?customerId=${customerId}`),
  list: (receivingId: string) => apiRequest<{ data: ApiGoodsReturn[]; canDecide: boolean }>(`/receivings/${receivingId}/goods-returns`),
  create: (receivingId: string, input: { receivingLineId?: string | null; returnedValue: string; pieces?: number | null; reason: string }) =>
    apiRequest<ApiGoodsReturn>(`/receivings/${receivingId}/goods-returns`, { method: 'POST', body: { ...input, clientMutationId: newClientMutationId() } }),
  physical: (id: string, status: ApiGoodsReturn['physicalStatus'], note?: string) =>
    apiRequest<ApiGoodsReturn>(`${base}/${id}/physical`, { method: 'POST', body: { status, note } }),
  decide: (id: string, input: { approve: boolean; approvedValue?: string; note: string }) =>
    apiRequest<ApiGoodsReturn>(`${base}/${id}/decision`, { method: 'POST', body: input }),
  settle: (id: string, input: { method: 'MERCHANT_DEDUCTION' | 'MERCHANT_CASH'; amount: string; cashboxAccountId?: string; note?: string; physicalException?: boolean }) =>
    apiRequest<ApiGoodsReturn>(`${base}/${id}/settlements`, { method: 'POST', body: { ...input, clientMutationId: newClientMutationId() } }),
  close: (id: string, input: { decision: 'COMPANY_ABSORBS' | 'CUSTOMER_BEARS'; reason: string }) =>
    apiRequest<ApiGoodsReturn>(`${base}/${id}/close`, { method: 'POST', body: input }),
  reopen: (id: string, reason: string) =>
    apiRequest<ApiGoodsReturn>(`${base}/${id}/reopen`, { method: 'POST', body: { reason } }),
  reverseSettlement: (settlementId: string, reason: string) =>
    apiRequest<unknown>(`${base}/settlements/${settlementId}/reverse`, { method: 'POST', body: { reason } }),
}
