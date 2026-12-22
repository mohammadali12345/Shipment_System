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
  customers: number
  checkedShipments: number
  openIssues: number
  escalatedIssues: number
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
  arrivalProcessedAt?: string | null
  depotAssignee: { id: string; name: string } | null
  verificationState: VerificationState
  counts: DepotCounts
  /** Customers, codes, phones, shipment and bag numbers on the load (lower case), for the search box. */
  searchText?: string
  /** Who has goods on this load. */
  customers?: Array<{ id: string; name: string; code: string; parcels: number }>
}

/** What a customer owes (positive) or has in credit (negative), per currency. Empty = settled. */
export interface CustomerBalance { currency: string; balance: string }

/** The depot's count of one shipment. */
export interface DepotCheck {
  status: DepotCheckStatus
  receivedParcels: number
  damagedParcels: number
  /** The carton numbers that were ticked. Empty when only the number was typed. */
  receivedCartons: number[]
  note?: string | null
  checkedAt: string
  /** Saved on this device, not sent yet. */
  unsent?: boolean
}

export interface CartonRange { from: number; to: number; customerNumbers: boolean }
export interface DepotCustomer {
  id: string
  code: string
  name: string
  phone: string | null
  secondaryPhone: string | null
  address: string | null
  city: string | null
  locationNotes: string | null
  area: { name: string } | null
}

export interface DepotShipmentRow {
  id: string
  shipmentNumber: string
  packageBagNumber?: string | null
  parcels: number
  weightKg: string
  pieces: number
  description: string | null
  goodsType: { name: string } | null
  cartons: CartonRange
  plannedDriver: { id: string; name: string } | null
  customer: DepotCustomer & { areaId: string | null }
  depotCheck: (DepotCheck & { expectedParcels: number; checkedBy: string | null }) | null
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
  shipmentNumber: string | null
  customer: { id: string; name: string; code: string } | null
  reportedBy: string | null
  resolvedBy: string | null
}

export interface DepotLoadDetail extends DepotLoadSummary {
  origin?: string | null
  destination?: string | null
  verifiedBy: string | null
  shipments: DepotShipmentRow[]
  /** By customer id. */
  balances: Record<string, CustomerBalance[]>
  depotIssues: DepotIssue[]
  history: Array<{ id: string; at: string; by: string | null; text: string }>
}

export interface DepotCollection {
  amount: string
  currency: string
  rule: 'REQUIRED' | 'PARTIAL' | 'WAIVED_NOW' | 'NOTHING_DUE'
}

export interface DriverBoardDelivery {
  id: string
  deliveryNumber: string | null
  deliveryStatus: string
  driverId: string | null
  plannedDriverId: string | null
  plannedDeliveryDate: string | null
  rescheduledFor: string | null
  goodsHandedOverAt: string | null
  goodsHandedOverDriverId: string | null
  deliveryAddressSnapshot: string | null
  customerPhoneSnapshot: string | null
  failureReason: string | null
  exceptionReason: string | null
  area: { name: string } | null
  load: { id: string; loadNumber: string; status: string } | null
  driver: { id: string; name: string } | null
  customer: DepotCustomer
  shipment: { id: string; shipmentNumber: string; parcels: number; packageBagNumber: string | null; description: string | null; weightKg: string; cartons: CartonRange; depotCheck: DepotCheck | null }
  cartonsAtDepot: number
  cartonsSent: number
  handedOver: { batchNumber: string | null; cartons: number[] } | null
  preparedIn: { id: string; batchNumber: string } | null
  notReady: string | null
  collection: DepotCollection
}

export interface DriverBoardRow {
  driver: { id: string; name: string; phone: string | null; status: string; areas: string[] }
  assigned: DriverBoardDelivery[]
  planned: DriverBoardDelivery[]
  beforeArrival: Array<{ id: string; shipmentNumber: string; parcels: number; weightKg: string; plannedDeliveryDate: string | null; cartons: CartonRange; customer: DepotCustomer; load: { id: string; loadNumber: string; status: string; estimatedArrivalDate: string | null } | null }>
  batches: Array<{ id: string; batchNumber: string; note: string | null; preparedAt: string; preparedBy: string | null; deliveryIds: string[] }>
}

export interface DepotCustomerRow {
  customer: DepotCustomer
  parcels: number
  weightKg: string
  balances: CustomerBalance[]
  shipments: Array<{
    id: string; shipmentNumber: string; status: string; packageBagNumber: string | null; description: string | null; pieces: number; weightKg: string; parcels: number
    cartons: CartonRange
    goodsType: { name: string } | null
    plannedDriver: { id: string; name: string } | null
    load: { id: string; loadNumber: string; method: string; status: string; estimatedArrivalDate: string | null; arrivalProcessedAt: string | null; verifiedAt: string | null } | null
    depotCheck: DepotCheck | null
    delivery: { id: string; deliveryNumber: string | null; deliveryStatus: string; goodsHandedOverAt: string | null; driver: { id: string; name: string } | null; plannedDriver: { id: string; name: string } | null; collection: DepotCollection } | null
  }>
}

export type ReturnCondition = 'GOOD' | 'DAMAGED' | 'INCOMPLETE'
type BatchDelivery = { id: string; deliveryNumber: string | null; customer: { id: string; code: string; name: string }; shipment: { id: string; shipmentNumber: string } }
export interface DepotReturnRow {
  id: string
  cartons: number[]
  returnedAt: string
  returnedBy: string | null
  returnCondition: ReturnCondition
  returnCartons: number | null
  returnNote: string | null
  batch: { batchNumber: string; driver: { id: string; name: string } }
  delivery: BatchDelivery & { shipment: { parcels: number } }
}
export interface DepotHandoverRow {
  id: string
  batchNumber: string
  note: string | null
  preparedBy: string | null
  handedOverBy: string | null
  handedOverAt: string
  driver: { id: string; name: string }
  lines: Array<{ id: string; cartons: number[]; returnedAt: string | null; delivery: BatchDelivery }>
}
export interface DepotTask { key: string; label: string; hint: string; count: number; tone: 'todo' | 'problem' | 'waiting'; to: string; customers: Array<{ id: string; name: string; code: string }> }
export type HandoverItem = { deliveryId: string; cartons: number[] }

export interface DriverRecommendation {
  driver: { id: string; name: string; phone: string | null }
  score: number
  servesArea: boolean
  nearby: number
  workload: number
  planned: boolean
  reasons: string[]
}

/** A customer's money in one currency (server: customer/moneySummary.ts). */
export interface CustomerMoneyRow {
  currencyId: string
  currency: string
  status: 'CLEAR' | 'OWES' | 'IN_CREDIT'
  goodsUnpaid: boolean
  /** Positive: the customer owes us. */
  balance?: string
  goodsOwed?: string
  shippingAtDoor?: string
  unusedCredit?: string
  goodsPaid?: string
  shippingPaid?: string
  feesPaid?: string
  /** Not charged yet. Null for people who never see goods values. */
  goodsToConfirm?: string | null
  shippingComing?: string
}

export interface CustomerMoneySummary {
  customerId: string
  amountsVisible: boolean
  currencies: CustomerMoneyRow[]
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
  checkShipment: (shipmentId: string, body: { receivedParcels: number; damagedParcels?: number; note?: string; cartons?: number[]; countedAt?: string }) =>
    apiRequest(`/depot/shipments/${shipmentId}/check`, { method: 'POST', body }),
  reportIssue: (loadId: string, body: { kind: DepotIssueKind; parcels?: number; reference?: string; shipmentId?: string; description: string }) =>
    apiRequest<DepotIssue>(`/depot/loads/${loadId}/issues`, { method: 'POST', body }),
  updateIssue: (issueId: string, body: { action: 'ESCALATE' | 'RESOLVE'; resolution?: string }) =>
    apiRequest<DepotIssue>(`/depot/issues/${issueId}`, { method: 'POST', body }),
  completeVerification: (loadId: string) => apiRequest(`/depot/loads/${loadId}/complete`, { method: 'POST', body: {} }),
  reopenVerification: (loadId: string, reason: string) => apiRequest(`/depot/loads/${loadId}/reopen`, { method: 'POST', body: { reason } }),
  driverBoard: (signal?: AbortSignal) => apiRequest<{ data: DriverBoardRow[]; waiting: DriverBoardDelivery[]; waitingTotal: number; balances: Record<string, CustomerBalance[]> }>('/depot/driver-board', { signal }),
  handOver: (items: HandoverItem[]) => apiRequest<unknown[]>('/depot/handover', { method: 'POST', body: { items } }),
  returnToDepot: (deliveryId: string, body: { reason: string; condition: ReturnCondition; cartons: number }) => apiRequest(`/depot/deliveries/${deliveryId}/return`, { method: 'POST', body }),
  depotTasks: (signal?: AbortSignal) => apiRequest<{ data: DepotTask[] }>('/depot/tasks', { signal }),
  depotCustomers: (q: string, signal?: AbortSignal) => apiRequest<{ data: DepotCustomerRow[]; truncated: boolean }>(`/depot/customers?q=${encodeURIComponent(q)}`, { signal }),
  depotReturns: (signal?: AbortSignal) => apiRequest<{ waiting: DriverBoardDelivery[]; done: DepotReturnRow[] }>('/depot/returns', { signal }),
  depotHandovers: (signal?: AbortSignal) => apiRequest<{ data: DepotHandoverRow[] }>('/depot/handovers', { signal }),
  depotStaff: (signal?: AbortSignal) => apiRequest<{ data: Array<{ id: string; name: string }> }>('/depot/staff', { signal }),
  assignDepotLoad: (loadId: string, userId: string | null) => apiRequest(`/depot/loads/${loadId}/assignee`, { method: 'PUT', body: { userId } }),
  prepareBatch: (deliveryIds: string[], note?: string) => apiRequest<{ batchNumber: string }>('/depot/batches', { method: 'POST', body: { deliveryIds, note } }),
  handOverBatch: (batchId: string, items: HandoverItem[]) => apiRequest(`/depot/batches/${batchId}/handover`, { method: 'POST', body: { items } }),
  cancelBatch: (batchId: string) => apiRequest(`/depot/batches/${batchId}/cancel`, { method: 'POST', body: {} }),

  updateTransport: (loadId: string, body: { carrierName?: string | null; transportReference?: string | null }) =>
    apiRequest(`/load-transport/${loadId}`, { method: 'PATCH', body }),
  updateArrivalDetails: (loadId: string, body: { arrivalLocation?: string | null; actualArrivalDate?: string | null }) =>
    apiRequest(`/load-arrival-details/${loadId}`, { method: 'PATCH', body }),

  recommendDrivers: (deliveryIds: string[], shipmentIds: string[] = []) =>
    apiRequest<{ areas: string[]; drivers: DriverRecommendation[] }>('/deliveries/recommend-drivers', { method: 'POST', body: { deliveryIds, shipmentIds } }),
  setCollectionInstruction: (deliveryId: string, body: { instruction: CollectionInstruction | null; amount?: string; reason?: string }) =>
    apiRequest<ApiCollectionView>(`/deliveries/${deliveryId}/collection-instruction`, { method: 'PUT', body }),

  goodsCosts: (receivingId: string, signal?: AbortSignal) => apiRequest<{ data: GoodsCostAdjustment[] }>(`/goods-costs/receiving/${receivingId}`, { signal }),
  addGoodsCost: (receivingId: string, body: { amount: string; reason: string; reference?: string | null; receivingLineId?: string | null; merchantId?: string | null; clientMutationId?: string }) =>
    apiRequest<GoodsCostAdjustment>(`/goods-costs/receiving/${receivingId}`, { method: 'POST', body }),

  customerMoney: (customerId: string, signal?: AbortSignal) => apiRequest<CustomerMoneySummary>(`/customer-money/${customerId}`, { signal }),

  correctWeight: (shipmentId: string, body: { weightKg: string; reason: string }) =>
    apiRequest(`/shipment-weight/${shipmentId}`, { method: 'POST', body }),
}
