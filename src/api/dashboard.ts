import { apiRequest } from './client'
import type { ApiDashboardResponse } from './types'

/** Read-only chart history. Each block is null when the person may not see it. */
export interface DashboardAnalytics {
  days: string[]
  shipments: {
    perDay: Array<{ date: string; received: number; delivered: number }>
    byStatus: Array<{ status: string; count: number }>
    byMethod: Array<{ method: 'AIR' | 'SEA'; count: number; weightKg: string }>
  } | null
  money: {
    currencies: Array<{
      code: string
      totalIn: string
      totalCosts: string
      days: Array<{ date: string; moneyIn: string; costs: string }>
    }>
  } | null
}

export const dashboardApi = {
  get: (signal?: AbortSignal) =>
    apiRequest<ApiDashboardResponse>('/dashboard', { signal }),
  analytics: (days: 7 | 30 | 90, signal?: AbortSignal) =>
    apiRequest<DashboardAnalytics>(`/dashboard/analytics?days=${days}`, { signal }),
}
