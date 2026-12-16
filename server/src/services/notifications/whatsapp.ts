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
 *    in nextRetryAt.
 *  - Webhook: processWebhookDelivery() updates the status when Meta sends delivery receipts.
 *
 *  - Retries run on their own: startWhatsappRetryWorker() checks every minute for due FAILED rows (and sends that
 *    were left ATTEMPTED by a crash). Staff can also press "Try again" (POST /api/whatsapp-notifications/:id/retry).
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

import { Prisma, type PrismaClient, type WhatsappNotification, type WhatsappStatus } from '@prisma/client'
import { toInternationalPhone } from './phone.js'

const TEMPLATE_LANG = 'ar'
const MAX_RETRIES = 3
// Back-off delays in milliseconds: 1 min, 5 min, 15 min
const RETRY_DELAY_MS = [60_000, 300_000, 900_000] as const
/** A send that has said nothing for this long (crash, restart, hung call) may be tried again. */
const STALE_ATTEMPT_MS = 5 * 60_000
/** Meta must answer within this time; otherwise the send counts as a network failure and is retried later. */
const META_TIMEOUT_MS = 15_000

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
        signal: AbortSignal.timeout(META_TIMEOUT_MS),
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

    const data = (await res.json().catch(() => ({}))) as {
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
 * Never touches `whatsappNotifiedAt` on entities — that is manual-staff-confirmation only.
 *
 * Idempotency rules:
 *  - ACCEPTED / DELIVERED / READ → return existing, no resend
 *  - ATTEMPTED (recent) → return existing, in-flight, no duplicate; ATTEMPTED older than 5 minutes → try again
 *  - FAILED with retries remaining and nextRetryAt passed → retry
 *  - FAILED with retries exhausted → return existing as FAILED (unless `force`, a staff "Try again")
 *  - No WABA credentials or no phone → record SKIPPED; a phone that cannot be a real number → FAILED INVALID_PHONE
 *
 * Only one caller can send a given row at a time: the row is claimed with a conditional update first, so two clicks
 * (or the retry worker and a click) never send the same message twice.
 */
export async function sendNotification(
  prisma: PrismaClient,
  params: SendParams,
  options: { force?: boolean } = {},
): Promise<NotificationResult> {
  const key = idempotencyKey(params.entityType, params.entityId, params.templateName)
  const rawPhone = params.recipientPhone.trim()
  const phone = toInternationalPhone(rawPhone)

  let existing = await prisma.whatsappNotification.findUnique({ where: { idempotencyKey: key } })

  const current = (row: WhatsappNotification): NotificationResult => ({
    notificationId: row.id,
    status: row.status,
    wabaMessageId: row.wabaMessageId ?? undefined,
  })

  if (existing) {
    if (['ACCEPTED', 'DELIVERED', 'READ'].includes(existing.status)) return current(existing)
    if (existing.status === 'ATTEMPTED') {
      const since = existing.attemptedAt?.getTime() ?? existing.updatedAt.getTime()
      if (Date.now() - since < STALE_ATTEMPT_MS) return current(existing)
    }
    if (existing.status === 'FAILED' && !options.force) {
      if (existing.retryCount >= MAX_RETRIES) return current(existing)
      if (existing.nextRetryAt && existing.nextRetryAt > new Date()) return current(existing)
      if (!existing.nextRetryAt && existing.failedAt) return current(existing) // permanent failure
    }
    if (existing.status === 'SKIPPED' && !options.force) return current(existing)
  }

  const config = getWabaConfig()

  if (!config || !rawPhone) {
    if (existing) {
      const row = await prisma.whatsappNotification.update({
        where: { id: existing.id },
        data: { status: 'SKIPPED', recipientPhone: rawPhone || existing.recipientPhone },
      })
      return current(row)
    }
    try {
      const row = await prisma.whatsappNotification.create({
        data: {
          entityType: params.entityType,
          entityId: params.entityId,
          templateName: params.templateName,
          recipientPhone: rawPhone || 'unknown',
          status: 'SKIPPED',
          idempotencyKey: key,
        },
      })
      return current(row)
    } catch (err) {
      return afterDuplicate(prisma, key, err)
    }
  }

  // Claim the row: ATTEMPTED is written only if nobody else changed it since we read it.
  const now = new Date()
  let notification: WhatsappNotification
  if (existing) {
    const claimed = await prisma.whatsappNotification.updateMany({
      where: { id: existing.id, status: existing.status, updatedAt: existing.updatedAt },
      data: { status: 'ATTEMPTED', attemptedAt: now, errorCode: null, errorMessage: null, recipientPhone: phone ?? rawPhone },
    })
    if (claimed.count !== 1) {
      existing = await prisma.whatsappNotification.findUniqueOrThrow({ where: { id: existing.id } })
      return current(existing)
    }
    notification = await prisma.whatsappNotification.findUniqueOrThrow({ where: { id: existing.id } })
  } else {
    try {
      notification = await prisma.whatsappNotification.create({
        data: {
          entityType: params.entityType,
          entityId: params.entityId,
          templateName: params.templateName,
          recipientPhone: phone ?? rawPhone,
          status: 'ATTEMPTED',
          idempotencyKey: key,
          attemptedAt: now,
        },
      })
    } catch (err) {
      return afterDuplicate(prisma, key, err)
    }
  }

  const priorRetries = options.force ? 0 : (existing?.retryCount ?? 0)

  if (!phone) {
    const row = await prisma.whatsappNotification.update({
      where: { id: notification.id },
      data: {
        status: 'FAILED',
        failedAt: new Date(),
        errorCode: 'INVALID_PHONE',
        errorMessage: `"${rawPhone}" is not a phone number WhatsApp can use. Fix the customer's WhatsApp number, then try again.`,
        retryCount: priorRetries + 1,
        nextRetryAt: null,
      },
    })
    return current(row)
  }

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
        nextRetryAt: null,
      },
    })
    return { notificationId: notification.id, status: 'ACCEPTED', wabaMessageId: result.messageId }
  }

  const retryCount = priorRetries + 1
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

/** Two first sends at once: the second loses the unique key race and simply reports the first one's row. */
async function afterDuplicate(prisma: PrismaClient, key: string, err: unknown): Promise<NotificationResult> {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    const row = await prisma.whatsappNotification.findUniqueOrThrow({ where: { idempotencyKey: key } })
    return { notificationId: row.id, status: row.status, wabaMessageId: row.wabaMessageId ?? undefined }
  }
  throw err
}

// ─── Retries ─────────────────────────────────────────────────────────────────

/** Rebuilds what a stored notification should say, from the record it is about (the customer's current number). */
export async function rebuildSendParams(
  prisma: PrismaClient,
  row: Pick<WhatsappNotification, 'entityType' | 'entityId' | 'templateName'>,
): Promise<SendParams | null> {
  const base = { entityType: row.entityType as WhatsappEntityType, entityId: row.entityId, templateName: row.templateName }
  switch (row.entityType) {
    case 'Receiving': {
      const r = await prisma.receiving.findUnique({
        where: { id: row.entityId },
        select: { receivingNumber: true, customer: { select: { name: true, whatsApp: true } } },
      })
      return r ? { ...base, recipientPhone: r.customer.whatsApp ?? '', bodyParams: [r.customer.name, r.receivingNumber] } : null
    }
    case 'CustomerOrder': {
      const o = await prisma.customerOrder.findUnique({
        where: { id: row.entityId },
        select: { orderNumber: true, customer: { select: { name: true, whatsApp: true } } },
      })
      return o ? { ...base, recipientPhone: o.customer.whatsApp ?? '', bodyParams: [o.customer.name, o.orderNumber] } : null
    }
    case 'MerchantOrder': {
      const o = await prisma.merchantOrder.findUnique({
        where: { id: row.entityId },
        select: { merchantOrderNumber: true, customer: { select: { name: true, whatsApp: true } } },
      })
      return o ? { ...base, recipientPhone: o.customer.whatsApp ?? '', bodyParams: [o.customer.name, o.merchantOrderNumber] } : null
    }
    case 'Shipment': {
      const sh = await prisma.shipment.findUnique({
        where: { id: row.entityId },
        select: { shipmentNumber: true, method: true, customer: { select: { name: true, whatsApp: true } } },
      })
      if (!sh) return null
      const methodLabel = sh.method === 'AIR' ? 'جوي' : sh.method === 'LAND' ? 'بري' : 'بحري'
      return { ...base, recipientPhone: sh.customer.whatsApp ?? '', bodyParams: [sh.customer.name, sh.shipmentNumber, methodLabel] }
    }
    default:
      return null
  }
}

/** Sends again every message that is due: FAILED with a retry time that has passed, or stuck in ATTEMPTED. */
export async function retryDueNotifications(prisma: PrismaClient, limit = 25): Promise<{ tried: number }> {
  if (!getWabaConfig()) return { tried: 0 }
  const now = new Date()
  const due = await prisma.whatsappNotification.findMany({
    where: {
      OR: [
        { status: 'FAILED', nextRetryAt: { lte: now }, retryCount: { lt: MAX_RETRIES } },
        { status: 'ATTEMPTED', attemptedAt: { lt: new Date(now.getTime() - STALE_ATTEMPT_MS) } },
      ],
    },
    orderBy: { nextRetryAt: 'asc' },
    take: limit,
  })
  let tried = 0
  for (const row of due) {
    const params = await rebuildSendParams(prisma, row)
    if (!params) {
      await prisma.whatsappNotification.updateMany({
        where: { id: row.id, status: row.status },
        data: { status: 'FAILED', nextRetryAt: null, errorCode: 'RECORD_GONE', errorMessage: 'The record this message was about no longer exists.' },
      })
      continue
    }
    await sendNotification(prisma, params)
    tried++
  }
  return { tried }
}

/** Staff pressed "Try again": send now with the customer's current number, whatever the earlier tries were. */
export async function retryNotificationNow(prisma: PrismaClient, id: string): Promise<NotificationResult | null> {
  const row = await prisma.whatsappNotification.findUnique({ where: { id } })
  if (!row) return null
  if (['ACCEPTED', 'DELIVERED', 'READ'].includes(row.status)) {
    return { notificationId: row.id, status: row.status, wabaMessageId: row.wabaMessageId ?? undefined }
  }
  const params = await rebuildSendParams(prisma, row)
  if (!params) return null
  return sendNotification(prisma, params, { force: true })
}

type RetryLog = { error: (obj: unknown, msg?: string) => void; info?: (obj: unknown, msg?: string) => void }

/**
 * Starts the background retry loop (every minute). Does nothing when WhatsApp is not configured.
 * Returns a stop function (call it on shutdown).
 */
export function startWhatsappRetryWorker(prisma: PrismaClient, log: RetryLog, intervalMs = 60_000): () => void {
  let running = false
  const tick = async () => {
    if (running || !getWabaConfig()) return
    running = true
    try {
      const { tried } = await retryDueNotifications(prisma)
      if (tried > 0) log.info?.({ tried }, 'whatsapp retries sent')
    } catch (err) {
      log.error({ err }, 'whatsapp retry worker failed')
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void tick(), intervalMs)
  timer.unref?.()
  return () => clearInterval(timer)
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

/** These run when staff press "confirm WhatsApp": a deliberate press may send again after a failure or a skip. */
const STAFF_CLICK = { force: true } as const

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
  }, STAFF_CLICK)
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
  }, STAFF_CLICK)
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
  }, STAFF_CLICK)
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
  }, STAFF_CLICK)
}
