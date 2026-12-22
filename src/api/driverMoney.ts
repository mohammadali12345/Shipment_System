import { apiRequest, buildQuery, newClientMutationId } from './client'
import type { PaginatedResponse } from './types'

/** The four separate balances a driver has. Amounts are decimal strings. */
export interface DriverMoney {
  currency: { id: string; code: string; name: string } | null
  accounts: Partial<Record<'MAIN' | 'DRIVER_EARNINGS' | 'DRIVER_ADVANCE' | 'DRIVER_SHORTAGE', string>>
  /** Customer cash the driver is holding for the company. */
  cashHeld: string
  /** Money confirmed missing. Still owed by the driver. */
  shortage: string
  /** Advance the driver has not paid back. */
  advanceOutstanding: string
  /** Delivery earnings the company has not paid yet. */
  earningsOwed: string
  /** Cash held + shortage + advance, before any explicit deduction. */
  owedByDriver: string
}

export interface DriverMoneyOverviewRow {
  driver: { id: string; code: string; name: string; phone: string; status: string }
  money: DriverMoney
  lastHandover: { handedOverAt: string; handoverNumber: string } | null
}

/** One thing that happened to a driver's money. */
export interface DriverMoneyEvent {
  id: string
  at: string
  kind: 'COLLECTION' | 'HANDOVER' | 'EARNING' | 'EARNING_PAID' | 'ADVANCE_GIVEN' | 'ADVANCE_REPAID' | 'SHORTAGE' | 'SHORTAGE_CLEARED' | 'CASH_CHANGE'
  number: string | null
  amount: string
  currency: string
  /** Reversed by the office: shown, never counted. */
  reversed: boolean
  method?: string
  /** Collection: what the money paid. */
  forShipping?: string
  forGoods?: string
  advance?: string
  shortage?: string
  stillHolding?: string
  customer?: { id: string; name: string; code: string } | null
  shipmentNumber?: string | null
  deliveryId?: string | null
  by?: string | null
}

type Totals = Array<{ code: string; amount: string }>
export interface DriverMoneyHistory {
  /** All time, not only the rows shown. */
  totals: { collections: number; collected: Totals; collectedToday: Totals; handedOver: Totals; earned: Totals; toCollect: Totals; leftAfterDelivery: Totals }
  data: DriverMoneyEvent[]
  hasMore: boolean
}

export interface HandoverRecord {
  id: string
  handoverNumber: string
  handedOverAt: string
  heldBefore: string
  amountReceived: string
  earningsApplied: string
  advanceApplied: string
  shortageRecorded: string
  stillHolding: string
  deductionReason?: string | null
  shortageReason?: string | null
  notes?: string | null
  currency: { id: string; code: string }
  driver: { id: string; code: string; name: string }
  createdBy: { id: string; name: string }
}

export interface CreateHandoverInput {
  driverId: string
  cashboxAccountId: string
  /** Leave out to hand over everything the driver holds. */
  amountReceived?: string
  earningsApplied?: string
  advanceApplied?: string
  shortage?: string
  deductionReason?: string
  shortageReason?: string
  notes?: string
}

export interface DriverCashLegInput {
  driverId: string
  cashboxAccountId: string
  amount: string
  description: string
}

export interface DriverShortageAction {
  id: string
  actionNumber: string
  kind: 'REPAYMENT' | 'EARNINGS_DEDUCTION' | 'WRITE_OFF'
  amount: string
  reason: string
  acknowledgedName: string | null
  occurredAt: string
  reversedAt: string | null
}

export const driverMoneyApi = {
  /** Driver shortage actions (owner decisions S1–S5). */
  shortageActions: (driverId: string, signal?: AbortSignal) =>
    apiRequest<{ data: DriverShortageAction[] }>(`/drivers/${driverId}/shortage-actions`, { signal }),
  shortageAction: (driverId: string, input: { kind: DriverShortageAction['kind']; amount: string; reason: string; cashboxAccountId?: string; driverAcknowledged?: boolean; acknowledgedName?: string }) =>
    apiRequest<DriverShortageAction>(`/drivers/${driverId}/shortage-actions`, { method: 'POST', body: { ...input, clientMutationId: newClientMutationId() } }),

  overview: (signal?: AbortSignal) =>
    apiRequest<{ data: DriverMoneyOverviewRow[] }>('/handovers/overview', { signal }),

  mine: (signal?: AbortSignal) => apiRequest<DriverMoney>('/drivers/me/money', { signal }),

  /** `driverId` left out: the signed-in driver. */
  history: (driverId: string | undefined, limit: number, signal?: AbortSignal) =>
    apiRequest<DriverMoneyHistory>(`/drivers/${driverId ?? 'me'}/money/history${buildQuery({ limit })}`, { signal }),

  forDriver: (driverId: string, signal?: AbortSignal) =>
    apiRequest<DriverMoney>(`/drivers/${driverId}/money`, { signal }),

  handovers: (params: { page?: number; pageSize?: number; driverId?: string; from?: string; to?: string } = {}, signal?: AbortSignal) =>
    apiRequest<PaginatedResponse<HandoverRecord>>(
      `/handovers${buildQuery({ page: params.page, pageSize: params.pageSize, driverId: params.driverId, from: params.from, to: params.to })}`,
      { signal },
    ),

  createHandover: (input: CreateHandoverInput) =>
    apiRequest<HandoverRecord>('/handovers', {
      method: 'POST',
      body: { ...input, clientMutationId: newClientMutationId() },
    }),

  giveAdvance: ({ driverId, ...body }: DriverCashLegInput) =>
    apiRequest<{ id: string }>(`/drivers/${driverId}/advances`, {
      method: 'POST',
      body: { ...body, clientMutationId: newClientMutationId() },
    }),

  advanceRepaid: ({ driverId, ...body }: DriverCashLegInput) =>
    apiRequest<{ id: string }>(`/drivers/${driverId}/advance-repayments`, {
      method: 'POST',
      body: { ...body, clientMutationId: newClientMutationId() },
    }),

  payEarnings: ({ driverId, ...body }: DriverCashLegInput) =>
    apiRequest<{ id: string }>(`/drivers/${driverId}/earnings-payouts`, {
      method: 'POST',
      body: { ...body, clientMutationId: newClientMutationId() },
    }),
}
