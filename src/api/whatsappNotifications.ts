import { apiRequest, buildQuery } from './client'
import type { PaginatedResponse } from './types'

export type WhatsappNotificationStatus =
  | 'PENDING'
  | 'ATTEMPTED'
  | 'ACCEPTED'
  | 'DELIVERED'
  | 'READ'
  | 'FAILED'
  | 'SKIPPED'

export interface ApiWhatsappNotification {
  id: string
  entityType: string
  entityId: string
  templateName: string
  recipientPhone: string
  status: WhatsappNotificationStatus
  wabaMessageId: string | null
  idempotencyKey: string
  attemptedAt: string | null
  acceptedAt: string | null
  deliveredAt: string | null
  readAt: string | null
  failedAt: string | null
  errorCode: string | null
  errorMessage: string | null
  retryCount: number
  nextRetryAt: string | null
  createdAt: string
  updatedAt: string
}

export interface WhatsappNotificationListParams {
  page?: number
  pageSize?: number
  entityType?: string
  entityId?: string
  status?: string
  templateName?: string
  signal?: AbortSignal
}

export const whatsappNotificationsApi = {
  list: (params: WhatsappNotificationListParams = {}) =>
    apiRequest<PaginatedResponse<ApiWhatsappNotification>>(
      `/whatsapp-notifications${buildQuery({
        page: params.page,
        pageSize: params.pageSize,
        entityType: params.entityType,
        entityId: params.entityId,
        status: params.status,
        templateName: params.templateName,
      })}`,
      { signal: params.signal },
    ),

  get: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiWhatsappNotification>(`/whatsapp-notifications/${id}`, { signal }),

  /** Send again now, with the customer's current WhatsApp number. */
  retry: (id: string) =>
    apiRequest<ApiWhatsappNotification>(`/whatsapp-notifications/${id}/retry`, { method: 'POST' }),
}
