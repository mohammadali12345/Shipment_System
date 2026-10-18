import { apiRequest } from './client'

export interface MoneyLine {
  code: string
  amount: string
}

/** A read-only snapshot of the company's money, in plain terms. */
export interface MoneyOverview {
  customersOwe: {
    totals: MoneyLine[]
    count: number
    top: Array<{ id: string; code: string; name: string; currency: string; amount: string; limit: string | null; overLimit: boolean; status: string }>
  }
  merchantsOwed: {
    totals: MoneyLine[]
    count: number
    top: Array<{ id: string; code: string; name: string; currency: string; amount: string }>
  }
  customerCredit: { totals: MoneyLine[]; count: number }
  drivers: {
    holding: MoneyLine[]
    missing: MoneyLine[]
    weOwe: MoneyLine[]
    rows: Array<{ id: string; name: string; currency: string; holding: string; missing: string; earnings: string; lastHandover: string | null }>
  }
  advancesNotPaidBack: MoneyLine[]
  cash: Array<{ id: string; name: string; currency: string; balance: string }>
  thisMonth: { moneyIn: MoneyLine[]; goodsMoneyReceived: MoneyLine[]; costs: MoneyLine[]; profit: MoneyLine[] }
  alerts: Array<{ id: string; level: 'warning' | 'danger' | 'info'; text: string; to: string }>
}

export const moneyOverviewApi = {
  get: (signal?: AbortSignal) => apiRequest<MoneyOverview>('/money/overview', { signal }),
}
