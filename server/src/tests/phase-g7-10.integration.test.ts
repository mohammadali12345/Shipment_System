import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildApp } from '../app.js'
import type { FastifyInstance } from 'fastify'
import { listDrivers, createDriver, getDriverDetail } from '../services/master/driverService.js'
import {
  listDeliveries,
  bulkAssignDriver,
  updateDeliveryStatus,
} from '../services/operations/deliveryService.js'
import { recordCollection } from '../services/finance/ledger.js'
import { getCustomerListSummary } from '../services/master/customerService.js'
import { money } from '../utils/decimal.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()

async function login(app: FastifyInstance, email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password: TEST_PASSWORD },
  })
  expect(res.statusCode).toBe(200)
  return res.json() as { token: string }
}

describe.skipIf(!runIntegration)('phase G7-G10 (PostgreSQL)', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
    await prisma.$connect()
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('returns customer list summary with outstanding count not mixed currency sum', async () => {
    const summary = await getCustomerListSummary(prisma)
    expect(summary.outstandingCustomerCount).toBeGreaterThanOrEqual(0)
    expect(Array.isArray(summary.outstandingByCurrency)).toBe(true)
    for (const row of summary.outstandingByCurrency) {
      expect(row.code).toBeTruthy()
      expect(money(row.amount).gte(0)).toBe(true)
    }
  })

  it('lists deliveries with summary including remaining by currency', async () => {
    const result = await listDeliveries(prisma, { page: 1, pageSize: 5, skip: 0, take: 5 })
    expect(result.summary.remainingByCurrency).toBeDefined()
    expect(result.summary.ready).toBeGreaterThanOrEqual(0)
  })

  it('lists arrival view deliveries', async () => {
    const result = await listDeliveries(prisma, {
      page: 1,
      pageSize: 5,
      skip: 0,
      take: 5,
      arrivalView: true,
    })
    expect(Array.isArray(result.data)).toBe(true)
  })

  it('creates driver with area relations and generated code', async () => {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })
    const area = await prisma.area.findFirstOrThrow()
    const suffix = Date.now()
    const driver = await createDriver(prisma, {
      name: `Test Driver ${suffix}`,
      phone: '+961 79999999',
      areaIds: [area.id],
      userId: admin.id,
    })
    expect(driver.code).toMatch(/^DRV-/)
    expect(driver.areas.length).toBeGreaterThan(0)
  })

  it('bulk assigns driver to deliveries transactionally', async () => {
    const lebanon = await prisma.user.findUniqueOrThrow({ where: { email: 'lebanon@dev.shiperp.local' } })
    const driver = await prisma.driver.findFirstOrThrow({ where: { status: 'ACTIVE' } })
    const deliveries = await prisma.delivery.findMany({
      where: { deliveryStatus: 'READY', load: { status: { in: ['READY_FOR_DELIVERY', 'CLOSED'] } } },
      take: 2,
    })
    if (deliveries.length === 0) return

    const updated = await bulkAssignDriver(prisma, {
      deliveryIds: deliveries.map((d) => d.id),
      driverId: driver.id,
      userId: lebanon.id,
    })
    expect(updated.length).toBe(deliveries.length)
    expect(updated.every((d) => d.driverId === driver.id)).toBe(true)
  })

  it('requires failure reason when marking delivery FAILED', async () => {
    const lebanon = await prisma.user.findUniqueOrThrow({ where: { email: 'lebanon@dev.shiperp.local' } })
    const delivery = await prisma.delivery.findFirst({ where: { deliveryStatus: 'OUT_FOR_DELIVERY' } })
    if (!delivery) return

    await expect(
      updateDeliveryStatus(prisma, delivery.id, {
        status: 'FAILED',
        userId: lebanon.id,
      }),
    ).rejects.toMatchObject({ code: 'DELIVERY_FAILURE_REASON_REQUIRED' })
  })

  it('records partial and full collection without overpayment', async () => {
    const lebanon = await prisma.user.findUniqueOrThrow({ where: { email: 'lebanon@dev.shiperp.local' } })
    const suffix = Date.now()
    const customer = await prisma.customer.create({
      data: { code: `C-COL-${suffix}`, name: `Collection Test ${suffix}`, phone: '+961 78888888', status: 'ACTIVE' },
    })
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const merchant = await prisma.merchant.findFirstOrThrow()
    const goodsType = await prisma.goodsType.findFirstOrThrow()
    const shipment = await prisma.shipment.create({
      data: {
        shipmentNumber: `SHP-COL-${suffix}`,
        customerId: customer.id,
        merchantId: merchant.id,
        method: 'AIR',
        goodsTypeId: goodsType.id,
        description: 'Collection test shipment',
        parcels: 1,
        pieces: 1,
        weightKg: '5.000',
        goodsValue: '100.00',
        goodsCurrencyId: usd.id,
        shippingRatePerKg: '4.50',
        baseShippingCharge: '22.50',
        finalShippingCharge: '100.00',
        shippingCurrencyId: usd.id,
        status: 'READY_FOR_DELIVERY',
        receivedAt: new Date(),
        createdById: lebanon.id,
        customerNameSnapshot: customer.name,
        customerCodeSnapshot: customer.code,
      },
    })
    const delivery = await prisma.delivery.create({
      data: {
        deliveryNumber: `DEL-COL-${suffix}`,
        shipmentId: shipment.id,
        customerId: customer.id,
        amountDue: '100.00',
        amountCollected: '0',
        currencyId: usd.id,
        deliveryStatus: 'READY',
        paymentStatus: 'UNPAID',
      },
    })

    await recordCollection(prisma, {
      deliveryId: delivery.id,
      amount: '40.00',
      paymentMethod: 'Cash',
      createdById: lebanon.id,
      clientMutationId: `col-partial-${suffix}`,
      cashboxAccountId: (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd.id, label: { contains: 'Lebanon', mode: 'insensitive' } } })).id,
    })

    const afterPartial = await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })
    expect(afterPartial.paymentStatus).toBe('PARTIAL')
    expect(money(afterPartial.amountCollected.toString()).toFixed(2)).toBe('40.00')

    await recordCollection(prisma, {
      deliveryId: delivery.id,
      amount: '60.00',
      paymentMethod: 'Cash',
      createdById: lebanon.id,
      clientMutationId: `col-full-${suffix}`,
      cashboxAccountId: (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd.id, label: { contains: 'Lebanon', mode: 'insensitive' } } })).id,
    })

    const afterFull = await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })
    expect(afterFull.paymentStatus).toBe('PAID')
    expect(money(afterFull.amountCollected.toString()).toFixed(2)).toBe('100.00')

    const collectionCount = await prisma.collection.count({ where: { deliveryId: delivery.id } })
    expect(collectionCount).toBe(2)

    // A $1 collection on a fully-paid delivery is refused unless confirmed (owner decision 25 Nov 2026); confirmed, the
    // full $1 becomes an ADVANCE credit on the customer account
    const cashbox = await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd.id, label: { contains: 'Lebanon', mode: 'insensitive' } } })
    await expect(recordCollection(prisma, { deliveryId: delivery.id, amount: '1.00', paymentMethod: 'Cash', createdById: lebanon.id, cashboxAccountId: cashbox.id }))
      .rejects.toMatchObject({ code: 'DELIVERY_ALREADY_PAID' })
    await recordCollection(prisma, {
      deliveryId: delivery.id,
      amount: '1.00',
      paymentMethod: 'Cash',
      createdById: lebanon.id,
      cashboxAccountId: cashbox.id,
      confirmAdvance: true,
    })
    const afterOver = await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })
    // amountCollected stays capped at amountDue; the $1 goes as ADVANCE not delivery payment
    expect(money(afterOver.amountCollected.toString()).toFixed(2)).toBe('100.00')
    expect(afterOver.paymentStatus).toBe('PAID')
    const advanceEntries = await prisma.ledgerEntry.findMany({ where: { type: 'ADVANCE', referenceType: 'COLLECTION' } })
    expect(advanceEntries.length).toBeGreaterThan(0)
  })

  it('driver profile returns collections by currency', async () => {
    const driver = await prisma.driver.findFirstOrThrow()
    const detail = await getDriverDetail(prisma, driver.id)
    expect(detail.summary.collectedByCurrency).toBeDefined()
    expect(Array.isArray(detail.collections)).toBe(true)
  })

  it('GET /api/drivers requires drivers:read', async () => {
    const { token } = await login(app, 'lebanon@dev.shiperp.local')
    const res = await app.inject({
      method: 'GET',
      url: '/api/drivers?page=1&pageSize=5',
      headers: { authorization: `Bearer ${token}` },
    })
    expect(res.statusCode).toBe(200)
  })

  it('DRIVER cannot access drivers list', async () => {
    const { token } = await login(app, 'driver@dev.shiperp.local')
    const res = await app.inject({
      method: 'GET',
      url: '/api/drivers',
      headers: { authorization: `Bearer ${token}` },
    })
    expect(res.statusCode).toBe(403)
  })
})
