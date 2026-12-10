/**
 * Add Goods, owner checklist of 10 Dec 2026: on a shared carton every customer's goods belong to that customer's own
 * order, goods cannot be linked to another customer's order, and the same goods are not recorded twice.
 * Expected amounts are worked out by hand. Isolated test database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'
import { computeOrderPayments } from '../services/operations/orderPayment.js'
import { allocateCustomerCredit } from '../services/customer/customerCredit.js'

const prisma = new PrismaClient()
const TAG = `RCO-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Receiving goods for the exact order (isolated database)', () => {
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  const call = async (role: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) => {
    const res = await app.inject({ method, url: `/api${url}`, payload: payload as never, headers: { authorization: `Bearer ${tok[role]}` } })
    const body = JSON.parse(res.body || '{}') as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    return { status: res.statusCode, body, code: body?.error?.code as string | undefined }
  }
  const ok = async (role: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) => {
    const r = await call(role, method, url, payload)
    if (r.status >= 300) throw new Error(`${role} ${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`)
    return r.body
  }

  let usd = ''; let goodsType = ''; let m1 = ''; let m2 = ''
  let A = ''; let B = ''; let orderA = ''; let orderB = ''; let moA = ''; let moA2 = ''
  const line = (customerId: string, value: string, weightKg: string | undefined, extra = {}) =>
    ({ customerId, goodsTypeId: goodsType, pieces: 2, weightKg, goodsInvoiceValue: value, goodsCurrencyId: usd, ...extra })
  const single = (customerId: string, extra = {}) => ({
    customerId, merchantId: m1, goodsTypeId: goodsType, description: 'goods', parcels: 1, pieces: 3, weightKg: '7.5', goodsInvoiceValue: '20.00', goodsCurrencyId: usd, clientMutationId: uid('r'), ...extra,
  })
  const shared = (lines: ReturnType<typeof line>[], extra = {}) => ({
    customerId: lines[0].customerId, merchantId: m1, goodsTypeId: goodsType, description: 'shared', parcels: 1, pieces: lines.length * 2,
    weightKg: lines.every((l) => l.weightKg) ? String(lines.reduce((t, l) => t + Number(l.weightKg), 0)) : undefined,
    goodsCurrencyId: usd, lines, clientMutationId: uid('r'), ...extra,
  })
  const moStatus = async (id: string) => (await prisma.merchantOrder.findUniqueOrThrow({ where: { id } })).status
  const orderStatus = async (id: string) => (await prisma.customerOrder.findUniqueOrThrow({ where: { id } })).status

  beforeAll(async () => {
    app = await buildApp()
    for (const role of ['owner', 'turkey', 'admin']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (JSON.parse(res.body) as { token: string }).token
    }
    usd = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
    goodsType = (await prisma.goodsType.findFirstOrThrow({ where: { active: true } })).id
    m1 = (await prisma.merchant.create({ data: { code: uid('M').slice(-20), name: uid('m1') } })).id
    m2 = (await prisma.merchant.create({ data: { code: uid('N').slice(-20), name: uid('m2') } })).id
    A = (await ok('turkey', 'POST', '/customers', { name: uid('A'), phone: '+96170300001', seaShippingRatePerKg: '5.00' })).id
    B = (await ok('turkey', 'POST', '/customers', { name: uid('B'), phone: '+96170300002', seaShippingRatePerKg: '4.00' })).id
    orderA = (await ok('turkey', 'POST', '/customer-orders', { customerId: A })).id
    orderB = (await ok('turkey', 'POST', '/customer-orders', { customerId: B })).id
    moA = (await ok('turkey', 'POST', '/customer-orders/merchant-orders', { customerOrderId: orderA, merchantId: m1 })).id
    moA2 = (await ok('turkey', 'POST', '/customer-orders/merchant-orders', { customerOrderId: orderA, merchantId: m2 })).id
  }, 120_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  it('refuses another customer’s order, a wrong merchant and a cancelled order', async () => {
    expect((await call('turkey', 'POST', '/receivings', single(B, { merchantOrderId: moA }))).code).toBe('CUSTOMER_ORDER_MISMATCH')
    expect((await call('turkey', 'POST', '/receivings', single(B, { customerOrderId: orderA }))).code).toBe('CUSTOMER_ORDER_MISMATCH')
    expect((await call('turkey', 'POST', '/receivings', shared([line(A, '10', '1'), line(B, '10', '1', { customerOrderId: orderA })]))).code).toBe('CUSTOMER_ORDER_MISMATCH')
    expect((await call('turkey', 'POST', '/receivings', single(A, { merchantOrderId: moA2 }))).code).toBe('MERCHANT_ORDER_MISMATCH')
    expect((await call('turkey', 'POST', '/receivings', shared([line(A, '10', '1', { customerOrderId: orderA }), line(B, '10', '1')], { merchantOrderId: moA }))).code).toBe('ORDER_MISMATCH')
    const cancelled = (await ok('turkey', 'POST', '/customer-orders', { customerId: A })).id
    const cancelledMo = (await ok('turkey', 'POST', '/customer-orders/merchant-orders', { customerOrderId: cancelled, merchantId: m1 })).id
    await prisma.customerOrder.update({ where: { id: cancelled }, data: { status: 'CANCELLED' } })
    expect((await call('turkey', 'POST', '/receivings', single(A, { merchantOrderId: cancelledMo }))).code).toBe('CUSTOMER_ORDER_CLOSED')
    // One customer, two orders in one carton: refused, because the goods money of the carton is one sum per customer.
    const second = (await ok('turkey', 'POST', '/customer-orders', { customerId: A })).id
    expect((await call('turkey', 'POST', '/receivings', shared([line(A, '10', '1', { customerOrderId: orderA }), line(A, '10', '1', { customerOrderId: second }), line(B, '10', '1')]))).code).toBe('ONE_ORDER_PER_CARTON')
  }, 60_000)

  let carton = ''
  it('a shared carton counts for each customer’s own order: status, records and money', async () => {
    // A: 2 lines of two merchants (300 + 100) on order A; B: 50 on order B, not weighed yet.
    carton = (await ok('turkey', 'POST', '/receivings', shared([
      line(A, '300.00', '12', { merchantOrderId: moA }),
      line(A, '100.00', '4', { merchantId: m2, merchantOrderId: moA2 }),
      line(B, '50.00', undefined, { customerOrderId: orderB }),
    ]))).id
    expect(await moStatus(moA)).toBe('RECEIVED')
    expect(await moStatus(moA2)).toBe('RECEIVED')
    expect(await orderStatus(orderB)).toBe('IN_PROGRESS')

    const ctxA = await ok('turkey', 'GET', `/customers/${A}/receiving-context`)
    const rowA = ctxA.orders.find((o: { id: string }) => o.id === orderA)
    expect(rowA.merchantOrders.map((m: { received: { pieces: number; weightKg: string } }) => [m.received.pieces, m.received.weightKg])).toEqual([[2, '12.000'], [2, '4.000']])
    const ctxB = await ok('turkey', 'GET', `/customers/${B}/receiving-context`)
    expect(ctxB.goods[0]).toMatchObject({ customerOrderId: orderB, merchantOrderId: null, pieces: 2, weightKg: null })
    expect(ctxB.orders.find((o: { id: string }) => o.id === orderB).direct).toMatchObject({ receivings: 1, missingWeight: 1 })
    expect(JSON.stringify(ctxB)).not.toContain(orderA)

    await ok('turkey', 'PATCH', `/receivings/${carton}/confirm-weight`, { weightKg: '19' }) // 19 − 12 − 4 = 3 kg for B
    await ok('turkey', 'POST', '/receivings/bulk/confirm-goods', { ids: [carton], responsibility: 'COMPANY_ADVANCES', commissionPercent: '1' })
    // An extra cost on B's goods is charged to B and counts for order B only.
    const lineB = await prisma.receivingLine.findFirstOrThrow({ where: { receivingId: carton, customerId: B } })
    await ok('owner', 'POST', `/goods-costs/receiving/${carton}`, { amount: '10.00', reason: 'Merchant raised the price', receivingLineId: lineB.id, clientMutationId: uid('gc') })

    const pay = await computeOrderPayments(prisma, [orderA, orderB])
    // A: 400 goods + 4 commission. B: 50 + 10 goods + 0.50 commission.
    expect(pay.get(orderA)!.byCurrency[0]).toMatchObject({ goods: '400.00', commission: '4.00', charged: '404.00' })
    expect(pay.get(orderB)!.byCurrency[0]).toMatchObject({ goods: '60.00', commission: '0.50', charged: '60.50' })
    const alone = await computeOrderPayments(prisma, [orderB])
    expect(alone.get(orderB)!.byCurrency[0].charged).toBe('60.50')
    const credit = await allocateCustomerCredit(prisma, [A, B])
    expect(credit.byGoods.get(`${carton}|${A}`)!.orderId).toBe(orderA)
    expect(credit.byGoods.get(`${carton}|${B}`)!.orderId).toBe(orderB)
  }, 90_000)

  it('the order page, the workspace and the shipment follow the same link; the order can no longer be deleted', async () => {
    const detailB = await ok('owner', 'GET', `/customer-orders/${orderB}`)
    expect(detailB.receivings).toHaveLength(1)
    expect(Number(detailB.receivings[0].goodsInvoiceValue)).toBe(50) // own part, not the 450 of the carton
    expect(Number(detailB.receivings[0].goodsFundedAmount)).toBe(50)
    const wsA = await ok('owner', 'GET', `/customer-orders/${orderA}/workspace`)
    expect(wsA.merchantOrders.map((g: { receivings: Array<{ lines: unknown[] }> }) => g.receivings.map((r) => r.lines.length))).toEqual([[1], [1]])
    expect((await call('owner', 'DELETE', `/customer-orders/${orderB}`)).code).toBe('ORDER_HAS_GOODS')

    const lineA = await prisma.receivingLine.findFirstOrThrow({ where: { receivingId: carton, merchantOrderId: moA } })
    const ship = await ok('turkey', 'POST', `/receivings/${carton}/create-shipment`, { method: 'SEA', shippingCurrencyId: usd, lineId: lineA.id, clientMutationId: uid('s') })
    expect((await prisma.shipment.findUniqueOrThrow({ where: { id: ship.id } })).customerOrderId).toBe(orderA)
    expect(await moStatus(moA)).toBe('SHIPPED')
    expect(await moStatus(moA2)).toBe('RECEIVED')
    const ctx = await ok('turkey', 'GET', `/customers/${A}/receiving-context`)
    const orderNumber = (await prisma.customerOrder.findUniqueOrThrow({ where: { id: orderA } })).orderNumber
    expect(ctx.shipments[0]).toMatchObject({ id: ship.id, method: 'SEA', orderNumber })
    expect(ctx.shipments[0].receivingNumber).toBeTruthy()
  }, 60_000)

  it('asks before the same goods are recorded twice, and records a repeated request once', async () => {
    const C = (await ok('turkey', 'POST', '/customers', { name: uid('C'), phone: '+96170300003' })).id
    const body = single(C)
    const firstSave = await ok('turkey', 'POST', '/receivings', { ...body, duplicateCheck: true })
    // The same request again (for example after a lost connection): the same record, no question.
    expect((await ok('turkey', 'POST', '/receivings', { ...body, duplicateCheck: true })).id).toBe(firstSave.id)
    const again = await call('turkey', 'POST', '/receivings', { ...single(C), duplicateCheck: true })
    expect(again.status).toBe(409)
    expect(again.code).toBe('POSSIBLE_DUPLICATE')
    expect(await prisma.receiving.count({ where: { customerId: C } })).toBe(1)
    // Other goods, or a confirmed second delivery, are saved.
    await ok('turkey', 'POST', '/receivings', { ...single(C, { weightKg: '7.6' }), duplicateCheck: true })
    await ok('turkey', 'POST', '/receivings', { ...single(C), duplicateCheck: false })
    expect(await prisma.receiving.count({ where: { customerId: C } })).toBe(3)
    // Two people saving the same goods at the same moment: one is saved, the other is asked.
    const D = (await ok('turkey', 'POST', '/customers', { name: uid('D'), phone: '+96170300004' })).id
    const both = await Promise.all([1, 2].map(() => call('turkey', 'POST', '/receivings', { ...single(D), duplicateCheck: true })))
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
  }, 60_000)
})
