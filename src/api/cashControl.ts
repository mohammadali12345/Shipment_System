import { apiRequest, buildQuery, newClientMutationId } from './client'
import type { PaginatedResponse } from './types'

export type ReversalKind = 'COLLECTION' | 'EXPENSE' | 'TRANSFER' | 'HANDOVER' | 'GOODS_FUNDING' | 'CASH_MOVEMENT' | 'LEDGER_ENTRY' | 'ORDER_DEPOSIT' | 'CREDIT_NOTE' | 'GOODS_RETURN_SETTLEMENT' | 'DRIVER_SHORTAGE_ACTION' | 'HANDOVER_SHORTAGE' | 'GOODS_COST_ADJUSTMENT'

export interface ReverseInput {
  kind: ReversalKind
  id: string
  reason: string
}

export type CashMovementKind = 'OPENING_BALANCE' | 'OWNER_INJECTION' | 'COMPANY_INJECTION' | 'OWNER_WITHDRAWAL'

export type CashCountStatus = 'MATCHED' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'EXPIRED'

export interface CashSummaryRow {
  id: string
  name: string
  currency: { id: string; code: string; name: string }
  balance: string
  hasOpeningBalance: boolean
  pendingCounts: number
  lastCount: { id: string; countNumber: string; countedAt: string; status: CashCountStatus; difference: string; countedAmount: string } | null
}

export interface CashMovementRow {
  id: string
  movementNumber: string
  kind: CashMovementKind
  amount: string
  occurredAt: string
  person: string | null
  reason: string
  reversedAt: string | null
  account: { id: string; label: string | null }
  currency: { code: string }
  createdBy: { id: string; name: string }
}

export interface CashCountRow {
  id: string
  countNumber: string
  countedAmount: string
  systemBalance: string
  difference: string
  status: CashCountStatus
  explanation: string | null
  decisionNote: string | null
  countedAt: string
  account: { id: string; label: string | null }
  currency: { code: string }
  createdBy: { id: string; name: string }
  decidedBy: { id: string; name: string } | null
}

export interface DataCheck {
  id: string
  title: string
  explanation: string
  severity: 'ERROR' | 'WARNING' | 'INFO'
  count: number
  examples: Array<Record<string, string>>
}

export interface DataChecksResult {
  ranAt: string
  summary: { errors: number; warnings: number; info: number; checks: number }
  checks: DataCheck[]
}

export const cashControlApi = {
  reverse: (input: ReverseInput) => apiRequest<{ id: string; reversalNumber: string }>('/reversals', { method: 'POST', body: input }),

  /** Reversals, newest first (who reversed what, and why). */
  reversals: (params: { page?: number; pageSize?: number } = {}, signal?: AbortSignal) =>
    apiRequest<{ data: Array<{ id: string; reversalNumber: string; originalType: string; originalId: string; reason: string; createdAt: string; createdBy: { id: string; name: string } | null }>; pagination: { total: number; totalPages: number } }>(
      `/reversals?page=${params.page ?? 1}&pageSize=${params.pageSize ?? 20}`, { signal }),

  summary: (signal?: AbortSignal) => apiRequest<{ data: CashSummaryRow[] }>('/cash/summary', { signal }),

  movements: (params: { accountId?: string; page?: number; pageSize?: number }, signal?: AbortSignal) =>
    apiRequest<PaginatedResponse<CashMovementRow>>(`/cash/movements${buildQuery(params)}`, { signal }),

  recordMovement: (input: { kind: CashMovementKind; accountId: string; amount: string; person?: string; reason: string; occurredAt?: string; confirmDuplicate?: boolean }) =>
    apiRequest<{ id: string }>('/cash/movements', { method: 'POST', body: { ...input, clientMutationId: newClientMutationId() } }),

  counts: (params: { accountId?: string; status?: string; page?: number; pageSize?: number }, signal?: AbortSignal) =>
    apiRequest<PaginatedResponse<CashCountRow>>(`/cash/counts${buildQuery(params)}`, { signal }),

  recordCount: (input: { accountId: string; countedAmount: string; explanation?: string }) =>
    apiRequest<CashCountRow>('/cash/counts', { method: 'POST', body: { ...input, clientMutationId: newClientMutationId() } }),

  decideCount: (id: string, input: { decision: 'APPROVE' | 'REJECT'; note?: string }) =>
    apiRequest<CashCountRow>(`/cash/counts/${id}/decision`, { method: 'POST', body: input }),

  /** Daily closing (owner decisions C1–C6): recent days of a cashbox, close a day, reopen (Admin). */
  days: (accountId: string, signal?: AbortSignal) => apiRequest<CashboxDays>(`/cash/days/${accountId}`, { signal }),
  closeDay: (accountId: string, day: string) => apiRequest<{ id: string }>(`/cash/days/${accountId}/close`, { method: 'POST', body: { day } }),
  reopenDay: (accountId: string, day: string, reason: string) => apiRequest<{ reopened: string[] }>(`/cash/days/${accountId}/reopen`, { method: 'POST', body: { day, reason } }),

  dataChecks: (signal?: AbortSignal) => apiRequest<DataChecksResult>('/finance/data-checks', { signal }),

  approvalLimits: (signal?: AbortSignal) => apiRequest<{ limits: Record<string, string> }>('/finance/approval-limits', { signal }),

  saveApprovalLimits: (limits: Record<string, string | null>) =>
    apiRequest<{ limits: Record<string, string> }>('/finance/approval-limits', { method: 'PUT', body: { limits } }),
}

export interface CashboxDays {
  today: string
  lastClosed: string | null
  openDaysWithActivity: number
  balanceNow: string
  days: Array<{
    day: string
    state: 'CLOSED' | 'OPEN'
    closingBalance: string | null
    movements: number
    close: { id: string; closedAt: string; closedById: string } | null
    history: Array<{ closedAt: string; reopenedAt: string | null; reopenReason: string | null; closingBalance: string }>
  }>
}
