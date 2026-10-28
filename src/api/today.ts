import { apiRequest } from './client'

export interface CurrencyLine {
  code: string
  amount: string
}

/** What each person needs to see first. A block is null when the role may not see it. */
export interface MoneyTrend {
  currency: string
  otherCurrenciesHaveActivity: boolean
  days: Array<{ date: string; moneyIn: string; costs: string }>
}

export interface TodayOverview {
  role: string
  turkey: {
    receivingsWaiting: number
    shipmentsWaitingForLoad: number
    loadsBeingPrepared: number
    loadsOnTheWay: number
    doneToday: { goodsReceived: number; shipmentsCreated: number }
  } | null
  lebanon: {
    loadsToProcess: number
    deliveriesWithoutDriver: number
    deliveriesOut: number
    deliveriesFailed: number
    customersStillToPay: CurrencyLine[]
    doneToday: { deliveriesDelivered: number; paymentsReceived: CurrencyLine[]; handOvers: number }
  } | null
  drivers: {
    driversHolding: number
    cashHeld: CurrencyLine[]
    missingMoney: CurrencyLine[]
    weOweDrivers: CurrencyLine[]
  } | null
  money: {
    trend: MoneyTrend
    customersOweUs: CurrencyLine[]
    weOweMerchants: CurrencyLine[]
    advancesOwedToUs: CurrencyLine[]
    cashboxes: Array<{ id: string; name: string; currency: string; balance: string }>
  } | null
  costsThisMonth: { turkey: CurrencyLine[]; lebanon: CurrencyLine[]; company: CurrencyLine[] } | null
  todayFinance: { income: CurrencyLine[]; expenses: CurrencyLine[]; net: CurrencyLine[] } | null
}

export const todayApi = {
  get: (signal?: AbortSignal) => apiRequest<TodayOverview>('/dashboard/today', { signal }),
}
