/**
 * Inbound webhook handlers for external service callbacks.
 *
 * Meta (WhatsApp Business API) delivery-status webhooks:
 *  GET  /api/webhooks/whatsapp  — Meta subscription verification (hub.challenge handshake)
 *  POST /api/webhooks/whatsapp  — Delivery status updates (sent / delivered / read / failed)
 *
 * Authentication: Meta verifies the endpoint itself via the hub.verify_token; we verify Meta
 * by matching that same token. No session/JWT auth is used on these routes — they are called
 * by Meta's servers, not by our frontend.
 */

import type { FastifyInstance } from 'fastify'
import { processWebhookDelivery, type MetaWebhookStatus } from '../services/notifications/whatsapp.js'

// Raw Meta webhook payload shape (we only care about statuses)
type MetaWebhookPayload = {
  object?: string
  entry?: Array<{
    id?: string
    changes?: Array<{
      field?: string
      value?: {
        statuses?: Array<{
          id?: string         // wamid
          status?: string     // sent | delivered | read | failed
          timestamp?: string  // Unix epoch seconds as string
          errors?: Array<{ code?: number; title?: string }>
        }>
      }
    }>
  }>
}

const VALID_STATUSES = new Set<MetaWebhookStatus>(['sent', 'delivered', 'read', 'failed'])

export async function webhookRoutes(app: FastifyInstance) {
  // ── Meta subscription verification ────────────────────────────────────────
  // Meta sends GET with hub.mode=subscribe, hub.verify_token, hub.challenge
  // We must echo back hub.challenge with HTTP 200 to confirm the subscription.
  app.get('/whatsapp', async (request, reply) => {
    // Read at request time so tests can inject the env var after app registration
    const verifyToken = process.env['WABA_WEBHOOK_VERIFY_TOKEN']
    const q = request.query as Record<string, string>
    if (
      q['hub.mode'] === 'subscribe' &&
      verifyToken &&
      q['hub.verify_token'] === verifyToken
    ) {
      return reply.status(200).send(q['hub.challenge'])
    }
    return reply.status(403).send({ error: { code: 'FORBIDDEN', message: 'Invalid verify token.' } })
  })

  // ── Delivery status updates ────────────────────────────────────────────────
  // Meta POSTs an array of status objects; we process each one and always
  // return 200 so Meta does not retry (errors are logged, not surfaced).
  app.post('/whatsapp', async (request, reply) => {
    const body = request.body as MetaWebhookPayload

    if (body?.object !== 'whatsapp_business_account') {
      return reply.status(200).send({ received: true })
    }

    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        if (change.field !== 'messages') continue
        for (const statusEvent of change.value?.statuses ?? []) {
          const wabaMessageId = statusEvent.id
          const rawStatus = statusEvent.status as MetaWebhookStatus | undefined
          const tsSeconds = statusEvent.timestamp ? Number(statusEvent.timestamp) : NaN

          if (!wabaMessageId || !rawStatus || !VALID_STATUSES.has(rawStatus) || isNaN(tsSeconds)) {
            continue
          }

          const timestamp = new Date(tsSeconds * 1000)
          const errorCode = statusEvent.errors?.[0]?.code != null
            ? String(statusEvent.errors[0].code)
            : undefined
          const errorMessage = statusEvent.errors?.[0]?.title

          // Fire-and-forget: errors are caught inside processWebhookDelivery
          void processWebhookDelivery(
            app.prisma,
            wabaMessageId,
            rawStatus,
            timestamp,
            errorCode,
            errorMessage,
          ).catch((err) => {
            app.log.error({ wabaMessageId, rawStatus, err }, 'whatsapp webhook processing error')
          })
        }
      }
    }

    return reply.status(200).send({ received: true })
  })
}
