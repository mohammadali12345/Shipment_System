import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { d, money } from '../utils/decimal.js'

const prisma = new PrismaClient()
const runIntegration = process.env.RUN_DB_INTEGRATION === '1'

describe.skipIf(!runIntegration)('seed invariants (PostgreSQL)', () => {
  beforeAll(async () => {
    await prisma.$connect()
  })

  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('has expected development record counts', async () => {
    const counts = {
      customers: await prisma.customer.count(),
      merchants: await prisma.merchant.count(),
      receivings: await prisma.receiving.count(),
      shipments: await prisma.shipment.count(),
      loads: await prisma.load.count(),
      drivers: await prisma.driver.count(),
      deliveries: await prisma.delivery.count(),
      collections: await prisma.collection.count(),
      ledgerEntries: await prisma.ledgerEntry.count(),
      expenses: await prisma.expense.count(),
      employees: await prisma.employee.count(),
      settlements: await prisma.settlement.count(),
      transfers: await prisma.transfer.count(),
      users: await prisma.user.count({ where: { email: { endsWith: '@dev.shiperp.local' } } }),
    }

    expect(counts.customers).toBeGreaterThanOrEqual(20)
    expect(counts.merchants).toBeGreaterThanOrEqual(8)
    expect(counts.receivings).toBeGreaterThanOrEqual(25)
    expect(counts.shipments).toBeGreaterThanOrEqual(20)
    expect(counts.loads).toBeGreaterThanOrEqual(5)
    expect(counts.drivers).toBeGreaterThanOrEqual(8)
    expect(counts.deliveries).toBeGreaterThan(0)
    expect(counts.collections).toBeGreaterThan(0)
    expect(counts.ledgerEntries).toBeGreaterThan(0)
    expect(counts.expenses).toBeGreaterThanOrEqual(3)
    expect(counts.employees).toBeGreaterThanOrEqual(5)
    expect(counts.settlements).toBeGreaterThanOrEqual(1)
    expect(counts.transfers).toBeGreaterThanOrEqual(1)
    expect(counts.users).toBe(6)
  })

  it('enforces unique business numbers', async () => {
    const unique = async (values: string[]) => new Set(values).size === values.length

    expect(await unique((await prisma.customer.findMany({ select: { code: true } })).map((r) => r.code))).toBe(true)
    expect(await unique((await prisma.merchant.findMany({ select: { code: true } })).map((r) => r.code))).toBe(true)
    expect(await unique((await prisma.shipment.findMany({ select: { shipmentNumber: true } })).map((r) => r.shipmentNumber))).toBe(true)
    expect(await unique((await prisma.receiving.findMany({ select: { receivingNumber: true } })).map((r) => r.receivingNumber))).toBe(true)
    expect(await unique((await prisma.load.findMany({ select: { loadNumber: true } })).map((r) => r.loadNumber))).toBe(true)
  })

  it('validates delivery and collection relationships', async () => {
    const deliveries = await prisma.delivery.findMany({ include: { shipment: true, collections: true } })
    const shipmentIds = new Set(deliveries.map((d) => d.shipmentId))
    expect(shipmentIds.size).toBe(deliveries.length)

    for (const delivery of deliveries) {
      expect(delivery.shipment).toBeTruthy()
      // reversed collections no longer count
      const collected = delivery.collections.filter((c) => !c.reversedAt).reduce((sum, c) => sum.plus(c.amount.toString()), d('0'))
      expect(money(collected).lte(delivery.amountDue.toString())).toBe(true)

      for (const collection of delivery.collections) {
        expect(collection.currencyId).toBe(delivery.currencyId)
        expect(money(collection.amount).gt(0)).toBe(true)
      }
    }
  })

  it('validates ledger account references and currencies', async () => {
    const entries = await prisma.ledgerEntry.findMany({ include: { account: true } })
    for (const entry of entries) {
      expect(entry.account).toBeTruthy()
      expect(entry.currencyId).toBe(entry.account.currencyId)
      expect(money(entry.debit).gte(0)).toBe(true)
      expect(money(entry.credit).gte(0)).toBe(true)
      expect(money(entry.debit).gt(0) || money(entry.credit).gt(0)).toBe(true)
    }
  })

  it('has no orphan collections referencing missing deliveries', async () => {
    const collections = await prisma.collection.findMany({ select: { deliveryId: true } })
    const deliveryIds = new Set((await prisma.delivery.findMany({ select: { id: true } })).map((d) => d.id))
    for (const collection of collections) {
      expect(deliveryIds.has(collection.deliveryId)).toBe(true)
    }
  })
})
