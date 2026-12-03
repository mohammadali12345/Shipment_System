import { apiRequest } from './client'
import type { ApiCollectionView, CollectionInstruction } from './types'

/** Operations workflow API (depot, dispatch help, collection instruction, goods costs, money summary, weight). */

export type DepotCheckStatus = 'RECEIVED' | 'PARTIAL' | 'MISSING' | 'DAMAGED'
export type DepotIssueKind = 'MISSING' | 'DAMAGED' | 'UNEXPECTED' | 'MISMATCH'

export interface DepotCounts {
  expectedParcels: number
  verifiedParcels: number
  remainingParcels: number
  missingParcels: number
  damagedParcels: number
  shipments: number
  checkedShipments: number
  openIssues: number
  unexpected: number
}

export type VerificationState = 'NOT_ARRIVED' | 'NOT_STARTED' | 'IN_PROGRESS' | 'VERIFIED'

export interface DepotLoadSummary {
  id: string
  loadNumber: string
  method: string
  status: string
  transportReference?: string | null
  carrierName?: string | null
  estimatedArrivalDate?: string | null
  actualArrivalDate?: string | null
  arrivalLocation?: string | null
  verifiedAt?: string | null
  verificationState: VerificationState
  counts: DepotCounts
}

export interface DepotShipmentRow {
  id: string
  shipmentNumber: string
  packageBagNumber?: string | null
  parcels: number
  weightKg: string
  customer: { id: string; code: string; name: string }
  depotCheck: { status: DepotCheckStatus; expectedParcels: number; receivedParcels: number; damagedParcels: number; note?: string | null; checkedAt: string } | null
  delivery?: { id: string; deliveryNumber: string | null; deliveryStatus: string; driver: { id: string; name: string } | null; plannedDriver: { id: string; name: string } | null; goodsHandedOverAt: string | null } | null
}

export interface DepotIssue {
  id: string
  issueNumber: string
  kind: DepotIssueKind
  status: 'OPEN' | 'ESCALATED' | 'RESOLVED'
  parcels: number
  reference?: string | null
  shipmentId?: string | null
  description: string
  reportedAt: string
  resolution?: string | null
  resolvedAt?: string | null
}

export interface DepotLoadDetail extends DepotLoadSummary {
  origin?: string | null
  destination?: string | null
  arrivalProcessedAt?: string | null
  shipments: DepotShipmentRow[]
  depotIssues: DepotIssue[]
}

export interface DriverBoardDelivery {
  id: string
  deliveryNumber: string | null
  deliveryStatus: string
  driverId: string | null
  plannedDriverId: string | null
  plannedDeliveryDate: string | null
  goodsHandedOverAt: string | null
  goodsHandedOverDriverId: string | null
  deliveryAddressSnapshot: string | null
  customerPhoneSnapshot: string | null
  loadId: string | null
  area: { name: string } | null
  customer: { id: string; code: string; name: string }
  shipment: { id: string; shipmentNumber: string; parcels: number; packageBagNumber: string | null; depotCheck: { status: DepotCheckStatus; receivedParcels: number } | null } | null
}

export interface DriverBoardRow {
  driver: { id: string; name: string; phone: string | null }
  assigned: DriverBoardDelivery[]
  planned: DriverBoardDelivery[]
}

export interface DriverRecommendation {
  driver: { id: string; name: string; phone: string | null }
  score: number
  servesArea: boolean
  nearby: number
  workload: number
  planned: boolean
  reasons: string[]
}

export interface CustomerMoneySummary {
  customerId: string
  amountsVisible: boolean
  currencies: Array<{ currencyId: string; currency: string; status: 'CLEAR' | 'OWES' | 'IN_CREDIT'; balance?: string; goodsOwed?: string; shippingAtDoor?: string; unusedCredit?: string }>
}

export interface GoodsCostAdjustment {
  id: string
  adjustmentNumber: string
  receivingId: string
  receivingLineId: string | null
  customerId: string
  merchantId: string
  amount: string
  reason: string
  reference: string | null
  createdAt: string
  reversedAt: string | null
}

export const opsApi = {
  depotLoads: (signal?: AbortSignal) => apiRequest<{ data: DepotLoadSummary[] }>('/depot/loads', { signal }),
  depotLoad: (loadId: string, signal?: AbortSignal) => apiRequest<DepotLoadDetail>(`/depot/loads/${loadId}`, { signal }),
  checkShipment: (shipmentId: string, body: { receivedParcels: number; damagedParcels?: number; note?: string }) =>
    apiRequest(`/depot/shipments/${shipmentId}/check`, { method: 'POST', body }),
  reportIssue: (loadId: string, body: { kind: DepotIssueKind; parcels?: number; reference?: string; shipmentId?: string; description: string }) =>
    apiRequest<DepotIssue>(`/depot/loads/${loadId}/issues`, { method: 'POST', body }),
  updateIssue: (issueId: string, body: { action: 'ESCALATE' | 'RESOLVE'; resolution?: string }) =>
    apiRequest<DepotIssue>(`/depot/issues/${issueId}`, { method: 'POST', body }),
  completeVerification: (loadId: string) => apiRequest(`/depot/loads/${loadId}/complete`, { method: 'POST', body: {} }),
  reopenVerification: (loadId: string, reason: string) => apiRequest(`/depot/loads/${loadId}/reopen`, { method: 'POST', body: { reason } }),
  driverBoard: (signal?: AbortSignal) => apiRequest<{ data: DriverBoardRow[] }>('/depot/driver-board', { signal }),
  handOver: (deliveryIds: string[]) => apiRequest<unknown[]>('/depot/handover', { method: 'POST', body: { deliveryIds } }),
  returnToDepot: (deliveryId: string, reason: string) => apiRequest(`/depot/deliveries/${deliveryId}/return`, { method: 'POST', body: { reason } }),

  updateTransport: (loadId: string, body: { carrierName?: string | null; transportReference?: string | null }) =>
    apiRequest(`/load-transport/${loadId}`, { method: 'PATCH', body }),
  updateArrivalDetails: (loadId: string, body: { arrivalLocation?: string | null; actualArrivalDate?: string | null }) =>
    apiRequest(`/load-arrival-details/${loadId}`, { method: 'PATCH', body }),

  recommendDrivers: (deliveryIds: string[]) =>
    apiRequest<{ areas: string[]; drivers: DriverRecommendation[] }>('/deliveries/recommend-drivers', { method: 'POST', body: { deliveryIds } }),
  setCollectionInstruction: (deliveryId: string, body: { instruction: CollectionInstruction | null; amount?: string; reason?: string }) =>
    apiRequest<ApiCollectionView>(`/deliveries/${deliveryId}/collection-instruction`, { method: 'PUT', body }),

  goodsCosts: (receivingId: string, signal?: AbortSignal) => apiRequest<{ data: GoodsCostAdjustment[] }>(`/goods-costs/receiving/${receivingId}`, { signal }),
  addGoodsCost: (receivingId: string, body: { amount: string; reason: string; reference?: string | null; receivingLineId?: string | null; merchantId?: string | null; clientMutationId?: string }) =>
    apiRequest<GoodsCostAdjustment>(`/goods-costs/receiving/${receivingId}`, { method: 'POST', body }),

  customerMoney: (customerId: string, signal?: AbortSignal) => apiRequest<CustomerMoneySummary>(`/customer-money/${customerId}`, { signal }),

  correctWeight: (shipmentId: string, body: { weightKg: string; reason: string }) =>
    apiRequest(`/shipment-weight/${shipmentId}`, { method: 'POST', body }),
}
