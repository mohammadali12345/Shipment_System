/**
 * The hosted database is far from the server: every query is a round trip of about a quarter second. On 19 Dec 2026
 * three collections failed on the live system because one save needed more than 100 of them. These tests keep the
 * number of round trips small, and independent of how many orders the customer has.
 */
import { appendFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { recordCollection } from '../services/finance/ledger.js'
import { recordPayment } from '../services/finance/financeService.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
import { assignDriver } from '../services/operations/deliveryService.js'
import { makeWorld } from './fixtures.js'

const RUN = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const counted = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] })
let queries: string[] = []
counted.$on('query', (e) => { queries.push(e.query) })
const TAG = `SPEED-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(!RUN)('Saving money needs few database round trips (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  beforeAll(async () => { w = await makeWorld(prisma, uid) }, 60_000)
  afterAll(async () => { await prisma.$disconnect(); await counted.$disconnect() })

  async function measure(work: () => Promise<unknown>) {
    queries = []
    await work()
    if (process.env.QUERY_LOG) appendFileSync(process.env.QUERY_LOG, `## ${queries.length}\n${queries.map((q) => q.replaceAll('"public".', '').replace(/^SELECT .*? FROM/s, 'SELECT FROM').replace(/\s+/g, ' ').slice(0, 150)).join('\n')}\n`)
    return queries.length
  }

  /** A customer with funded goods, one delivery with a driver and `n` orders. */
  async function customerWith(n: number) {
    const s = await w.readyDelivery()
    await confirmGoodsPayment(prisma, s.receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '1000.00', commissionPercent: '0', createdById: w.owner })
    const orders = []
    for (let i = 0; i < n; i++) orders.push(await prisma.customerOrder.create({ data: { orderNumber: uid('CO'), customerId: s.customer.id, description: 'x', createdById: w.turkey } }))
    await prisma.receiving.update({ where: { id: s.receiving.id }, data: { customerOrderId: orders[0].id } })
    const driver = await prisma.driver.findFirstOrThrow({ where: { status: 'ACTIVE' } })
    await assignDriver(prisma, s.delivery.id, { driverId: driver.id, userId: w.lebanon })
    await prisma.delivery.update({ where: { id: s.delivery.id }, data: { collectionInstruction: 'FULL', collectionSetAt: new Date() } })
    return { ...s, driverId: driver.id, orders }
  }

  it('a driver collection of shipping and goods', async () => {
    const counts = []
    for (const n of [1, 8]) {
      const c = await customerWith(n)
      counts.push(await measure(() => recordCollection(counted, { deliveryId: c.delivery.id, amount: '1100.00', paymentMethod: 'Cash', createdById: w.lebanon, actingDriverId: c.driverId, clientMutationId: uid('col') })))
      expect((await prisma.delivery.findUniqueOrThrow({ where: { id: c.delivery.id } })).paymentStatus).toBe('PAID')
      expect((await prisma.customerOrder.findUniqueOrThrow({ where: { id: c.orders[0].id } })).paymentStatus).toBe('PAID')
      expect(await w.bal(c.account.id)).toBe('0.00')
    }
    expect(counts[1]).toBe(counts[0]) // the same with 8 orders as with 1
    expect(counts[0]).toBeLessThanOrEqual(25)
  }, 120_000)

  it('an office payment', async () => {
    const counts = []
    for (const n of [1, 8]) {
      const c = await customerWith(n)
      counts.push(await measure(() => recordPayment(counted, { accountId: c.account.id, amount: '1100.00', paymentMethod: 'Cash', cashboxAccountId: w.cashA, createdById: w.finance, canApprove: true, appliesTo: 'GOODS', clientMutationId: uid('pay') })))
      expect((await prisma.customerOrder.findUniqueOrThrow({ where: { id: c.orders[0].id } })).paymentStatus).toBe('PAID')
    }
    expect(counts[1]).toBe(counts[0]) // the same with 8 orders as with 1
    expect(counts[0]).toBeLessThanOrEqual(25)
  }, 120_000)
})
