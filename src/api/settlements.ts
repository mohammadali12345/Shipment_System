import { apiRequest, buildQuery, newClientMutationId } from './client'
import type {
  ApiSettlementListItem,
  PaginatedResponse,
  SettlementListParams,
  SettlementListSummary,
} from './types'

export interface CreateSettlementInput {
  accountId: string
  submittedAmount: string
  notes?: string
  settledAt?: string
  clientMutationId?: string
}

export type SettlementListResponse = PaginatedResponse<ApiSettlementListItem> & {
  summary: SettlementListSummary
}

export const settlementsApi = {
  list: (params: SettlementListParams = {}) =>
    apiRequest<SettlementListResponse>(
      `/settlements${buildQuery({
        page: params.page,
        pageSize: params.pageSize,
        search: params.search,
        accountId: params.accountId,
        accountType: params.accountType,
        status: params.status,
        currencyId: params.currencyId,
        from: params.from,
        to: params.to,
      })}`,
      { signal: params.signal },
    ),

  create: (input: CreateSettlementInput) =>
    apiRequest<ApiSettlementListItem>('/settlements', {
      method: 'POST',
      body: { ...input, clientMutationId: input.clientMutationId ?? newClientMutationId() },
    }),
}
