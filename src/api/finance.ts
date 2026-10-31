/** Backward-compatible re-exports */
export { accountsApi, type RecordPaymentInput, type RecordChargeInput } from './accounts'
export { expensesApi, type CreateExpenseInput } from './expenses'

import { apiRequest, buildQuery } from './client'
import { accountsApi } from './accounts'
import { expensesApi } from './expenses'

export interface MerchantPayableItem {
  merchantId: string
  merchantName: string
  merchantCode: string
  currency: string
  balance: string
  customers: Array<{
    customerId: string
    customerName: string
    customerCode: string
    receivingId: string
    receivingNumber: string
    goodsValue: string
    fundedAmount: string
    paymentStatus: string
  }>
}

export interface DailyCashboxEntry {
  date: string
  openingBalance: string
  inflow: string
  outflow: string
  closingBalance: string
  entries: Array<{
    id: string
    entryType: string
    amount: string
    isInflow: boolean
    description: string | null
    referenceType: string | null
    referenceId: string | null
    createdAt: string
  }>
}

export interface OfficeExpenseSummaryRow {
  office: string
  currency: string
  expenseType: string
  total: string
}

export interface OfficeExpenseDetailRow {
  id: string
  expenseNumber: string
  expenseDate: string
  amount: string
  currency: string
  description: string
  expenseType: string
  office: string
  categoryName: string
}

export interface OfficeExpenseReport {
  summary: OfficeExpenseSummaryRow[]
  detail: OfficeExpenseDetailRow[]
}

export interface DailyCashboxParams {
  from?: string
  to?: string
  signal?: AbortSignal
}

export interface OfficeExpenseParams {
  office?: 'TURKEY' | 'LEBANON'
  expenseType?: 'FIXED' | 'VARIABLE'
  from?: string
  to?: string
  signal?: AbortSignal
}

export const financeApi = {
  recordPayment: accountsApi.recordPayment,
  createExpense: expensesApi.create,

  merchantPayables: (signal?: AbortSignal) =>
    apiRequest<MerchantPayableItem[]>('/finance/merchant-payables', { signal }),

  dailyCashbox: (accountId: string, params: DailyCashboxParams = {}) =>
    apiRequest<DailyCashboxEntry[]>(
      `/finance/cashboxes/${accountId}/daily${buildQuery({ from: params.from, to: params.to })}`,
      { signal: params.signal },
    ),

  officeExpenses: (params: OfficeExpenseParams = {}) =>
    apiRequest<OfficeExpenseReport>(
      `/finance/office-expenses${buildQuery({ office: params.office, expenseType: params.expenseType, from: params.from, to: params.to })}`,
      { signal: params.signal },
    ),
}
