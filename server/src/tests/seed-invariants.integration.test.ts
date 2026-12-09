import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { money } from '../utils/decimal.js'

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
      // amountCollected on the delivery is capped at amountDue (overpayments go as ADVANCE on the account)
      expect(money(delivery.amountCollected).lte(delivery.amountDue.toString())).toBe(true)

      for (const collection of delivery.collections) {
        expect(collection.currencyId).toBe(delivery.currencyId)
        expect(money(collection.amount).gt(0)).toBe(true)
      }
    }
  })

  it('validates ledger account references and currencies', async () => {
    // One query over the whole ledger (the shared test database holds tens of thousands of entries): every entry has
    // its account, the account's currency, no negative side, and money on at least one side.
    const [bad] = await prisma.$queryRaw<Array<{ orphan: number; currency: number; negative: number; empty: number }>>`
      SELECT
        count(*) FILTER (WHERE a.id IS NULL)::int AS orphan,
        count(*) FILTER (WHERE a.id IS NOT NULL AND e.currency_id <> a.currency_id)::int AS currency,
        count(*) FILTER (WHERE e.debit < 0 OR e.credit < 0)::int AS negative,
        count(*) FILTER (WHERE e.debit = 0 AND e.credit = 0)::int AS empty
      FROM ledger_entries e LEFT JOIN accounts a ON a.id = e.account_id`
    expect(bad).toEqual({ orphan: 0, currency: 0, negative: 0, empty: 0 })
  })

  it('has no orphan collections referencing missing deliveries', async () => {
    const collections = await prisma.collection.findMany({ select: { deliveryId: true } })
    const deliveryIds = new Set((await prisma.delivery.findMany({ select: { id: true } })).map((d) => d.id))
    for (const collection of collections) {
      expect(deliveryIds.has(collection.deliveryId)).toBe(true)
    }
  })
})
