import { apiRequest, buildQuery } from './client'
import type { ListParams, PaginatedResponse } from './types'

export interface ApiDebtRow {
  accountId: string
  accountType: 'CUSTOMER' | 'MERCHANT' | 'DRIVER' | 'EMPLOYEE'
  party: { name: string; code: string; phone: string; partyType: string; partyId: string | null }
  partyId: string | null
  direction: 'OWES_US' | 'WE_OWE'
  status: string
  currency: { id: string; code: string; name: string }
  balance: string
  signedBalance: string
  debitTotal: string
  creditTotal: string
  since: string | null
  lastActivity: string | null
  lastEntryType: string | null
  lastDescription: string | null
  lastCreatedBy: string | null
}

export interface DebtsListParams extends ListParams {
  accountType?: string
  direction?: 'OWES_US' | 'WE_OWE'
  currencyId?: string
  search?: string
}

export const debtsApi = {
  list(params: DebtsListParams = {}, signal?: AbortSignal) {
    return apiRequest<PaginatedResponse<ApiDebtRow> & { summary: Record<string, unknown> }>(
      `/debts${buildQuery(params as Record<string, string | number | undefined>)}`,
      { signal },
    )
  },
}
