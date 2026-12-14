import { apiRequest } from './client'
import { downloadFromApi } from './download'

export type PortalStage = 'TURKEY' | 'ON_THE_WAY' | 'ARRIVED' | 'AT_DEPOT' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'PROBLEM'
export const NOTICE_METHODS = ['Bank transfer', 'Money transfer (OMT, Whish...)', 'Cash at the office', 'Other'] as const

export interface PortalSummary {
  customer: { id: string; code: string; name: string; phone: string; address: string | null; city: string | null; area: { name: string } | null }
  money: Array<{ currency: string; owes: string; credit: string; dueAtDelivery: string; goodsOwed: string }>
  currencies: string[]
  goods: { inTurkey: number; onTheWay: number; inLebanon: number; delivered: number }
  pendingNotices: Array<{ amount: string; currency: string }>
}
export interface PortalShipment {
  id: string; number: string; method: 'AIR' | 'SEA' | 'LAND' | null; description: string; goodsType: string; parcels: number; pieces: number
  weightKg: string | null; receivedAt: string; stage: PortalStage; stageText: string
  load: { number: string; departed: string | null; expected: string | null; arrived: string | null; place: string | null } | null
  delivery: { status: string; deliveredAt: string | null; plannedFor: string | null; driver: { name: string; phone: string | null } | null } | null
  shippingCharge: string | null; toPayAtDelivery: string | null; currency: string | null
}
export interface PortalOrder {
  id: string; orderNumber: string; description: string; status: string; paymentStatus: string; estimatedGoodsValue: string | null; confirmedGoodsValue: string | null
  depositCollected: string; expectedCompletionDate: string | null; notes: string | null; createdAt: string; currency: string | null; receivedParts: number; merchants: number
}
export interface PortalStatement { currency: string; balance: string; entries: Array<{ id: string; date: string; description: string; charge: string; paid: string; balance: string }> }
export interface PaymentNotice {
  id: string; amount: string; currency: string; method: string; reference: string | null; note: string | null; paidOn: string
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED'; reviewNote: string | null; reviewedAt: string | null; createdAt: string
  customer?: { id: string; name: string; code: string }; reviewedBy?: string | null; ledgerEntryId?: string | null
}

export const portalApi = {
  summary: (signal?: AbortSignal) => apiRequest<PortalSummary>('/portal/summary', { signal }),
  shipments: (signal?: AbortSignal) => apiRequest<{ data: PortalShipment[] }>('/portal/shipments', { signal }),
  orders: (signal?: AbortSignal) => apiRequest<{ data: PortalOrder[] }>('/portal/orders', { signal }),
  statement: (signal?: AbortSignal) => apiRequest<{ data: PortalStatement[] }>('/portal/statement', { signal }),
  statementPdf: () => downloadFromApi({ path: '/portal/statement.pdf', defaultFilename: 'My-Statement.pdf' }),
  notices: (signal?: AbortSignal) => apiRequest<{ data: PaymentNotice[] }>('/portal/payment-notices', { signal }),
  sendNotice: (body: { amount: string; method: string; reference?: string; note?: string; paidOn: string }) => apiRequest<{ id: string }>('/portal/payment-notices', { method: 'POST', body }),
}

export const portalAdminApi = {
  account: (customerId: string, signal?: AbortSignal) =>
    apiRequest<{ loginName: string; account: { active: boolean; lastLoginAt: string | null; mustChangePassword: boolean; locked: boolean; createdAt: string } | null }>(`/customers/${customerId}/portal-account`, { signal }),
  issuePassword: (customerId: string) => apiRequest<{ loginName: string; temporaryPassword: string }>(`/customers/${customerId}/portal-account`, { method: 'POST' }),
  setActive: (customerId: string, active: boolean) => apiRequest<{ ok: true }>(`/customers/${customerId}/portal-account`, { method: 'PATCH', body: { active } }),
  notices: (params: { status?: string; customerId?: string }, signal?: AbortSignal) =>
    apiRequest<{ data: PaymentNotice[]; pending: number }>(`/payment-notices?${new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][])}`, { signal }),
  confirm: (id: string, body: { appliesTo: 'SHIPPING' | 'GOODS'; amount?: string; cashboxAccountId?: string; note?: string }) => apiRequest<{ ok: true }>(`/payment-notices/${id}/confirm`, { method: 'POST', body }),
  reject: (id: string, reason: string) => apiRequest<{ ok: true }>(`/payment-notices/${id}/reject`, { method: 'POST', body: { reason } }),
}
