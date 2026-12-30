import { apiRequest, buildQuery } from './client'

/** Customers always pay into the Lebanon cashbox; merchants are always paid from the Turkey cashbox. */
export type CashboxPurpose = 'CUSTOMER_PAYS' | 'MERCHANT_PAID'

export interface ApiCashbox {
  id: string
  name: string
  currency: { id: string; code: string; name: string }
  /** Null for a cashbox of the other office: its name can be chosen, its money is not shown. */
  balance: string | null
}

export const cashboxesApi = {
  list: (purpose?: CashboxPurpose, signal?: AbortSignal) => apiRequest<{ data: ApiCashbox[] }>(`/cashboxes${buildQuery({ for: purpose })}`, { signal }),
}
