/** Backward-compatible re-exports */
export { accountsApi, type RecordPaymentInput, type RecordChargeInput } from './accounts'
export { expensesApi, type CreateExpenseInput } from './expenses'

import { accountsApi } from './accounts'
import { expensesApi } from './expenses'

export const financeApi = {
  recordPayment: accountsApi.recordPayment,
  createExpense: expensesApi.create,
}
