/**
 * Inbound webhook handlers for external service callbacks.
 *
 * Meta (WhatsApp Business API) delivery-status webhooks:
 *  GET  /api/webhooks/whatsapp  — Meta subscription verification (hub.challenge handshake)
 *  POST /api/webhooks/whatsapp  — Delivery status updates (sent / delivered / read / failed)
 *
 * Authentication: the GET handshake is checked with hub.verify_token. Every POST must carry Meta's
 * X-Hub-Signature-256 header: an HMAC-SHA256 of the exact request body with the app secret (WABA_APP_SECRET).
 * Anything else is refused with 401, so nobody else can mark messages delivered, read or failed.
 * Without WABA_APP_SECRET the POST is refused on staging and production (fail closed) and allowed only on a
 * developer computer or in tests. No session/JWT auth is used — these routes are called by Meta's servers.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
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

type RawBodyRequest = FastifyRequest & { rawBody?: Buffer }

function isHostedEnvironment(): boolean {
  const appEnv = process.env['APP_ENV']
  return appEnv === 'staging' || appEnv === 'production' || (!appEnv && process.env['NODE_ENV'] === 'production')
}

/** 'ok', or why the POST is refused. Reads the secret at request time so tests can set it. */
export function checkMetaSignature(rawBody: Buffer | undefined, header: string | undefined): 'ok' | 'missing-secret' | 'bad-signature' {
  const secret = process.env['WABA_APP_SECRET']?.trim()
  if (!secret) return isHostedEnvironment() ? 'missing-secret' : 'ok'
  if (!rawBody || !header || !header.startsWith('sha256=')) return 'bad-signature'
  const expected = Buffer.from(createHmac('sha256', secret).update(rawBody).digest('hex'), 'utf8')
  const given = Buffer.from(header.slice('sha256='.length).trim().toLowerCase(), 'utf8')
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return 'bad-signature'
  return 'ok'
}

export async function webhookRoutes(app: FastifyInstance) {
  // Keep the exact bytes Meta sent: the signature is computed over them, not over re-serialised JSON.
  // This parser only applies inside this plugin (Fastify encapsulation); the rest of the API is unchanged.
  app.removeContentTypeParser('application/json')
  app.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 1024 * 1024 }, (request, body, done) => {
    ;(request as RawBodyRequest).rawBody = body as Buffer
    if ((body as Buffer).length === 0) return done(null, {})
    try {
      done(null, JSON.parse((body as Buffer).toString('utf8')))
    } catch {
      const err = new Error('Body is not valid JSON.') as Error & { statusCode?: number }
      err.statusCode = 400
      done(err, undefined)
    }
  })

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
    const verdict = checkMetaSignature((request as RawBodyRequest).rawBody, request.headers['x-hub-signature-256'] as string | undefined)
    if (verdict !== 'ok') {
      if (verdict === 'missing-secret') {
        request.log.warn('whatsapp webhook refused: WABA_APP_SECRET is not set, so delivery reports cannot be checked')
      }
      return reply.status(401).send({ error: { code: 'INVALID_SIGNATURE', message: 'Signature check failed.' } })
    }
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
