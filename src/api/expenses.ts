import { apiRequest, buildQuery, newClientMutationId } from './client'
import type {
  ApiExpenseListItem,
  ExpenseListParams,
  ExpenseListSummary,
  PaginatedResponse,
} from './types'

export interface CreateExpenseInput {
  category?: string
  categoryId?: string
  amount: string
  currencyId: string
  expenseDate: string
  description: string
  loadId?: string
  merchantId?: string
  driverId?: string
  employeeId?: string
  reference?: string
  notes?: string
  clientMutationId?: string
  cashboxAccountId?: string
  paidFromCashbox?: boolean
  expenseType?: 'FIXED' | 'VARIABLE'
  isRecurring?: boolean
  recurrenceDay?: number
}

export type ExpenseListResponse = PaginatedResponse<ApiExpenseListItem> & {
  summary: ExpenseListSummary
}

export const expensesApi = {
  list: (params: ExpenseListParams = {}) =>
    apiRequest<ExpenseListResponse>(
      `/expenses${buildQuery({
        page: params.page,
        pageSize: params.pageSize,
        search: params.search,
        loadId: params.loadId,
        category: params.category,
        currencyId: params.currencyId,
        merchantId: params.merchantId,
        driverId: params.driverId,
        employeeId: params.employeeId,
        loadLinked: params.loadLinked == null ? undefined : params.loadLinked ? 'true' : 'false',
        from: params.from,
        to: params.to,
      })}`,
      { signal: params.signal },
    ),

  create: (input: CreateExpenseInput) =>
    apiRequest<ApiExpenseListItem>('/expenses', {
      method: 'POST',
      body: { ...input, clientMutationId: input.clientMutationId ?? newClientMutationId() },
    }),
}
