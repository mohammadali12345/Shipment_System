import { apiRequest, buildQuery } from './client'

export interface ApiAuditRow {
  id: string
  at: string
  action: string
  entityType: string
  entityId: string
  user: { id: string; name: string; role: string } | null
  before: unknown
  after: unknown
  /** Only the Admin receives these. */
  ipAddress?: string | null
  userAgent?: string | null
}

export interface AuditListResponse {
  data: ApiAuditRow[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
  canSeeSecurity: boolean
}

export interface AuditParams {
  page?: number
  pageSize?: number
  entityType?: string
  entityId?: string
  userId?: string
  action?: string
  from?: string
  to?: string
  search?: string
  signal?: AbortSignal
}

export const auditApi = {
  list: (params: AuditParams = {}) =>
    apiRequest<AuditListResponse>(
      `/audit${buildQuery({
        page: params.page,
        pageSize: params.pageSize,
        entityType: params.entityType,
        entityId: params.entityId,
        userId: params.userId,
        action: params.action,
        from: params.from,
        to: params.to,
        search: params.search,
      })}`,
      { signal: params.signal },
    ),
  filters: (signal?: AbortSignal) => apiRequest<{ entityTypes: string[]; actions: string[] }>('/audit/filters', { signal }),
}
