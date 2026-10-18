import { apiRequest, buildQuery, newClientMutationId } from './client'
import type {
  ApiEmployeeListItem,
  ApiLedgerEntry,
  EmployeeListParams,
  EmployeeListSummary,
  PaginatedResponse,
} from './types'

export interface CreateEmployeeInput {
  name: string
  phone: string
  roleTitle: string
  department?: string
  hireDate?: string
}

export interface UpdateEmployeeInput extends Partial<CreateEmployeeInput> {
  status?: 'ACTIVE' | 'INACTIVE'
}

export interface RecordAdvanceInput {
  employeeAccountId: string
  amount: string
  description: string
  clientMutationId?: string
  cashboxAccountId: string
}

export interface RecordRepaymentInput {
  employeeAccountId: string
  amount: string
  description: string
  clientMutationId?: string
  cashboxAccountId: string
}

export type EmployeeListResponse = PaginatedResponse<ApiEmployeeListItem> & {
  summary: EmployeeListSummary
}

export const employeesApi = {
  list: (params: EmployeeListParams = {}) =>
    apiRequest<EmployeeListResponse>(
      `/employees${buildQuery({
        page: params.page,
        pageSize: params.pageSize,
        search: params.search,
        status: params.status,
        outstanding: params.outstanding == null ? undefined : params.outstanding ? 'true' : 'false',
      })}`,
      { signal: params.signal },
    ),

  get: (id: string, signal?: AbortSignal) =>
    apiRequest<{
      employee: ApiEmployeeListItem
      accountId: string | null
      balance: { debit: string; credit: string; balance: string }
      advanceHistory: ApiLedgerEntry[]
    }>(`/employees/${id}`, { signal }),

  create: (input: CreateEmployeeInput) =>
    apiRequest<ApiEmployeeListItem>('/employees', { method: 'POST', body: input }),

  update: (id: string, input: UpdateEmployeeInput) =>
    apiRequest<ApiEmployeeListItem>(`/employees/${id}`, { method: 'PATCH', body: input }),

  deleteEligibility: (id: string, signal?: AbortSignal) =>
    apiRequest<{ canHardDelete: boolean; blockers: string[]; suggestArchive: boolean }>(`/employees/${id}/delete-eligibility`, { signal }),

  remove: (id: string) => apiRequest<{ ok: true }>(`/employees/${id}`, { method: 'DELETE' }),

  recordAdvance: (input: RecordAdvanceInput) =>
    apiRequest<{ id: string }>('/advances', {
      method: 'POST',
      body: { ...input, clientMutationId: input.clientMutationId ?? newClientMutationId() },
    }),

  recordRepayment: (input: RecordRepaymentInput) =>
    apiRequest<{ id: string }>('/repayments', {
      method: 'POST',
      body: { ...input, clientMutationId: input.clientMutationId ?? newClientMutationId() },
    }),
}
