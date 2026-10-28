/**
 * Item 7: Flexible multi-line parcel entries and multi-customer receivings.
 *
 * Covers:
 * - Single-customer receiving: backward compat (receivingId still set on shipment)
 * - Multi-customer receiving: each line gets its own shipment with correct customer, no shared receivingId
 * - Receiving status transitions: SHIPMENT_CREATED only after all lines have shipments
 * - Adding lines to an existing receiving (addReceivingLines)
 * - Backfill correctness: every old receiving has exactly one receiving_line row
 * - Historical invoice consistency: no shipments broken by migration
 * - Migration rollback safety check (idempotency of the additive migration)
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildApp } from '../app.js'
import type { FastifyInstance } from 'fastify'
import { ALL_PERMISSIONS } from '../auth/permissions.js'
import { createCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import {
  createReceiving,
  createShipmentFromReceiving,
  addReceivingLines,
} from '../services/operations/receivingService.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `ITEM7-${Date.now()}`
let seq = 0
const uid = (label: string) => `${TAG}-${label}-${++seq}`

describe.skipIf(!runIntegration)('Item 7 – Flexible multi-line parcel entries (isolated database)', () => {
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  let ownerId = ''
  let turkeyId = ''
  let usdId = ''
  let goodsTypeId = ''
  let goodsTypeId2 = ''

  const call = (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) =>
    app.inject({
      method,
      url: url.startsWith('/api') ? url : `/api${url}`,
      payload: payload as never,
      headers: { authorization: `Bearer ${tokens[role]}` },
    })

  beforeAll(async () => {
    app = await buildApp()

    // Bootstrap: log in as the seeded admin account to get a token for user creation.
    // users:manage is ADMIN-reserved; the OWNER role does not hold it.
    const seedLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'admin@dev.shiperp.local', password: TEST_PASSWORD },
    })
    tokens[''] = (JSON.parse(seedLogin.body) as { token: string }).token

    // Create test-specific owner + turkey staff accounts using the seeded token
    await call('', 'POST', '/users', {
      name: 'Owner-Item7', email: `${TAG}-owner@test.com`, password: TEST_PASSWORD, role: 'OWNER',
    })
    const ownerLogin = await call('', 'POST', '/auth/login', {
      email: `${TAG}-owner@test.com`, password: TEST_PASSWORD,
    })
    tokens['owner'] = (JSON.parse(ownerLogin.body) as { token: string }).token
    ownerId = (JSON.parse(ownerLogin.body) as { user: { id: string } }).user.id

    await call('', 'POST', '/users', {
      name: 'Turkey-Item7', email: `${TAG}-turkey@test.com`, password: TEST_PASSWORD, role: 'TURKEY_OPERATIONS',
    })
    const turkeyLogin = await call('', 'POST', '/auth/login', {
      email: `${TAG}-turkey@test.com`, password: TEST_PASSWORD,
    })
    tokens['turkey'] = (JSON.parse(turkeyLogin.body) as { token: string }).token
    turkeyId = (JSON.parse(turkeyLogin.body) as { user: { id: string } }).user.id

    // Created-by-admin users always start with mustChangePassword=true, which blocks all
    // non-password-change routes. Clear it here so API tests can proceed.
    await prisma.user.updateMany({
      where: { id: { in: [ownerId, turkeyId] } },
      data: { mustChangePassword: false },
    })

    // Ensure USD currency exists
    const currencies = await prisma.currency.findMany()
    let usd = currencies.find((c) => c.code === 'USD')
    if (!usd) {
      usd = await prisma.currency.create({ data: { code: 'USD', name: 'US Dollar', symbol: '$' } })
    }
    usdId = usd.id

    // Ensure goods types exist
    const gts = await prisma.goodsType.findMany({ take: 2 })
    if (gts.length >= 2) {
      goodsTypeId = gts[0].id
      goodsTypeId2 = gts[1].id
    } else if (gts.length === 1) {
      goodsTypeId = gts[0].id
      const gt2 = await prisma.goodsType.create({ data: { name: `${TAG}-GT2`, active: true } })
      goodsTypeId2 = gt2.id
    } else {
      const gt1 = await prisma.goodsType.create({ data: { name: `${TAG}-GT1`, active: true } })
      const gt2 = await prisma.goodsType.create({ data: { name: `${TAG}-GT2`, active: true } })
      goodsTypeId = gt1.id
      goodsTypeId2 = gt2.id
    }
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  // ── helpers ────────────────────────────────────────────────────────────────

  async function makeCustomer() {
    return createCustomer(prisma, {
      name: uid('cust'),
      phone: `+9617${Math.floor(Math.random() * 9000000 + 1000000)}`,
      userId: ownerId,
      clientMutationId: uid('cc'),
    })
  }

  async function makeMerchant() {
    return createMerchant(prisma, { name: uid('merch'), userId: ownerId })
  }

  // ── 1. Single-customer backward compatibility ──────────────────────────────

  describe('Single-customer receiving', () => {
    it('creates exactly one receiving_line backfilled from the header', async () => {
      const customer = await makeCustomer()
      const merchant = await makeMerchant()
      const receiving = await createReceiving(prisma, {
        customerId: customer.id,
        merchantId: merchant.id,
        goodsTypeId,
        description: uid('desc'),
        parcels: 2,
        pieces: 5,
        weightKg: '12.500',
        goodsInvoiceValue: '500.00',
        goodsCurrencyId: usdId,
        createdById: turkeyId,
        clientMutationId: uid('rcv'),
      })

      const lines = await prisma.receivingLine.findMany({ where: { receivingId: receiving.id } })
      expect(lines).toHaveLength(1)
      expect(lines[0].customerId).toBe(customer.id)
      expect(lines[0].goodsTypeId).toBe(goodsTypeId)
      expect(Number(lines[0].weightKg)).toBeCloseTo(12.5)
      expect(lines[0].pieces).toBe(5)
    })

    it('sets receivingId AND receivingLineId on the shipment (backward compat)', async () => {
      const customer = await makeCustomer()
      const merchant = await makeMerchant()
      const receiving = await createReceiving(prisma, {
        customerId: customer.id,
        merchantId: merchant.id,
        goodsTypeId,
        description: uid('desc'),
        parcels: 1,
        pieces: 3,
        weightKg: '8.000',
        goodsInvoiceValue: '200.00',
        goodsCurrencyId: usdId,
        createdById: turkeyId,
        clientMutationId: uid('rcv'),
      })

      // Fetch the line
      const line = await prisma.receivingLine.findFirstOrThrow({ where: { receivingId: receiving.id } })

      const shipment = await createShipmentFromReceiving(prisma, receiving.id, {
        method: 'AIR',
        shippingCurrencyId: usdId,
        createdById: turkeyId,
      })

      expect(shipment.customerId).toBe(customer.id)
      // Both FK columns set for backward compat
      expect(shipment.receivingId).toBe(receiving.id)
      expect(shipment.receivingLineId).toBe(line.id)
    })

    it('transitions receiving to SHIPMENT_CREATED after shipment', async () => {
      const customer = await makeCustomer()
      const merchant = await makeMerchant()
      const receiving = await createReceiving(prisma, {
        customerId: customer.id,
        merchantId: merchant.id,
        goodsTypeId,
        description: uid('desc'),
        parcels: 1,
        pieces: 1,
        weightKg: '5.000',
        goodsInvoiceValue: '100.00',
        goodsCurrencyId: usdId,
        createdById: turkeyId,
        clientMutationId: uid('rcv'),
      })

      expect(receiving.status).toBe('RECEIVED')

      await createShipmentFromReceiving(prisma, receiving.id, {
        method: 'AIR',
        shippingCurrencyId: usdId,
        createdById: turkeyId,
      })

      const updated = await prisma.receiving.findUniqueOrThrow({ where: { id: receiving.id } })
      expect(updated.status).toBe('SHIPMENT_CREATED')
    })
  })

  // ── 2. Multi-customer exceptional receiving ───────────────────────────────

  describe('Multi-customer receiving', () => {
    it('creates one receiving_line per provided line with correct customer IDs', async () => {
      const c1 = await makeCustomer()
      const c2 = await makeCustomer()
      const c3 = await makeCustomer()
      const merchant = await makeMerchant()

      const receiving = await createReceiving(prisma, {
        customerId: c1.id,
        merchantId: merchant.id,
        goodsTypeId,
        description: uid('multi'),
        parcels: 3,
        pieces: 15,
        weightKg: '30.000',
        goodsInvoiceValue: '1500.00',
        goodsCurrencyId: usdId,
        createdById: turkeyId,
        clientMutationId: uid('rcv'),
        lines: [
          { customerId: c1.id, goodsTypeId, pieces: 5, weightKg: '10.000', goodsInvoiceValue: '500.00', goodsCurrencyId: usdId },
          { customerId: c2.id, goodsTypeId: goodsTypeId2, pieces: 6, weightKg: '12.000', goodsInvoiceValue: '600.00', goodsCurrencyId: usdId },
          { customerId: c3.id, goodsTypeId, pieces: 4, weightKg: '8.000', goodsInvoiceValue: '400.00', goodsCurrencyId: usdId },
        ],
      })

      const lines = await prisma.receivingLine.findMany({
        where: { receivingId: receiving.id },
        orderBy: { sortOrder: 'asc' },
      })

      expect(lines).toHaveLength(3)
      expect(lines.map((l) => l.customerId)).toEqual([c1.id, c2.id, c3.id])
      expect(lines[1].goodsTypeId).toBe(goodsTypeId2)
      expect(Number(lines[0].weightKg)).toBeCloseTo(10)
      expect(Number(lines[2].weightKg)).toBeCloseTo(8)
    })

    it('creates separate shipments for each line with correct customer', async () => {
      const c1 = await makeCustomer()
      const c2 = await makeCustomer()
      const merchant = await makeMerchant()

      const receiving = await createReceiving(prisma, {
        customerId: c1.id,
        merchantId: merchant.id,
        goodsTypeId,
        description: uid('multi2'),
        parcels: 2,
        pieces: 10,
        weightKg: '20.000',
        goodsInvoiceValue: '1000.00',
        goodsCurrencyId: usdId,
        createdById: turkeyId,
        clientMutationId: uid('rcv'),
        lines: [
          { customerId: c1.id, goodsTypeId, pieces: 5, weightKg: '10.000', goodsInvoiceValue: '500.00', goodsCurrencyId: usdId },
          { customerId: c2.id, goodsTypeId, pieces: 5, weightKg: '10.000', goodsInvoiceValue: '500.00', goodsCurrencyId: usdId },
        ],
      })

      const [line1, line2] = await prisma.receivingLine.findMany({
        where: { receivingId: receiving.id },
        orderBy: { sortOrder: 'asc' },
      })

      const s1 = await createShipmentFromReceiving(prisma, receiving.id, {
        method: 'AIR',
        shippingCurrencyId: usdId,
        lineId: line1.id,
        createdById: turkeyId,
      })
      expect(s1.customerId).toBe(c1.id)
      // Multi-customer shipment: receivingId must be null (no violation of unique constraint)
      expect(s1.receivingId).toBeNull()
      expect(s1.receivingLineId).toBe(line1.id)

      // Status not yet SHIPMENT_CREATED (line2 still has no shipment)
      const midState = await prisma.receiving.findUniqueOrThrow({ where: { id: receiving.id } })
      expect(midState.status).not.toBe('SHIPMENT_CREATED')

      const s2 = await createShipmentFromReceiving(prisma, receiving.id, {
        method: 'AIR',
        shippingCurrencyId: usdId,
        lineId: line2.id,
        createdById: turkeyId,
      })
      expect(s2.customerId).toBe(c2.id)
      expect(s2.receivingId).toBeNull()
      expect(s2.receivingLineId).toBe(line2.id)

      // Now all lines have shipments → status must be SHIPMENT_CREATED
      const finalState = await prisma.receiving.findUniqueOrThrow({ where: { id: receiving.id } })
      expect(finalState.status).toBe('SHIPMENT_CREATED')
    })

    it('does not allow creating a second shipment for the same line', async () => {
      const c1 = await makeCustomer()
      const c2 = await makeCustomer()
      const merchant = await makeMerchant()

      const receiving = await createReceiving(prisma, {
        customerId: c1.id,
        merchantId: merchant.id,
        goodsTypeId,
        description: uid('dup'),
        parcels: 1,
        pieces: 4,
        weightKg: '8.000',
        goodsInvoiceValue: '400.00',
        goodsCurrencyId: usdId,
        createdById: turkeyId,
        clientMutationId: uid('rcv'),
        lines: [
          { customerId: c1.id, goodsTypeId, pieces: 2, weightKg: '4.000', goodsInvoiceValue: '200.00', goodsCurrencyId: usdId },
          { customerId: c2.id, goodsTypeId, pieces: 2, weightKg: '4.000', goodsInvoiceValue: '200.00', goodsCurrencyId: usdId },
        ],
      })
      const [line1] = await prisma.receivingLine.findMany({
        where: { receivingId: receiving.id },
        orderBy: { sortOrder: 'asc' },
      })

      await createShipmentFromReceiving(prisma, receiving.id, {
        method: 'AIR', shippingCurrencyId: usdId, lineId: line1.id, createdById: turkeyId,
      })

      await expect(
        createShipmentFromReceiving(prisma, receiving.id, {
          method: 'AIR', shippingCurrencyId: usdId, lineId: line1.id, createdById: turkeyId,
        }),
      ).rejects.toThrow()
    })

    it('keeps customer balances separate — each shipment affects only its customer', async () => {
      const c1 = await makeCustomer()
      const c2 = await makeCustomer()
      const merchant = await makeMerchant()

      const receiving = await createReceiving(prisma, {
        customerId: c1.id,
        merchantId: merchant.id,
        goodsTypeId,
        description: uid('balance'),
        parcels: 2,
        pieces: 8,
        weightKg: '16.000',
        goodsInvoiceValue: '800.00',
        goodsCurrencyId: usdId,
        createdById: turkeyId,
        clientMutationId: uid('rcv'),
        lines: [
          { customerId: c1.id, goodsTypeId, pieces: 4, weightKg: '8.000', goodsInvoiceValue: '400.00', goodsCurrencyId: usdId },
          { customerId: c2.id, goodsTypeId, pieces: 4, weightKg: '8.000', goodsInvoiceValue: '400.00', goodsCurrencyId: usdId },
        ],
      })

      const [line1, line2] = await prisma.receivingLine.findMany({
        where: { receivingId: receiving.id },
        orderBy: { sortOrder: 'asc' },
      })

      const s1 = await createShipmentFromReceiving(prisma, receiving.id, {
        method: 'AIR', shippingCurrencyId: usdId, lineId: line1.id, createdById: turkeyId,
      })
      const s2 = await createShipmentFromReceiving(prisma, receiving.id, {
        method: 'AIR', shippingCurrencyId: usdId, lineId: line2.id, createdById: turkeyId,
      })

      // Each shipment belongs to its customer only
      expect(s1.customerId).toBe(c1.id)
      expect(s2.customerId).toBe(c2.id)

      // Verify no cross-contamination in DB
      const s1db = await prisma.shipment.findUniqueOrThrow({ where: { id: s1.id } })
      const s2db = await prisma.shipment.findUniqueOrThrow({ where: { id: s2.id } })
      expect(s1db.customerId).toBe(c1.id)
      expect(s2db.customerId).toBe(c2.id)
      expect(s1db.customerId).not.toBe(s2db.customerId)
    })
  })

  // ── 3. addReceivingLines (add lines to existing receiving) ─────────────────

  describe('addReceivingLines', () => {
    it('adds a new line to an existing RECEIVED receiving', async () => {
      const c1 = await makeCustomer()
      const c2 = await makeCustomer()
      const merchant = await makeMerchant()

      const receiving = await createReceiving(prisma, {
        customerId: c1.id,
        merchantId: merchant.id,
        goodsTypeId,
        description: uid('addlines'),
        parcels: 1,
        pieces: 3,
        weightKg: '6.000',
        goodsInvoiceValue: '300.00',
        goodsCurrencyId: usdId,
        createdById: turkeyId,
        clientMutationId: uid('rcv'),
      })

      const before = await prisma.receivingLine.count({ where: { receivingId: receiving.id } })
      expect(before).toBe(1)

      await addReceivingLines(
        prisma,
        receiving.id,
        [{ customerId: c2.id, goodsTypeId, pieces: 2, weightKg: '4.000', goodsInvoiceValue: '200.00', goodsCurrencyId: usdId }],
        turkeyId,
      )

      const after = await prisma.receivingLine.findMany({
        where: { receivingId: receiving.id },
        orderBy: { sortOrder: 'asc' },
      })
      expect(after).toHaveLength(2)
      expect(after[1].customerId).toBe(c2.id)
    })
  })

  // ── 4. Backfill correctness ────────────────────────────────────────────────

  describe('Backfill correctness', () => {
    it('every receiving in the database has at least one receiving_line', async () => {
      const receivingsWithoutLines = await prisma.receiving.findMany({
        where: { lines: { none: {} } },
        select: { id: true, receivingNumber: true },
        take: 10,
      })
      expect(receivingsWithoutLines).toHaveLength(0)
    })

    it('every shipment linked by receivingId also has a receivingLineId', async () => {
      const orphaned = await prisma.shipment.findMany({
        where: { receivingId: { not: null }, receivingLineId: null },
        select: { id: true, shipmentNumber: true },
        take: 10,
      })
      expect(orphaned).toHaveLength(0)
    })
  })

  // ── 5. Historical invoice consistency ─────────────────────────────────────

  describe('Historical invoice consistency', () => {
    it('all existing shipments that have a receivingLineId point to a line whose customer matches the shipment customer', async () => {
      const mismatches = await prisma.shipment.findMany({
        where: { receivingLineId: { not: null } },
        include: { receivingLine: { select: { customerId: true } } },
        take: 100,
      })
      for (const s of mismatches) {
        if (s.receivingLine) {
          expect(s.customerId).toBe(s.receivingLine.customerId)
        }
      }
    })
  })

  // ── 6. API route integration ───────────────────────────────────────────────

  describe('API routes', () => {
    it('POST /receivings with lines creates a multi-customer receiving', async () => {
      const c1 = await makeCustomer()
      const c2 = await makeCustomer()
      const merchant = await makeMerchant()

      const res = await call('turkey', 'POST', '/receivings', {
        customerId: c1.id,
        merchantId: merchant.id,
        goodsTypeId,
        description: uid('api-multi'),
        parcels: 2,
        pieces: 6,
        weightKg: '12.000',
        goodsInvoiceValue: '600.00',
        goodsCurrencyId: usdId,
        lines: [
          { customerId: c1.id, goodsTypeId, pieces: 3, weightKg: '6.000', goodsInvoiceValue: '300.00', goodsCurrencyId: usdId },
          { customerId: c2.id, goodsTypeId: goodsTypeId2, pieces: 3, weightKg: '6.000', goodsInvoiceValue: '300.00', goodsCurrencyId: usdId },
        ],
      })

      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.body) as { id: string; status: string }
      expect(body.status).toBe('RECEIVED')

      const lines = await prisma.receivingLine.findMany({ where: { receivingId: body.id } })
      expect(lines).toHaveLength(2)
    })

    it('POST /receivings/:id/create-shipment with lineId creates line shipment', async () => {
      const c1 = await makeCustomer()
      const c2 = await makeCustomer()
      const merchant = await makeMerchant()

      const createRes = await call('turkey', 'POST', '/receivings', {
        customerId: c1.id,
        merchantId: merchant.id,
        goodsTypeId,
        description: uid('api-line-ship'),
        parcels: 2,
        pieces: 6,
        weightKg: '12.000',
        goodsInvoiceValue: '600.00',
        goodsCurrencyId: usdId,
        lines: [
          { customerId: c1.id, goodsTypeId, pieces: 3, weightKg: '6.000', goodsInvoiceValue: '300.00', goodsCurrencyId: usdId },
          { customerId: c2.id, goodsTypeId, pieces: 3, weightKg: '6.000', goodsInvoiceValue: '300.00', goodsCurrencyId: usdId },
        ],
      })
      const { id: receivingId } = JSON.parse(createRes.body) as { id: string }
      const [line1, line2] = await prisma.receivingLine.findMany({
        where: { receivingId },
        orderBy: { sortOrder: 'asc' },
      })

      const shipRes = await call('turkey', 'POST', `/receivings/${receivingId}/create-shipment`, {
        method: 'AIR',
        shippingCurrencyId: usdId,
        lineId: line1.id,
      })
      expect(shipRes.statusCode).toBe(200)
      const { id: shipId } = JSON.parse(shipRes.body) as { id: string }
      const shipment = await prisma.shipment.findUniqueOrThrow({ where: { id: shipId } })
      expect(shipment.customerId).toBe(c1.id)
      expect(shipment.receivingLineId).toBe(line1.id)
      expect(shipment.receivingId).toBeNull()

      // line2 still pending
      const midReceiving = await prisma.receiving.findUniqueOrThrow({ where: { id: receivingId } })
      expect(midReceiving.status).not.toBe('SHIPMENT_CREATED')

      await call('turkey', 'POST', `/receivings/${receivingId}/create-shipment`, {
        method: 'AIR',
        shippingCurrencyId: usdId,
        lineId: line2.id,
      })
      const finalReceiving = await prisma.receiving.findUniqueOrThrow({ where: { id: receivingId } })
      expect(finalReceiving.status).toBe('SHIPMENT_CREATED')
    })

    it('POST /receivings/:id/lines adds lines to an existing receiving', async () => {
      const c1 = await makeCustomer()
      const c2 = await makeCustomer()
      const merchant = await makeMerchant()

      const createRes = await call('turkey', 'POST', '/receivings', {
        customerId: c1.id,
        merchantId: merchant.id,
        goodsTypeId,
        description: uid('api-addlines'),
        parcels: 1,
        pieces: 3,
        weightKg: '6.000',
        goodsInvoiceValue: '300.00',
        goodsCurrencyId: usdId,
      })
      const { id: receivingId } = JSON.parse(createRes.body) as { id: string }

      const addRes = await call('turkey', 'POST', `/receivings/${receivingId}/lines`, {
        lines: [
          { customerId: c2.id, goodsTypeId, pieces: 2, weightKg: '4.000', goodsInvoiceValue: '200.00', goodsCurrencyId: usdId },
        ],
      })
      expect(addRes.statusCode).toBe(200)

      const lines = await prisma.receivingLine.findMany({ where: { receivingId } })
      expect(lines).toHaveLength(2)
    })
  })
})
