/**
 * Connected workflows (26 Nov 2026): scan-a-code lookup, bag numbers in list and global search, and the goods-refund
 * work queues (Finance: refunds to collect; Admin/Owner only: refunds to approve). Isolated test database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `WF-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(!runIntegration)('Connected workflows (isolated database)', () => {
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  const call = async (role: string, method: 'GET' | 'POST', url: string, payload?: unknown) => {
    const res = await app.inject({ method, url: `/api${url}`, payload: payload as never, headers: { authorization: `Bearer ${tok[role]}` } })
    return { status: res.statusCode, body: JSON.parse(res.body || '{}') as Record<string, any> } // eslint-disable-line @typescript-eslint/no-explicit-any
  }
  const ok = async (role: string, method: 'GET' | 'POST', url: string, payload?: unknown) => {
    const r = await call(role, method, url, payload)
    if (r.status >= 300) throw new Error(`${role} ${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`)
    return r.body
  }
  let usd = ''; let goodsType = ''; let customer = ''; let merchant = ''; let rcv = ''; let rcvNumber = ''; let ship = ''; let shipNumber = ''
  const bag = `BAG-${TAG}`

  beforeAll(async () => {
    app = await buildApp()
    for (const role of ['owner', 'admin', 'turkey', 'lebanon', 'finance', 'driver']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (JSON.parse(res.body) as { token: string }).token
    }
    usd = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
    goodsType = (await prisma.goodsType.findFirstOrThrow({ where: { active: true } })).id
    merchant = (await prisma.merchant.create({ data: { code: uid('M').slice(-20), name: uid('merchant') } })).id
    customer = (await ok('turkey', 'POST', '/customers', { name: uid('C'), phone: '+96170700001', seaShippingRatePerKg: '5.00' })).id
    const r = await ok('turkey', 'POST', '/receivings', { customerId: customer, merchantId: merchant, goodsTypeId: goodsType, parcels: 1, pieces: 1, weightKg: '3', goodsInvoiceValue: '40.00', goodsCurrencyId: usd, packageBagNumber: bag, clientMutationId: uid('r') })
    rcv = r.id; rcvNumber = r.receivingNumber
    await ok('owner', 'POST', `/receivings/${rcv}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: '0' })
    const s = await ok('turkey', 'POST', `/receivings/${rcv}/create-shipment`, { method: 'SEA', shippingCurrencyId: usd, clientMutationId: uid('s') })
    ship = s.id; shipNumber = s.shipmentNumber
  }, 120_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  it('scanning a bag number opens the receiving for Turkey staff, and the shipment for Lebanon staff', async () => {
    expect((await ok('turkey', 'GET', `/search/scan?code=${bag.toLowerCase()}`)).match).toMatchObject({ type: 'receiving', id: rcv, to: `/turkey-receiving?receiving=${rcv}` })
    expect((await ok('lebanon', 'GET', `/search/scan?code=${bag}`)).match).toMatchObject({ type: 'shipment', id: ship })
    expect((await ok('turkey', 'GET', `/search/scan?code=${shipNumber}`)).match).toMatchObject({ type: 'shipment', id: ship })
    expect((await ok('turkey', 'GET', `/search/scan?code=${rcvNumber}`)).match).toMatchObject({ type: 'receiving', id: rcv })
    expect((await ok('turkey', 'GET', '/search/scan?code=NO-SUCH-CODE-123')).match).toBeNull()
    // A driver only finds their own deliveries (this shipment has none yet).
    expect((await ok('driver', 'GET', `/search/scan?code=${bag}`)).match).toBeNull()
  })

  it('bag numbers are found in the receiving and shipment lists and in global search', async () => {
    expect((await ok('turkey', 'GET', `/receivings?search=${bag}`)).data.map((x: { id: string }) => x.id)).toEqual([rcv])
    expect((await ok('turkey', 'GET', `/shipments?search=${bag}`)).data.map((x: { id: string }) => x.id)).toEqual([ship])
    const groups = (await ok('turkey', 'GET', `/search?q=${bag}`)).groups.map((g: { type: string }) => g.type)
    expect(groups).toEqual(expect.arrayContaining(['receivings', 'shipments']))
  })

  it('refund queues: Finance sees refunds to collect; only Admin/Owner see refunds to approve', async () => {
    const gr = (await ok('turkey', 'POST', `/receivings/${rcv}/goods-returns`, { returnedValue: '10.00', reason: 'Wrong colour, sent back' })).id
    const queues = async (role: string) => Object.fromEntries((await ok(role, 'GET', '/work/summary?area=finance')).queues.map((q: { key: string; count: number }) => [q.key, q.count]))
    const ownerQ = await queues('owner')
    expect(ownerQ['refunds-to-approve']).toBeGreaterThanOrEqual(1)
    expect('refunds-to-approve' in (await queues('finance'))).toBe(false)
    expect((await ok('owner', 'GET', '/receivings/goods-returns?pending=true')).data.map((x: { id: string }) => x.id)).toContain(gr)
    await ok('owner', 'POST', `/receivings/goods-returns/${gr}/decision`, { approve: true, note: 'Checked the goods' })
    const finQ = await queues('finance')
    expect(finQ['refunds-to-collect']).toBeGreaterThanOrEqual(1)
    const open = await ok('finance', 'GET', '/receivings/goods-returns?open=true')
    expect(open.data.map((x: { id: string }) => x.id)).toContain(gr)
    expect(open.canSettle).toBe(true)
    expect((await ok('owner', 'GET', '/receivings/goods-returns?pending=true')).data.map((x: { id: string }) => x.id)).not.toContain(gr)
  })
})
