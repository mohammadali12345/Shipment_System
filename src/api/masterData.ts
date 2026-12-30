import { apiRequest, buildQuery } from './client'
import type { ApiArea, ApiCurrency, PaginatedResponse } from './types'

export interface ApiMerchant {
  id: string
  code: string
  name: string
  phone?: string | null
  status: 'ACTIVE' | 'INACTIVE'
}

export interface ApiDriver {
  id: string
  code: string
  name: string
  phone?: string | null
  status: 'ACTIVE' | 'UNAVAILABLE' | 'OFF_DUTY'
  areas?: Array<{ area: ApiArea }>
}

export interface ApiEmployee {
  id: string
  code: string
  name: string
  phone?: string | null
  roleTitle?: string | null
  status: 'ACTIVE' | 'INACTIVE'
}

export interface ApiGoodsType {
  id: string
  name: string
  active: boolean
}

export interface ApiExpenseCategory {
  id: string
  name: string
  /** Set for the 12 built-in categories. */
  key: string | null
  active: boolean
}

export interface ApiAirportPort {
  id: string
  name: string
  method: 'AIR' | 'SEA' | 'LAND'
  active: boolean
}

export interface ApiPricingRule {
  id: string
  method: 'AIR' | 'SEA' | 'LAND'
  ratePerKg: string
  currencyId: string
  currency: ApiCurrency
  active: boolean
}

export const masterDataApi = {
  areas: () => apiRequest<ApiArea[]>('/areas'),
  goodsTypes: () => apiRequest<ApiGoodsType[]>('/goods-types'),
  expenseCategories: () => apiRequest<ApiExpenseCategory[]>('/expense-categories'),
  goodsCommission: () => apiRequest<{ percent: number }>('/goods-commission'),
  transferFee: () => apiRequest<{ percent: number }>('/transfer-fee'),
  currencies: () => apiRequest<ApiCurrency[]>('/currencies'),
  airportsPorts: () => apiRequest<ApiAirportPort[]>('/airports-ports'),
  pricingRules: () => apiRequest<ApiPricingRule[]>('/pricing-rules'),
  merchants: (params: { page?: number; pageSize?: number; search?: string } = {}) =>
    apiRequest<PaginatedResponse<ApiMerchant>>(
      `/merchants${buildQuery(params)}`,
    ),
  drivers: (params: { page?: number; pageSize?: number; search?: string } = {}) =>
    apiRequest<PaginatedResponse<ApiDriver>>(`/drivers${buildQuery(params)}`),
  employees: (params: { page?: number; pageSize?: number } = {}) =>
    apiRequest<PaginatedResponse<ApiEmployee>>(`/employees${buildQuery(params)}`),
}
