/**
 * Department workspaces — work queues (read only). Isolated test database.
 *  - each queue's count equals the total of the list it opens (?queue=)
 *  - a role only gets the queues it may read (a workspace is not a permission)
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { makeWorld } from './fixtures.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `WQ-${Date.now()}`
let seq = 0
const uid = (label: string) => `${TAG}-${label}-${++seq}`

type Summary = { area: string; queues: Array<{ key: string; count: number; to: string }> }

describe.skipIf(!runIntegration)('Work queues (isolated database)', () => {
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  const get = (role: string, url: string) => app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${tokens[role]}` } })

  beforeAll(async () => {
    const w = await makeWorld(prisma, uid)
    await w.newShipment() // an arrived load (to check in)
    await w.readyDelivery() // a delivery without a driver on a ready load
    app = await buildApp()
    for (const role of ['owner', 'turkey', 'lebanon', 'finance']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (JSON.parse(res.body) as { token: string }).token
    }
  }, 120_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  const LIST_URL: Record<string, string> = {
    orders: '/api/customer-orders',
    receivings: '/api/receivings',
    shipments: '/api/shipments',
    loads: '/api/loads',
    deliveries: '/api/deliveries',
  }

  it('every queue count equals the total of the list it opens', async () => {
    for (const area of ['turkey', 'lebanon']) {
      const res = await get('owner', `/api/work/summary?area=${area}`)
      expect(res.statusCode).toBe(200)
      const summary = JSON.parse(res.body) as Summary
      expect(summary.queues.length).toBeGreaterThan(0)
      for (const q of summary.queues) {
        const [kind, key] = q.to.split(':')
        const list = await get('owner', `${LIST_URL[kind]}?queue=${key}&page=1&pageSize=1`)
        expect(list.statusCode, q.to).toBe(200)
        const total = (JSON.parse(list.body) as { pagination: { total: number } }).pagination.total
        expect(total, `${q.to} count vs list`).toBe(q.count)
      }
    }
  }, 120_000)

  it('finance queue counts equal the finance lists they open', async () => {
    const summary = JSON.parse((await get('owner', '/api/work/summary?area=finance')).body) as Summary
    const byKey = Object.fromEntries(summary.queues.map((q) => [q.key, q.count]))
    const total = async (url: string) => (JSON.parse((await get('owner', url)).body) as { pagination: { total: number } }).pagination.total
    expect(byKey['counts-to-approve']).toBe(await total('/api/cash/counts?status=PENDING_APPROVAL&pageSize=1'))
    expect(byKey['merchants-to-pay']).toBe(await total('/api/accounts?type=MERCHANT&outstanding=true&pageSize=1'))
    expect(byKey['customers-owing']).toBe(await total('/api/accounts?type=CUSTOMER&outstanding=true&pageSize=1'))
    expect(byKey['delivered-unpaid']).toBe(await total('/api/deliveries?queue=delivered-unpaid&pageSize=1'))
    const overview = JSON.parse((await get('owner', '/api/handovers/overview')).body) as { data: Array<{ money: { cashHeld: string } }> }
    expect(byKey['drivers-holding-cash']).toBe(overview.data.filter((r) => Number(r.money.cashHeld) > 0).length)
    // Turkey staff have no finance queues except none; Finance gets them.
    const turkeyFinance = (JSON.parse((await get('turkey', '/api/work/summary?area=finance')).body) as Summary).queues.map((q) => q.key)
    expect(turkeyFinance).not.toContain('counts-to-approve')
    expect(turkeyFinance).not.toContain('customers-owing')
    const financeKeys = (JSON.parse((await get('finance', '/api/work/summary?area=finance')).body) as Summary).queues.map((q) => q.key)
    expect(financeKeys).toEqual(expect.arrayContaining(['counts-to-approve', 'merchants-to-pay', 'customers-owing', 'drivers-holding-cash', 'delivered-unpaid', 'recent-reversals']))
  }, 120_000)

  it('the arrived load and the driverless delivery appear in the Lebanon queues', async () => {
    const summary = JSON.parse((await get('owner', '/api/work/summary?area=lebanon')).body) as Summary
    expect(summary.queues.find((q) => q.key === 'to-check-in')?.count).toBeGreaterThan(0)
    expect(summary.queues.find((q) => q.key === 'no-driver')?.count).toBeGreaterThan(0)
  }, 60_000)

  it('roles only see the queues they may read', async () => {
    const keys = async (role: string, area: string) =>
      (JSON.parse((await get(role, `/api/work/summary?area=${area}`)).body) as Summary).queues.map((q) => q.key)

    // Turkey operations: Turkey queues, no deliveries/collections.
    expect(await keys('turkey', 'turkey')).toEqual(expect.arrayContaining(['to-weigh', 'goods-unconfirmed', 'no-shipment', 'no-load', 'preparing', 'orders-nothing-received']))
    expect(await keys('turkey', 'lebanon')).not.toContain('delivered-unpaid')
    expect(await keys('turkey', 'lebanon')).not.toContain('no-driver')

    // Lebanon operations: no receiving or order queues (no receiving:read / orders:read).
    const lebanonTurkey = await keys('lebanon', 'turkey')
    expect(lebanonTurkey).not.toContain('to-weigh')
    expect(lebanonTurkey).not.toContain('orders-nothing-received')
    expect(await keys('lebanon', 'lebanon')).toEqual(expect.arrayContaining(['to-check-in', 'to-unload', 'no-driver', 'exceptions', 'delivered-unpaid']))

    // Finance: no operational receiving or load queues; it reads deliveries and drivers (owner decision P1, 27 Nov 2026).
    expect(await keys('finance', 'turkey')).toEqual([])
    const financeLebanon = await keys('finance', 'lebanon')
    expect(financeLebanon).toEqual(expect.arrayContaining(['delivered-unpaid', 'no-driver', 'out', 'exceptions']))
    expect(financeLebanon).not.toContain('to-check-in')

    // The list behind a queue still enforces its own permission.
    expect((await get('lebanon', '/api/receivings?queue=to-weigh')).statusCode).toBe(403)
  }, 60_000)

  it('an unknown queue key is ignored (no filter), and a bad area is rejected', async () => {
    expect((await get('owner', '/api/receivings?queue=nope&pageSize=1')).statusCode).toBe(200)
    expect((await get('owner', '/api/work/summary?area=nowhere')).statusCode).toBe(400)
  }, 60_000)
})
