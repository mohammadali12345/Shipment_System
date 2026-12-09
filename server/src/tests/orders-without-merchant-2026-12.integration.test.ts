/**
 * Owner requests of 9 Dec 2026: customer orders without a merchant, optional description, always US dollars, delete,
 * per-customer parcel numbers that run on, and a load arrival that no longer runs past the transaction time limit.
 * Isolated test database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'
import { makeWorld } from './fixtures.js'
import { createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { createCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { createCustomerOrder, deleteCustomerOrder, recordOrderDeposit } from '../services/operations/customerOrderService.js'
import { customerReceivingContext } from '../services/master/customerLookupService.js'
import { computeOrderPayments } from '../services/operations/orderPayment.js'
import { getOrderWorkspace } from '../services/operations/orderWorkspaceService.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
import { createLoad, assignShipmentsToLoad } from '../services/operations/shipmentLoadService.js'
import { processLoadArrival, updateLoadStatus } from '../services/operations/loadService.js'
import { runDataChecks } from '../services/finance/dataChecks.js'

const prisma = new PrismaClient()
const TAG = `OWM-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Orders without merchant orders (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  const tok: Record<string, string> = {}

  const newCustomer = () => createCustomer(prisma, { name: uid('c'), phone: '+96170000000', seaShippingRatePerKg: '10.00', canManageRules: true, userId: w.owner, clientMutationId: uid('cm') })
  const receive = (customerId: string, merchantId: string, extra: Record<string, unknown> = {}) => createReceiving(prisma, {
    customerId, merchantId, goodsTypeId: w.goodsType, description: 'x', parcels: 1, pieces: 1,
    weightKg: '10.000', goodsInvoiceValue: '100.00', goodsCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('r'), ...extra,
  })

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (res.json() as { token: string }).token
    }
  }, 180_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  it('creates an order with no description and no currency chosen: stored in US dollars', async () => {
    const c = await newCustomer()
    const res = await app.inject({ method: 'POST', url: '/api/customer-orders', headers: { authorization: `Bearer ${tok.owner}` }, payload: { customerId: c.id, estimatedGoodsValue: '250' } })
    expect(res.statusCode).toBe(200)
    const order = res.json() as { description: string; goodsCurrencyId: string; goodsCurrency: { code: string } }
    expect(order.description).toBe('')
    expect(order.goodsCurrency.code).toBe('USD')
  })

  it('receives goods for an order directly, without a merchant order; the order shows them and moves on', async () => {
    const c = await newCustomer()
    const m = await createMerchant(prisma, { name: uid('m'), userId: w.owner })
    const order = await createCustomerOrder(prisma, { customerId: c.id, userId: w.owner })

    // The customer's open order appears in Receiving Goods even with no merchant order on it.
    const before = await customerReceivingContext(prisma, c.id)
    expect(before.orders.map((o) => o.id)).toContain(order.id)
    expect(before.orders.find((o) => o.id === order.id)!.merchantOrders).toHaveLength(0)

    const r = await receive(c.id, m.id, { customerOrderId: order.id })
    expect(r.customerOrderId).toBe(order.id)
    expect(r.merchantOrderId).toBeNull()
    await import('../services/operations/customerOrderService.js').then((s) => s.syncOrdersOfReceiving(prisma, r))
    expect((await prisma.customerOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('IN_PROGRESS')

    const after = await customerReceivingContext(prisma, c.id)
    const row = after.orders.find((o) => o.id === order.id)!
    expect(row.direct.receivings).toBe(1)
    expect(row.direct.receivingNumbers).toEqual([r.receivingNumber])

    // The order workspace lists the goods (a "No merchant order" group) and the shipment made from them.
    const sh = await createShipmentFromReceiving(prisma, r.id, { method: 'SEA', shippingCurrencyId: w.usd, manualRateOverride: true, shippingRatePerKg: '10.00', manualRateOverrideReason: 't', createdById: w.turkey, clientMutationId: uid('s') })
    const ws = await getOrderWorkspace(prisma, order.id, ['shipments:read', 'loads:read', 'deliveries:read'])
    expect(ws.merchantOrders.map((g) => g.merchantOrderNumber)).toEqual(['No merchant order'])
    expect(ws.shipments.map((s) => s.id)).toEqual([sh.id])

    // The goods money of the receiving counts on this order: 100.00 funded by the company, owed by the customer.
    await confirmGoodsPayment(prisma, r.id, { responsibility: 'COMPANY_ADVANCES', createdById: w.owner, canApprove: true })
    const pay = (await computeOrderPayments(prisma, [order.id])).get(order.id)!
    expect(pay.byCurrency.map((l) => [l.code, l.goods])).toEqual([['USD', '100.00']])
  })

  it('refuses another customer’s order and a closed order', async () => {
    const a = await newCustomer()
    const b = await newCustomer()
    const m = await createMerchant(prisma, { name: uid('m'), userId: w.owner })
    const orderOfB = await createCustomerOrder(prisma, { customerId: b.id, userId: w.owner })
    await expect(receive(a.id, m.id, { customerOrderId: orderOfB.id })).rejects.toMatchObject({ code: 'CUSTOMER_ORDER_MISMATCH' })
    const closed = await createCustomerOrder(prisma, { customerId: a.id, userId: w.owner })
    await prisma.customerOrder.update({ where: { id: closed.id }, data: { status: 'CANCELLED' } })
    await expect(receive(a.id, m.id, { customerOrderId: closed.id })).rejects.toMatchObject({ code: 'CUSTOMER_ORDER_CLOSED' })
  })

  it('deletes an order with nothing on it; refuses one with goods or a deposit', async () => {
    const c = await newCustomer()
    const m = await createMerchant(prisma, { name: uid('m'), userId: w.owner })
    const empty = await createCustomerOrder(prisma, { customerId: c.id, userId: w.owner })
    await prisma.merchantOrder.create({ data: { merchantOrderNumber: uid('MO'), customerOrderId: empty.id, customerId: c.id, merchantId: m.id, createdById: w.owner } })
    const res = await app.inject({ method: 'DELETE', url: `/api/customer-orders/${empty.id}`, headers: { authorization: `Bearer ${tok.owner}` } })
    expect(res.statusCode).toBe(200)
    expect(await prisma.customerOrder.findUnique({ where: { id: empty.id } })).toBeNull()
    expect(await prisma.merchantOrder.count({ where: { customerOrderId: empty.id } })).toBe(0)

    const withGoods = await createCustomerOrder(prisma, { customerId: c.id, userId: w.owner })
    await receive(c.id, m.id, { customerOrderId: withGoods.id })
    await expect(deleteCustomerOrder(prisma, withGoods.id, w.owner)).rejects.toMatchObject({ code: 'ORDER_HAS_GOODS' })

    const withDeposit = await createCustomerOrder(prisma, { customerId: c.id, userId: w.owner })
    await recordOrderDeposit(prisma, withDeposit.id, { amount: '20.00', cashboxAccountId: w.cashA, userId: w.owner, clientMutationId: uid('dep') } as never)
    await expect(deleteCustomerOrder(prisma, withDeposit.id, w.owner)).rejects.toMatchObject({ code: 'ORDER_HAS_MONEY' })
  })

  it('numbers parcels per customer and runs on: 3 parcels take #1–#3, the next entry starts at #4', async () => {
    const c = await newCustomer()
    const m = await createMerchant(prisma, { name: uid('m'), userId: w.owner })
    expect((await customerReceivingContext(prisma, c.id)).nextParcelNumber).toBe(1)
    const r1 = await receive(c.id, m.id, { parcels: 3 })
    expect(r1.customerParcelSeq).toBe(1)
    expect((await customerReceivingContext(prisma, c.id)).nextParcelNumber).toBe(4)
    const r2 = await receive(c.id, m.id, { parcels: 2 })
    expect(r2.customerParcelSeq).toBe(4)
    const r3 = await receive(c.id, m.id)
    expect(r3.customerParcelSeq).toBe(6)
    const ctx = await customerReceivingContext(prisma, c.id)
    expect(ctx.goods.find((g) => g.id === r2.id)!.parcelNumbers).toEqual({ from: 4, to: 5 })
    expect(ctx.nextParcelNumber).toBe(7)
  })

  it('a load of many shipments arrives in one go; payment statuses are refreshed after the check-in', async () => {
    const load = await createLoad(prisma, { method: 'SEA', origin: 'a', destination: 'b', createdById: w.turkey, clientMutationId: uid('l') })
    await prisma.load.update({ where: { id: load.id }, data: { depotHandoverRequired: false } })
    const c = await newCustomer()
    const m = await createMerchant(prisma, { name: uid('m'), userId: w.owner })
    const ids: string[] = []
    for (let i = 0; i < 12; i++) {
      const r = await receive(c.id, m.id)
      const s = await createShipmentFromReceiving(prisma, r.id, { method: 'SEA', shippingCurrencyId: w.usd, manualRateOverride: true, shippingRatePerKg: '10.00', manualRateOverrideReason: 't', createdById: w.turkey, clientMutationId: uid('s') })
      ids.push(s.id)
    }
    await assignShipmentsToLoad(prisma, { shipmentIds: ids, loadId: load.id, userId: w.turkey })
    for (const s of ['LOADING', 'ON_THE_WAY'] as const) await updateLoadStatus(prisma, load.id, s, w.turkey)
    const res = await processLoadArrival(prisma, load.id, w.lebanon, uid('arr'))
    expect(res.created).toHaveLength(12)
    // 12 shipments × 10 kg × 10.00 = 1,200.00 charged once each.
    const charged = await prisma.ledgerEntry.aggregate({ where: { referenceType: 'SHIPMENT', referenceId: { in: ids }, type: 'SHIPPING_CHARGE' }, _sum: { debit: true } })
    expect(Number(charged._sum.debit)).toBeCloseTo(1200, 2)
    // Running it again changes nothing.
    const again = await processLoadArrival(prisma, load.id, w.lebanon, uid('arr2'))
    expect(again.idempotent).toBe(true)
    const checks = await runDataChecks(prisma)
    const ours = checks.checks.filter((k) => k.severity === 'ERROR' && k.count > 0 && JSON.stringify(k.examples).includes(TAG))
    expect(ours.map((k) => k.title)).toEqual([])
  }, 120_000)
})
