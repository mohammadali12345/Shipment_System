import { apiRequest } from './client'
import type { ApiDashboardResponse } from './types'

export const dashboardApi = {
  get: (signal?: AbortSignal) =>
    apiRequest<ApiDashboardResponse>('/dashboard', { signal }),
}
