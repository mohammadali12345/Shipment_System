/**
 * WhatsApp Business API (Meta Cloud API) notification service.
 *
 * Design principles:
 *  - `whatsappNotifiedAt` on entities (Receiving/CustomerOrder/MerchantOrder) is ONLY set by
 *    staff clicking "confirm manual send" — this service NEVER touches those fields.
 *  - Every automated send attempt is recorded in the `WhatsappNotification` table with a full
 *    status lifecycle: PENDING → ATTEMPTED → ACCEPTED → DELIVERED → READ | FAILED | SKIPPED.
 *  - SKIPPED is recorded when credentials are absent or the customer has no WhatsApp number, so
 *    the absence of a notification is always visible and queryable.
 *  - Idempotency: one notification per (entityType, entityId, templateName) — subsequent calls
 *    for an ACCEPTED/DELIVERED/READ notification return the existing record without resending.
 *  - Retry: transient failures get up to MAX_RETRIES attempts with exponential back-off, stored
 *    in nextRetryAt. The retry is attempted on the next confirmWhatsapp call, or via
 *    POST /api/whatsapp-notifications/:id/retry.
 *  - Webhook: processWebhookDelivery() updates the status when Meta sends delivery receipts.
 *
 * Required env vars (all optional; absent = SKIPPED status recorded):
 *   WABA_PHONE_NUMBER_ID   – from Meta Business Suite > WhatsApp > API Setup
 *   WABA_ACCESS_TOKEN      – System User permanent access token (treat as secret; never log)
 *   WABA_API_VERSION       – defaults to v19.0
 *   WABA_WEBHOOK_VERIFY_TOKEN – arbitrary secret for Meta to verify our webhook endpoint
 *
 * Template naming: templates must exist in Meta Business Suite with matching names and Arabic
 * language code (ar). Change TEMPLATE_LANG here if your approved templates use another language.
 */

import type { PrismaClient, WhatsappStatus } from '@prisma/client'

const TEMPLATE_LANG = 'ar'
const MAX_RETRIES = 3
// Back-off delays in milliseconds: 1 min, 5 min, 15 min
const RETRY_DELAY_MS = [60_000, 300_000, 900_000] as const

export type WhatsappEntityType = 'Receiving' | 'CustomerOrder' | 'MerchantOrder' | 'Shipment'

export type WabaConfig = {
  phoneNumberId: string
  accessToken: string
  apiVersion: string
}

export function getWabaConfig(): WabaConfig | null {
  const id = process.env['WABA_PHONE_NUMBER_ID']
  const token = process.env['WABA_ACCESS_TOKEN']
  if (!id?.trim() || !token?.trim()) return null
  return {
    phoneNumberId: id.trim(),
    accessToken: token.trim(),
    apiVersion: (process.env['WABA_API_VERSION'] ?? 'v19.0').trim(),
  }
}

function idempotencyKey(
  entityType: WhatsappEntityType,
  entityId: string,
  templateName: string,
): string {
  return `${entityType}:${entityId}:${templateName}`
}

function retryDelayMs(attemptIndex: number): number {
  return RETRY_DELAY_MS[attemptIndex] ?? RETRY_DELAY_MS[RETRY_DELAY_MS.length - 1]
}

// Meta error codes that indicate a transient failure (retryable)
// https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
const TRANSIENT_ERROR_CODES = new Set([
  '500', '503', '429', '131056', 'NETWORK_ERROR',
])

function isTransient(errorCode: string): boolean {
  return TRANSIENT_ERROR_CODES.has(errorCode) || errorCode.startsWith('5')
}

// ─── Meta Cloud API call ──────────────────────────────────────────────────────

type MetaResult =
  | { ok: true; messageId: string }
  | { ok: false; errorCode: string; errorMessage: string }

async function callMetaApi(
  to: string,
  templateName: string,
  bodyParams: string[],
  config: WabaConfig,
): Promise<MetaResult> {
  const components =
    bodyParams.length > 0
      ? [
          {
            type: 'body',
            parameters: bodyParams.map((text) => ({ type: 'text', text })),
          },
        ]
      : []

  try {
    const res = await fetch(
      `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to,
          type: 'template',
          template: {
            name: templateName,
            language: { code: TEMPLATE_LANG },
            components,
          },
        }),
      },
    )

    const data = (await res.json()) as {
      messages?: [{ id: string }]
      error?: { code?: number; message?: string }
    }

    if (!res.ok) {
      const err = data.error
      return {
        ok: false,
        errorCode: err?.code != null ? String(err.code) : String(res.status),
        errorMessage: err?.message ?? `HTTP ${res.status}`,
      }
    }

    const messageId = data.messages?.[0]?.id
    if (!messageId) {
      return {
        ok: false,
        errorCode: 'NO_MESSAGE_ID',
        errorMessage: 'Meta API accepted the request but returned no message ID',
      }
    }

    return { ok: true, messageId }
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      errorMessage: err instanceof Error ? err.message : 'Network error',
    }
  }
}

// ─── Core send function ───────────────────────────────────────────────────────

export type NotificationResult = {
  notificationId: string
  status: WhatsappStatus
  wabaMessageId?: string
}

export type SendParams = {
  entityType: WhatsappEntityType
  entityId: string
  templateName: string
  recipientPhone: string
  bodyParams: string[]
}

/**
 * Creates or retrieves a WhatsappNotification and attempts to send via WABA.
 *
 * Never throws. All errors are recorded in the notification row.
 * Never touches `whatsappNotifiedAt` on entities — that is manual-staff-confirmation only.
 *
 * Idempotency rules:
 *  - ACCEPTED / DELIVERED / READ → return existing, no resend
 *  - ATTEMPTED → return existing, in-flight, no duplicate
 *  - FAILED with retries remaining and nextRetryAt passed → retry
 *  - FAILED with retries exhausted → return existing as FAILED
 *  - No WABA credentials or no phone → record SKIPPED
 */
export async function sendNotification(
  prisma: PrismaClient,
  params: SendParams,
): Promise<NotificationResult> {
  const key = idempotencyKey(params.entityType, params.entityId, params.templateName)
  const phone = params.recipientPhone.replace(/\s/g, '')

  const existing = await prisma.whatsappNotification.findUnique({
    where: { idempotencyKey: key },
  })

  // Idempotency: already in a terminal success state
  if (existing) {
    if (['ACCEPTED', 'DELIVERED', 'READ'].includes(existing.status)) {
      return { notificationId: existing.id, status: existing.status, wabaMessageId: existing.wabaMessageId ?? undefined }
    }
    // In-flight: don't duplicate
    if (existing.status === 'ATTEMPTED') {
      return { notificationId: existing.id, status: existing.status }
    }
    // Failed: check if we can retry
    if (existing.status === 'FAILED') {
      if (existing.retryCount >= MAX_RETRIES) {
        return { notificationId: existing.id, status: existing.status }
      }
      const canRetry = !existing.nextRetryAt || existing.nextRetryAt <= new Date()
      if (!canRetry) {
        return { notificationId: existing.id, status: existing.status }
      }
      // Fall through to retry below
    }
    // PENDING or retriable FAILED: proceed
  }

  const config = getWabaConfig()

  if (!config || !phone) {
    // Record SKIPPED — credentials absent or no phone number for this customer
    const notification = existing
      ? await prisma.whatsappNotification.update({
          where: { id: existing.id },
          data: { status: 'SKIPPED', updatedAt: new Date() },
        })
      : await prisma.whatsappNotification.create({
          data: {
            entityType: params.entityType,
            entityId: params.entityId,
            templateName: params.templateName,
            recipientPhone: phone || 'unknown',
            status: 'SKIPPED',
            idempotencyKey: key,
          },
        })
    return { notificationId: notification.id, status: 'SKIPPED' }
  }

  // Record ATTEMPTED before making the network call
  const now = new Date()
  const notification = existing
    ? await prisma.whatsappNotification.update({
        where: { id: existing.id },
        data: {
          status: 'ATTEMPTED',
          attemptedAt: now,
          errorCode: null,
          errorMessage: null,
          updatedAt: now,
        },
      })
    : await prisma.whatsappNotification.create({
        data: {
          entityType: params.entityType,
          entityId: params.entityId,
          templateName: params.templateName,
          recipientPhone: phone,
          status: 'ATTEMPTED',
          idempotencyKey: key,
          attemptedAt: now,
        },
      })

  // Attempt the Meta API call
  const result = await callMetaApi(phone, params.templateName, params.bodyParams, config)

  if (result.ok) {
    await prisma.whatsappNotification.update({
      where: { id: notification.id },
      data: {
        status: 'ACCEPTED',
        wabaMessageId: result.messageId,
        acceptedAt: new Date(),
        errorCode: null,
        errorMessage: null,
      },
    })
    return { notificationId: notification.id, status: 'ACCEPTED', wabaMessageId: result.messageId }
  }

  // Failed — determine if retryable
  const retryCount = (existing?.retryCount ?? 0) + 1
  const willRetry = isTransient(result.errorCode) && retryCount < MAX_RETRIES
  const nextRetryAt = willRetry ? new Date(Date.now() + retryDelayMs(retryCount - 1)) : null

  await prisma.whatsappNotification.update({
    where: { id: notification.id },
    data: {
      status: 'FAILED',
      failedAt: new Date(),
      errorCode: result.errorCode,
      errorMessage: result.errorMessage,
      retryCount,
      nextRetryAt,
    },
  })
  return { notificationId: notification.id, status: 'FAILED' }
}

// ─── Webhook delivery-status processing ─────────────────────────────────────

/** Status values Meta sends in webhook payloads for business-initiated messages. */
export type MetaWebhookStatus = 'sent' | 'delivered' | 'read' | 'failed'

// Status progression order — only advance, never downgrade (except FAILED which can always be set)
const STATUS_ORDER: WhatsappStatus[] = [
  'PENDING', 'ATTEMPTED', 'SKIPPED', 'ACCEPTED', 'DELIVERED', 'READ', 'FAILED',
]

/**
 * Updates a WhatsappNotification record when Meta sends a delivery-status webhook.
 * Safe to call multiple times with the same event (idempotent update).
 */
export async function processWebhookDelivery(
  prisma: PrismaClient,
  wabaMessageId: string,
  metaStatus: MetaWebhookStatus,
  timestamp: Date,
  errorCode?: string,
  errorMessage?: string,
): Promise<void> {
  if (!wabaMessageId) return

  const notification = await prisma.whatsappNotification.findUnique({
    where: { wabaMessageId },
  })
  if (!notification) return

  const statusMap: Record<MetaWebhookStatus, WhatsappStatus> = {
    sent: 'ACCEPTED',
    delivered: 'DELIVERED',
    read: 'READ',
    failed: 'FAILED',
  }
  const newStatus = statusMap[metaStatus]
  if (!newStatus) return

  // Don't downgrade (e.g. don't go READ → DELIVERED), except FAILED can always be set
  if (newStatus !== 'FAILED') {
    const currentIdx = STATUS_ORDER.indexOf(notification.status)
    const newIdx = STATUS_ORDER.indexOf(newStatus)
    if (newIdx <= currentIdx) return
  }

  const timestampField: Record<MetaWebhookStatus, string> = {
    sent: 'acceptedAt',
    delivered: 'deliveredAt',
    read: 'readAt',
    failed: 'failedAt',
  }

  await prisma.whatsappNotification.update({
    where: { id: notification.id },
    data: {
      status: newStatus,
      [timestampField[metaStatus]]: timestamp,
      ...(newStatus === 'FAILED' ? { errorCode: errorCode ?? 'WEBHOOK_FAILED', errorMessage: errorMessage ?? 'Failed per Meta webhook' } : {}),
    },
  })
}

// ─── Domain helpers (called from route handlers) ─────────────────────────────

/**
 * Sends "goods received" notification for a Turkey warehouse receiving.
 * Template: goods_received_notification — {{1}} customer name, {{2}} receiving number
 */
export function notifyGoodsReceived(
  prisma: PrismaClient,
  receivingId: string,
  phone: string | null | undefined,
  customerName: string,
  receivingNumber: string,
): Promise<NotificationResult> {
  return sendNotification(prisma, {
    entityType: 'Receiving',
    entityId: receivingId,
    templateName: 'goods_received_notification',
    recipientPhone: phone ?? '',
    bodyParams: [customerName, receivingNumber],
  })
}

/**
 * Sends "order created" notification for a customer order.
 * Template: order_created_confirmation — {{1}} customer name, {{2}} order number
 */
export function notifyCustomerOrderCreated(
  prisma: PrismaClient,
  orderId: string,
  phone: string | null | undefined,
  customerName: string,
  orderNumber: string,
): Promise<NotificationResult> {
  return sendNotification(prisma, {
    entityType: 'CustomerOrder',
    entityId: orderId,
    templateName: 'order_created_confirmation',
    recipientPhone: phone ?? '',
    bodyParams: [customerName, orderNumber],
  })
}

/**
 * Sends "merchant order update" notification.
 * Template: merchant_order_update — {{1}} customer name, {{2}} merchant order number
 */
export function notifyMerchantOrderUpdate(
  prisma: PrismaClient,
  merchantOrderId: string,
  phone: string | null | undefined,
  customerName: string,
  merchantOrderNumber: string,
): Promise<NotificationResult> {
  return sendNotification(prisma, {
    entityType: 'MerchantOrder',
    entityId: merchantOrderId,
    templateName: 'merchant_order_update',
    recipientPhone: phone ?? '',
    bodyParams: [customerName, merchantOrderNumber],
  })
}

/**
 * Sends "shipment dispatched" notification to the customer.
 *
 * Template: shipment_dispatched — must be approved in Meta Business Suite.
 * Variables: {{1}} customer name, {{2}} shipment number, {{3}} shipping method (AIR/SEA)
 *
 * Idempotency: one notification per shipment. Calling again after ACCEPTED/DELIVERED/READ
 * returns the existing record without resending.
 *
 * NOTE: Template approval is external to this codebase. Until Meta approves the template,
 * the notification will record status FAILED with a template-not-found error code.
 * See docs/whatsapp-templates.md for the template body and submission steps.
 */
export function notifyShipmentDispatched(
  prisma: PrismaClient,
  shipmentId: string,
  phone: string | null | undefined,
  customerName: string,
  shipmentNumber: string,
  method: 'AIR' | 'SEA' | 'LAND',
): Promise<NotificationResult> {
  const methodLabel = method === 'AIR' ? 'جوي' : method === 'LAND' ? 'بري' : 'بحري'
  return sendNotification(prisma, {
    entityType: 'Shipment',
    entityId: shipmentId,
    templateName: 'shipment_dispatched',
    recipientPhone: phone ?? '',
    bodyParams: [customerName, shipmentNumber, methodLabel],
  })
}
