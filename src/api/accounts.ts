import { apiRequest, buildQuery, newClientMutationId } from './client'
import type {
  AccountLedgerParams,
  AccountListParams,
  AccountListSummary,
  ApiAccountListItem,
  ApiLedgerEntry,
  PaginatedResponse,
} from './types'

export interface RecordPaymentInput {
  accountId: string
  amount: string
  paymentMethod: string
  reference?: string
  notes?: string
  clientMutationId?: string
  cashboxAccountId?: string
  /** What a customer's payment is for. */
  appliesTo?: 'SHIPPING' | 'GOODS'
  /** The customer pays more than they owe and the extra is kept as a clearly recorded credit. */
  allowCredit?: boolean
  /** Fee the money-transfer service kept (customer payments only). The cashbox receives amount − fee. */
  transferFee?: string
  /** Who bore the fee: the customer (charged as a separate fee) or the company (an expense). */
  feeBorneBy?: 'CUSTOMER' | 'COMPANY'
  /** Fee percent added on top of what the customer pays, for sending their money outside. */
  addFeePercent?: number
}

export interface CreateTransferInput {
  fromAccountId: string
  toAccountId: string
  amount: string
  feeAmount?: string
  feeDescription?: string
  reference?: string
  notes?: string
  transferredAt?: string
  clientMutationId?: string
}

export interface RecordChargeInput {
  accountId: string
  amount: string
  description: string
  type?: 'SHIPPING_CHARGE' | 'GOODS_CHARGE' | 'ADDITIONAL_FEE'
  referenceType?: 'SHIPMENT' | 'MANUAL'
  referenceId?: string
  notes?: string
  clientMutationId?: string
}

export type AccountListResponse = PaginatedResponse<ApiAccountListItem> & {
  summary: AccountListSummary
}

export type AccountLedgerResponse = {
  account: ApiAccountListItem & Record<string, unknown>
  balance: { debit: string; credit: string; balance: string }
  data: ApiLedgerEntry[]
  pagination: PaginatedResponse<ApiLedgerEntry>['pagination']
}

export const accountsApi = {
  list: (params: AccountListParams = {}) =>
    apiRequest<AccountListResponse>(
      `/accounts${buildQuery({
        page: params.page,
        pageSize: params.pageSize,
        search: params.search,
        type: params.type,
        currencyId: params.currencyId,
        outstanding: params.outstanding == null ? undefined : params.outstanding ? 'true' : 'false',
      })}`,
      { signal: params.signal },
    ),

  ledger: (accountId: string, params: AccountLedgerParams = {}) =>
    apiRequest<AccountLedgerResponse>(
      `/accounts/${accountId}/ledger${buildQuery({
        page: params.page,
        pageSize: params.pageSize,
        entryType: params.entryType,
        from: params.from,
        to: params.to,
      })}`,
      { signal: params.signal },
    ),

  recordPayment: (input: RecordPaymentInput) =>
    apiRequest<{ id: string }>('/payments', {
      method: 'POST',
      body: { ...input, clientMutationId: input.clientMutationId ?? newClientMutationId() },
    }),

  recordCharge: (input: RecordChargeInput) =>
    apiRequest<{ id: string }>('/charges', {
      method: 'POST',
      body: { ...input, clientMutationId: input.clientMutationId ?? newClientMutationId() },
    }),

  createTransfer: (input: CreateTransferInput) =>
    apiRequest<{ id: string; transferNumber: string }>('/transfers', {
      method: 'POST',
      body: { ...input, clientMutationId: input.clientMutationId ?? newClientMutationId() },
    }),
}
