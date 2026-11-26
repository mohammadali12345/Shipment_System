import { apiRequest, buildQuery } from './client'

export interface SearchHit {
  id: string
  title: string
  subtitle: string
  to: string
}

export interface SearchGroup {
  type: string
  label: string
  items: SearchHit[]
}

export interface AppAlert {
  id: string
  level: 'danger' | 'warning' | 'info'
  text: string
  to: string
}

export const searchApi = {
  /** Exact code (bag, receiving, shipment, delivery or load number) → the one record it opens, or null. */
  scan: (code: string, signal?: AbortSignal) =>
    apiRequest<{ match: { type: 'receiving' | 'shipment' | 'delivery' | 'load'; id: string; label: string; to: string } | null }>(`/search/scan${buildQuery({ code })}`, { signal }),
  search: (q: string, signal?: AbortSignal) =>
    apiRequest<{ groups: SearchGroup[] }>(`/search${buildQuery({ q })}`, { signal }),
  alerts: (signal?: AbortSignal) => apiRequest<{ data: AppAlert[] }>('/dashboard/alerts', { signal }),
}
