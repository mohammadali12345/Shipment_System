import { apiRequest } from './client'
import type { ApiExpenseCategory } from './masterData'
import type { ApiArea, ApiCurrency, ApiGoodsType, ApiPricingRule, ApiSettingsBundle } from './types'

export const settingsApi = {
  get: (signal?: AbortSignal) =>
    apiRequest<ApiSettingsBundle>('/settings', { signal }),

  updateGeneral: (key: string, value: unknown) =>
    apiRequest<{ id: string; key: string; value: unknown }>(`/settings/general/${key}`, {
      method: 'PATCH',
      body: { value },
    }),

  createArea: (name: string) =>
    apiRequest<ApiArea>('/settings/areas', { method: 'POST', body: { name } }),

  updateArea: (id: string, input: { name?: string; active?: boolean }) =>
    apiRequest<ApiArea>(`/settings/areas/${id}`, { method: 'PATCH', body: input }),

  createGoodsType: (name: string) =>
    apiRequest<ApiGoodsType>('/settings/goods-types', { method: 'POST', body: { name } }),

  updateGoodsType: (id: string, input: { name?: string; active?: boolean }) =>
    apiRequest<ApiGoodsType>(`/settings/goods-types/${id}`, { method: 'PATCH', body: input }),

  createExpenseCategory: (name: string) =>
    apiRequest<ApiExpenseCategory>('/settings/expense-categories', { method: 'POST', body: { name } }),

  updateExpenseCategory: (id: string, input: { name?: string; active?: boolean }) =>
    apiRequest<ApiExpenseCategory>(`/settings/expense-categories/${id}`, { method: 'PATCH', body: input }),

  createAirportPort: (input: { name: string; method: 'AIR' | 'SEA' | 'LAND' }) =>
    apiRequest<{ id: string; name: string; method: string; active: boolean }>(
      '/settings/airports-ports',
      { method: 'POST', body: input },
    ),

  updateAirportPort: (id: string, input: { name?: string; active?: boolean }) =>
    apiRequest<{ id: string; name: string }>(`/settings/airports-ports/${id}`, {
      method: 'PATCH',
      body: input,
    }),

  updatePricingRule: (id: string, input: { ratePerKg?: string; active?: boolean }) =>
    apiRequest<ApiPricingRule>(`/settings/pricing-rules/${id}`, { method: 'PATCH', body: input }),

  updateCurrency: (id: string, input: { name?: string; symbol?: string | null; active?: boolean }) =>
    apiRequest<ApiCurrency>(`/settings/currencies/${id}`, { method: 'PATCH', body: input }),

  updateNumberSequencePrefix: (id: string, prefix: string) =>
    apiRequest<{ id: string; entityKey: string; prefix: string; padLength: number; lastValue: number }>(
      `/settings/number-sequences/${id}`,
      { method: 'PATCH', body: { prefix } },
    ),
}
