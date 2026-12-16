/**
 * WhatsApp notification service tests.
 *
 * Covers:
 *  - SKIPPED when WABA credentials are absent
 *  - SKIPPED when customer has no phone number
 *  - ACCEPTED when Meta API succeeds
 *  - FAILED when Meta API returns an error
 *  - Idempotency: second call for ACCEPTED returns existing, no resend
 *  - Retry: FAILED with retries remaining re-attempts on next call
 *  - Retry exhausted: FAILED with MAX_RETRIES returns without resending
 *  - processWebhookDelivery: advances ACCEPTED → DELIVERED → READ
 *  - processWebhookDelivery: idempotent (same event twice leaves status unchanged)
 *  - Webhook route: GET verification challenge
 *  - Webhook route: POST delivery status update
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PrismaClient } from '@prisma/client'
import {
  sendNotification,
  processWebhookDelivery,
  getWabaConfig,
  type WhatsappEntityType,
  retryDueNotifications,
  retryNotificationNow,
} from '../services/notifications/whatsapp.js'
import Fastify, { type FastifyInstance } from 'fastify'
import { webhookRoutes } from '../routes/webhooks.js'
import { createHmac } from 'node:crypto'

const prisma = new PrismaClient()
const runIntegration = process.env.RUN_DB_INTEGRATION === '1'

// ─── Helpers ─────────────────────────────────────────────────────────────────

const FAKE_ENTITY_ID = '00000000-0000-0000-0000-000000000001'
const FAKE_ENTITY_TYPE: WhatsappEntityType = 'CustomerOrder'
const FAKE_TEMPLATE = 'test_order_template'
const FAKE_PHONE = '+96170000001'

function params(overrides?: { entityId?: string; phone?: string }) {
  return {
    entityType: FAKE_ENTITY_TYPE,
    entityId: overrides?.entityId ?? FAKE_ENTITY_ID,
    templateName: FAKE_TEMPLATE,
    recipientPhone: overrides?.phone ?? FAKE_PHONE,
    bodyParams: ['Test Customer', 'ORD-TEST-001'],
  }
}

async function cleanupNotifications(entityId: string = FAKE_ENTITY_ID) {
  await prisma.whatsappNotification.deleteMany({
    where: { entityId },
  })
}

function mockMetaSuccess(messageId = 'wamid.test123') {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    new Response(
      JSON.stringify({ messaging_product: 'whatsapp', contacts: [{}], messages: [{ id: messageId }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ),
  )
}

function mockMetaFailure(code = '131056', message = 'Too many requests') {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    new Response(
      JSON.stringify({ error: { code: Number(code), message } }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    ),
  )
}

function mockMetaNetworkError() {
  return vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('ECONNREFUSED'))
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe.skipIf(!runIntegration)('WhatsApp notification service', () => {
  beforeAll(async () => { await prisma.$connect() })
  afterAll(async () => { await prisma.$disconnect() })
  afterEach(async () => {
    await cleanupNotifications()
    vi.restoreAllMocks()
    // Remove WABA credentials between tests
    delete process.env['WABA_PHONE_NUMBER_ID']
    delete process.env['WABA_ACCESS_TOKEN']
  })

  // ── Missing credentials ───────────────────────────────────────────────────

  it('records SKIPPED when WABA credentials are absent', async () => {
    // No WABA env vars set
    const result = await sendNotification(prisma, params())
    expect(result.status).toBe('SKIPPED')

    const record = await prisma.whatsappNotification.findUnique({
      where: { idempotencyKey: `${FAKE_ENTITY_TYPE}:${FAKE_ENTITY_ID}:${FAKE_TEMPLATE}` },
    })
    expect(record).not.toBeNull()
    expect(record!.status).toBe('SKIPPED')
    expect(record!.wabaMessageId).toBeNull()
  })

  it('records SKIPPED when customer has no phone number', async () => {
    process.env['WABA_PHONE_NUMBER_ID'] = 'fake_phone_id'
    process.env['WABA_ACCESS_TOKEN'] = 'fake_token'

    const result = await sendNotification(prisma, params({ phone: '' }))
    expect(result.status).toBe('SKIPPED')

    const record = await prisma.whatsappNotification.findUnique({
      where: { idempotencyKey: `${FAKE_ENTITY_TYPE}:${FAKE_ENTITY_ID}:${FAKE_TEMPLATE}` },
    })
    expect(record!.status).toBe('SKIPPED')
  })

  // ── Successful send ───────────────────────────────────────────────────────

  it('records ACCEPTED with wabaMessageId when Meta API succeeds', async () => {
    process.env['WABA_PHONE_NUMBER_ID'] = 'fake_phone_id'
    process.env['WABA_ACCESS_TOKEN'] = 'fake_token'
    mockMetaSuccess('wamid.ACCEPTED123')

    const result = await sendNotification(prisma, params())
    expect(result.status).toBe('ACCEPTED')
    expect(result.wabaMessageId).toBe('wamid.ACCEPTED123')

    const record = await prisma.whatsappNotification.findUnique({
      where: { wabaMessageId: 'wamid.ACCEPTED123' },
    })
    expect(record).not.toBeNull()
    expect(record!.status).toBe('ACCEPTED')
    expect(record!.acceptedAt).not.toBeNull()
    expect(record!.attemptedAt).not.toBeNull()
    expect(record!.errorCode).toBeNull()
  })

  // ── API failure ───────────────────────────────────────────────────────────

  it('records FAILED with error details when Meta API returns error', async () => {
    process.env['WABA_PHONE_NUMBER_ID'] = 'fake_phone_id'
    process.env['WABA_ACCESS_TOKEN'] = 'fake_token'
    mockMetaFailure('131026', 'Message undeliverable')

    const result = await sendNotification(prisma, params())
    expect(result.status).toBe('FAILED')

    const record = await prisma.whatsappNotification.findUnique({
      where: { idempotencyKey: `${FAKE_ENTITY_TYPE}:${FAKE_ENTITY_ID}:${FAKE_TEMPLATE}` },
    })
    expect(record!.status).toBe('FAILED')
    expect(record!.errorCode).toBe('131026')
    expect(record!.errorMessage).toBe('Message undeliverable')
    expect(record!.failedAt).not.toBeNull()
    // whatsappNotifiedAt on the entity is NOT set by this service (manual only)
  })

  it('records FAILED with NETWORK_ERROR on network failure', async () => {
    process.env['WABA_PHONE_NUMBER_ID'] = 'fake_phone_id'
    process.env['WABA_ACCESS_TOKEN'] = 'fake_token'
    mockMetaNetworkError()

    const result = await sendNotification(prisma, params())
    expect(result.status).toBe('FAILED')

    const record = await prisma.whatsappNotification.findUnique({
      where: { idempotencyKey: `${FAKE_ENTITY_TYPE}:${FAKE_ENTITY_ID}:${FAKE_TEMPLATE}` },
    })
    expect(record!.errorCode).toBe('NETWORK_ERROR')
  })

  // ── Idempotency ───────────────────────────────────────────────────────────

  it('does not resend when notification is already ACCEPTED (idempotency)', async () => {
    process.env['WABA_PHONE_NUMBER_ID'] = 'fake_phone_id'
    process.env['WABA_ACCESS_TOKEN'] = 'fake_token'
    const fetchSpy = mockMetaSuccess('wamid.IDEM1')

    // First call
    const first = await sendNotification(prisma, params())
    expect(first.status).toBe('ACCEPTED')
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // Second call — should return existing, not call fetch again
    const second = await sendNotification(prisma, params())
    expect(second.status).toBe('ACCEPTED')
    expect(second.notificationId).toBe(first.notificationId)
    expect(fetchSpy).toHaveBeenCalledTimes(1) // no second API call
  })

  // ── Retry logic ───────────────────────────────────────────────────────────

  it('retries a transient FAILED notification when nextRetryAt has passed', async () => {
    process.env['WABA_PHONE_NUMBER_ID'] = 'fake_phone_id'
    process.env['WABA_ACCESS_TOKEN'] = 'fake_token'

    // First call fails (transient: 131056 = rate limit → retryable)
    mockMetaFailure('131056', 'Too many requests')
    const first = await sendNotification(prisma, params())
    expect(first.status).toBe('FAILED')

    // Force nextRetryAt to past so retry is allowed
    await prisma.whatsappNotification.update({
      where: { id: first.notificationId },
      data: { nextRetryAt: new Date(Date.now() - 1000) },
    })

    // Second call: should retry and succeed
    mockMetaSuccess('wamid.RETRY1')
    const retry = await sendNotification(prisma, params())
    expect(retry.status).toBe('ACCEPTED')
    expect(retry.wabaMessageId).toBe('wamid.RETRY1')
  })

  it('does not retry when MAX_RETRIES is exhausted', async () => {
    process.env['WABA_PHONE_NUMBER_ID'] = 'fake_phone_id'
    process.env['WABA_ACCESS_TOKEN'] = 'fake_token'

    // Create a FAILED notification that has already hit max retries
    await prisma.whatsappNotification.create({
      data: {
        entityType: FAKE_ENTITY_TYPE,
        entityId: FAKE_ENTITY_ID,
        templateName: FAKE_TEMPLATE,
        recipientPhone: FAKE_PHONE,
        status: 'FAILED',
        idempotencyKey: `${FAKE_ENTITY_TYPE}:${FAKE_ENTITY_ID}:${FAKE_TEMPLATE}`,
        retryCount: 3, // MAX_RETRIES = 3
        failedAt: new Date(),
        errorCode: '131056',
      },
    })

    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const result = await sendNotification(prisma, params())
    expect(result.status).toBe('FAILED')
    expect(fetchSpy).not.toHaveBeenCalled() // no API call made
  })

  // ── Webhook delivery status updates ───────────────────────────────────────

  // ── Hardening (Dec 2026): phone format, stuck sends, double clicks, automatic retries ──

  it('sends local Lebanese numbers in international form', async () => {
    process.env['WABA_PHONE_NUMBER_ID'] = '123'
    process.env['WABA_ACCESS_TOKEN'] = 'tok'
    const fetchSpy = mockMetaSuccess('wamid.LOCAL1')
    await sendNotification(prisma, params({ phone: '03 123 456' }))
    const body = JSON.parse(String((fetchSpy.mock.calls[0]![1] as RequestInit).body))
    expect(body.to).toBe('9613123456')
  })

  it('records FAILED INVALID_PHONE (no retry) for a number WhatsApp cannot use', async () => {
    process.env['WABA_PHONE_NUMBER_ID'] = '123'
    process.env['WABA_ACCESS_TOKEN'] = 'tok'
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const result = await sendNotification(prisma, params({ phone: '12' }))
    expect(result.status).toBe('FAILED')
    expect(fetchSpy).not.toHaveBeenCalled()
    const row = await prisma.whatsappNotification.findUniqueOrThrow({ where: { id: result.notificationId } })
    expect(row.errorCode).toBe('INVALID_PHONE')
    expect(row.nextRetryAt).toBeNull()
  })

  it('two sends at the same moment reach Meta only once', async () => {
    process.env['WABA_PHONE_NUMBER_ID'] = '123'
    process.env['WABA_ACCESS_TOKEN'] = 'tok'
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ messages: [{ id: `wamid.ONCE${Math.random()}` }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    const [a, b] = await Promise.all([sendNotification(prisma, params()), sendNotification(prisma, params())])
    expect(a.notificationId).toBe(b.notificationId)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('a send stuck in ATTEMPTED for over 5 minutes is tried again', async () => {
    process.env['WABA_PHONE_NUMBER_ID'] = '123'
    process.env['WABA_ACCESS_TOKEN'] = 'tok'
    const row = await prisma.whatsappNotification.create({
      data: {
        entityType: FAKE_ENTITY_TYPE, entityId: FAKE_ENTITY_ID, templateName: FAKE_TEMPLATE, recipientPhone: FAKE_PHONE,
        status: 'ATTEMPTED', idempotencyKey: `${FAKE_ENTITY_TYPE}:${FAKE_ENTITY_ID}:${FAKE_TEMPLATE}`, attemptedAt: new Date(Date.now() - 10 * 60_000),
      },
    })
    mockMetaSuccess('wamid.STUCK1')
    const result = await sendNotification(prisma, params())
    expect(result.notificationId).toBe(row.id)
    expect(result.status).toBe('ACCEPTED')
  })

  it('a recent ATTEMPTED send is left alone (no duplicate)', async () => {
    process.env['WABA_PHONE_NUMBER_ID'] = '123'
    process.env['WABA_ACCESS_TOKEN'] = 'tok'
    await prisma.whatsappNotification.create({
      data: {
        entityType: FAKE_ENTITY_TYPE, entityId: FAKE_ENTITY_ID, templateName: FAKE_TEMPLATE, recipientPhone: FAKE_PHONE,
        status: 'ATTEMPTED', idempotencyKey: `${FAKE_ENTITY_TYPE}:${FAKE_ENTITY_ID}:${FAKE_TEMPLATE}`, attemptedAt: new Date(),
      },
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const result = await sendNotification(prisma, params())
    expect(result.status).toBe('ATTEMPTED')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('the retry worker sends due FAILED messages with the record\'s current details; staff "Try again" works after retries ran out', async () => {
    process.env['WABA_PHONE_NUMBER_ID'] = '123'
    process.env['WABA_ACCESS_TOKEN'] = 'tok'
    const customer = await prisma.customer.findFirstOrThrow({ where: { deletedAt: null } })
    const order = await prisma.customerOrder.findFirst({ where: { customerId: customer.id } })
    if (!order) return // the test database has no order to point at
    await prisma.customer.update({ where: { id: customer.id }, data: { whatsApp: '71 123 456' } }).catch(() => undefined)
    const key = `CustomerOrder:${order.id}:order_created_confirmation`
    await prisma.whatsappNotification.deleteMany({ where: { idempotencyKey: key } })
    const row = await prisma.whatsappNotification.create({
      data: {
        entityType: 'CustomerOrder', entityId: order.id, templateName: 'order_created_confirmation', recipientPhone: 'old',
        status: 'FAILED', idempotencyKey: key, failedAt: new Date(), retryCount: 1, nextRetryAt: new Date(Date.now() - 1000), errorCode: '500',
      },
    })
    try {
      const fetchSpy = mockMetaSuccess('wamid.WORKER1')
      const { tried } = await retryDueNotifications(prisma)
      expect(tried).toBeGreaterThanOrEqual(1)
      const body = JSON.parse(String((fetchSpy.mock.calls[0]![1] as RequestInit).body))
      expect(body.template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual([customer.name, order.orderNumber])
      expect((await prisma.whatsappNotification.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('ACCEPTED')

      // Retries used up: only a staff press sends again.
      await prisma.whatsappNotification.update({ where: { id: row.id }, data: { status: 'FAILED', retryCount: 3, nextRetryAt: null, wabaMessageId: null } })
      expect((await retryDueNotifications(prisma)).tried).toBe(0)
      mockMetaSuccess('wamid.MANUAL1')
      const manual = await retryNotificationNow(prisma, row.id)
      expect(manual?.status).toBe('ACCEPTED')
    } finally {
      await prisma.whatsappNotification.deleteMany({ where: { idempotencyKey: key } })
      await prisma.customer.update({ where: { id: customer.id }, data: { whatsApp: customer.whatsApp } }).catch(() => undefined)
    }
  })

  it('advances ACCEPTED → DELIVERED on webhook', async () => {
    // Create an ACCEPTED notification
    const notification = await prisma.whatsappNotification.create({
      data: {
        entityType: FAKE_ENTITY_TYPE,
        entityId: FAKE_ENTITY_ID,
        templateName: FAKE_TEMPLATE,
        recipientPhone: FAKE_PHONE,
        status: 'ACCEPTED',
        wabaMessageId: 'wamid.WH1',
        idempotencyKey: `${FAKE_ENTITY_TYPE}:${FAKE_ENTITY_ID}:${FAKE_TEMPLATE}`,
        acceptedAt: new Date(),
      },
    })

    const deliveredAt = new Date()
    await processWebhookDelivery(prisma, 'wamid.WH1', 'delivered', deliveredAt)

    const updated = await prisma.whatsappNotification.findUnique({ where: { id: notification.id } })
    expect(updated!.status).toBe('DELIVERED')
    expect(updated!.deliveredAt?.getTime()).toBeCloseTo(deliveredAt.getTime(), -2)
  })

  it('advances DELIVERED → READ on webhook', async () => {
    await prisma.whatsappNotification.create({
      data: {
        entityType: FAKE_ENTITY_TYPE,
        entityId: FAKE_ENTITY_ID,
        templateName: FAKE_TEMPLATE,
        recipientPhone: FAKE_PHONE,
        status: 'DELIVERED',
        wabaMessageId: 'wamid.WH2',
        idempotencyKey: `${FAKE_ENTITY_TYPE}:${FAKE_ENTITY_ID}:${FAKE_TEMPLATE}`,
      },
    })

    await processWebhookDelivery(prisma, 'wamid.WH2', 'read', new Date())

    const updated = await prisma.whatsappNotification.findUnique({ where: { wabaMessageId: 'wamid.WH2' } })
    expect(updated!.status).toBe('READ')
    expect(updated!.readAt).not.toBeNull()
  })

  it('does not downgrade status (READ stays READ if older "delivered" arrives late)', async () => {
    await prisma.whatsappNotification.create({
      data: {
        entityType: FAKE_ENTITY_TYPE,
        entityId: FAKE_ENTITY_ID,
        templateName: FAKE_TEMPLATE,
        recipientPhone: FAKE_PHONE,
        status: 'READ',
        wabaMessageId: 'wamid.WH3',
        idempotencyKey: `${FAKE_ENTITY_TYPE}:${FAKE_ENTITY_ID}:${FAKE_TEMPLATE}`,
        readAt: new Date(),
      },
    })

    // Late-arriving "delivered" event should not downgrade READ
    await processWebhookDelivery(prisma, 'wamid.WH3', 'delivered', new Date())

    const unchanged = await prisma.whatsappNotification.findUnique({ where: { wabaMessageId: 'wamid.WH3' } })
    expect(unchanged!.status).toBe('READ')
  })

  it('webhook for unknown wabaMessageId does nothing (no crash)', async () => {
    await expect(
      processWebhookDelivery(prisma, 'wamid.DOESNOTEXIST', 'delivered', new Date()),
    ).resolves.toBeUndefined()
  })
})

// ─── Webhook route tests (no DB needed) ──────────────────────────────────────

describe('WhatsApp webhook route', () => {
  let app: FastifyInstance

  beforeEach(async () => {
    // Build a minimal server without real DB for route-level tests
    app = Fastify()
    app.decorate('prisma', prisma)
    await app.register(async (api) => {
      await api.register(webhookRoutes, { prefix: '/webhooks' })
    }, { prefix: '/api' })
    await app.ready()
  })

  afterEach(async () => {
    await app.close()
    delete process.env['WABA_WEBHOOK_VERIFY_TOKEN']
  })

  it('GET /api/webhooks/whatsapp returns hub.challenge when verify_token matches', async () => {
    process.env['WABA_WEBHOOK_VERIFY_TOKEN'] = 'my-secret-token'

    const res = await app.inject({
      method: 'GET',
      url: '/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=my-secret-token&hub.challenge=abc123challenge',
    })

    expect(res.statusCode).toBe(200)
    expect(res.body).toBe('abc123challenge')
  })

  it('GET /api/webhooks/whatsapp returns 403 when verify_token is wrong', async () => {
    process.env['WABA_WEBHOOK_VERIFY_TOKEN'] = 'my-secret-token'

    const res = await app.inject({
      method: 'GET',
      url: '/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong-token&hub.challenge=abc123',
    })

    expect(res.statusCode).toBe(403)
  })

  it('GET /api/webhooks/whatsapp returns 403 when no verify_token is configured', async () => {
    // No WABA_WEBHOOK_VERIFY_TOKEN set
    const res = await app.inject({
      method: 'GET',
      url: '/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=anything&hub.challenge=abc',
    })
    expect(res.statusCode).toBe(403)
  })

  it('POST /api/webhooks/whatsapp returns 200 for valid payload (fire-and-forget)', async () => {
    const payload = {
      object: 'whatsapp_business_account',
      entry: [{
        id: 'waba_id',
        changes: [{
          field: 'messages',
          value: {
            statuses: [{
              id: 'wamid.test_webhook_post',
              status: 'delivered',
              timestamp: String(Math.floor(Date.now() / 1000)),
            }],
          },
        }],
      }],
    }

    const res = await app.inject({
      method: 'POST',
      url: '/api/webhooks/whatsapp',
      payload,
    })

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ received: true })
  })

  it('POST /api/webhooks/whatsapp returns 200 even for unrecognised payload (Meta retries on non-200)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/webhooks/whatsapp',
      payload: { object: 'page', entry: [] },
    })
    expect(res.statusCode).toBe(200)
  })
  // ── Signature check (X-Hub-Signature-256) ──
  const signedPost = (payload: unknown, secret: string | null) => {
    const raw = JSON.stringify(payload)
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (secret) headers['x-hub-signature-256'] = `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`
    return app.inject({ method: 'POST', url: '/api/webhooks/whatsapp', payload: raw, headers })
  }

  it('POST with the right signature is accepted', async () => {
    process.env['WABA_APP_SECRET'] = 'app-secret'
    try {
      const res = await signedPost({ object: 'page', entry: [] }, 'app-secret')
      expect(res.statusCode).toBe(200)
    } finally { delete process.env['WABA_APP_SECRET'] }
  })

  it('POST with a wrong or missing signature is refused (401)', async () => {
    process.env['WABA_APP_SECRET'] = 'app-secret'
    try {
      expect((await signedPost({ object: 'page', entry: [] }, 'other-secret')).statusCode).toBe(401)
      expect((await signedPost({ object: 'page', entry: [] }, null)).statusCode).toBe(401)
    } finally { delete process.env['WABA_APP_SECRET'] }
  })

  it('on staging/production without WABA_APP_SECRET every POST is refused (fail closed)', async () => {
    const before = process.env['APP_ENV']
    process.env['APP_ENV'] = 'production'
    try {
      expect((await signedPost({ object: 'page', entry: [] }, null)).statusCode).toBe(401)
    } finally {
      if (before === undefined) delete process.env['APP_ENV']
      else process.env['APP_ENV'] = before
    }
  })
})
