import { apiRequest } from './client'

export interface ApiCashbox {
  id: string
  name: string
  currency: { id: string; code: string; name: string }
  balance: string
}

export const cashboxesApi = {
  list: (signal?: AbortSignal) => apiRequest<{ data: ApiCashbox[] }>('/cashboxes', { signal }),
}
