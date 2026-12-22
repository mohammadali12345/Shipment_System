/**
 * Depot customer card, carton checklist, and the driver's money and work (22 Dec 2026). Isolated test database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
import { assignShipmentsToLoad, createLoad } from '../services/operations/shipmentLoadService.js'
import { updateLoadStatus } from '../services/operations/loadService.js'
import { assignDriver } from '../services/operations/deliveryService.js'
import { recordCollection } from '../services/finance/ledger.js'
import { recordPayment } from '../services/finance/financeService.js'
import { reverseEvent } from '../services/finance/reversalService.js'
import { recordHandover } from '../services/finance/driverFinance.js'
import { getDriverDetail, listDrivers } from '../services/master/driverService.js'
import { makeWorld } from './fixtures.js'
import { TEST_PASSWORD } from './testPassword.js'

const prisma = new PrismaClient()
const TAG = `DDM-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH'

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Depot customers and driver money (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  let driverId = ''
  const tok: Record<string, string> = {}
  const call = async (role: string, method: Method, url: string, payload?: unknown) => {
    const res = await app.inject({ method, url: `/api${url}`, payload: payload as never, headers: { authorization: `Bearer ${tok[role]}` } })
    const body = JSON.parse(res.body || '{}') as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    return { status: res.statusCode, body, raw: res.body, code: (body as { error?: { code?: string } }).error?.code }
  }
  const ok = async (role: string, method: Method, url: string, payload?: unknown) => {
    const r = await call(role, method, url, payload)
    if (r.status >= 300) throw new Error(`${role} ${method} ${url} -> ${r.status} ${r.raw.slice(0, 400)}`)
    return r.body
  }
  const funded = async () => {
    const d = await w.readyDelivery()
    await confirmGoodsPayment(prisma, d.receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '1000.00', commissionPercent: '0', createdById: w.owner })
    await assignDriver(prisma, d.delivery.id, { driverId, userId: w.lebanon })
    return d
  }
  const money = () => ok('driver', 'GET', '/drivers/me/money/history?limit=2000')
  const usd = (list: Array<{ code: string; amount: string }>) => Number(list.find((x) => x.code === 'USD')?.amount ?? 0)

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'finance', 'turkey', 'lebanon', 'driver']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (res.json() as { token: string }).token
    }
    driverId = (await prisma.user.findUniqueOrThrow({ where: { email: 'driver@dev.shiperp.local' } })).driverId!
  }, 180_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  it('a customer with two shipments is listed once, with all cartons, the total weight and the balance', async () => {
    const d = await w.readyDelivery(3)
    const receiving = await createReceiving(prisma, {
      customerId: d.customer.id, merchantId: d.merchant.id, goodsTypeId: w.goodsType, description: 'y', parcels: 2, pieces: 1,
      weightKg: '4.500', goodsInvoiceValue: '50.00', goodsCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('r'),
    })
    const second = await createShipmentFromReceiving(prisma, receiving.id, { method: 'SEA', shippingCurrencyId: w.usd, manualRateOverride: true, shippingRatePerKg: '10.00', manualRateOverrideReason: 't', createdById: w.turkey, clientMutationId: uid('s') })
    const load = await createLoad(prisma, { method: 'SEA', origin: 'a', destination: 'b', createdById: w.turkey, clientMutationId: uid('l') })
    await assignShipmentsToLoad(prisma, { shipmentIds: [second.id], loadId: load.id, userId: w.turkey })
    for (const s of ['LOADING', 'ON_THE_WAY'] as const) await updateLoadStatus(prisma, load.id, s, w.turkey)

    const res = await call('lebanon', 'GET', `/depot/customers?q=${encodeURIComponent(d.customer.code)}`)
    const mine = res.body.data.filter((r: { customer: { id: string } }) => r.customer.id === d.customer.id)
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ parcels: 5, weightKg: '14.500', balances: [{ currency: 'USD', balance: await w.bal(d.account.id) }] })
    expect(mine[0].shipments).toHaveLength(2)
    // One shipment found by its number still shows everything of that customer.
    const byNumber = await ok('lebanon', 'GET', `/depot/customers?q=${second.shipmentNumber}`)
    expect(byNumber.data[0].shipments).toHaveLength(2)
    const one = await ok('lebanon', 'GET', `/depot/customers?customerId=${d.customer.id}`)
    expect(one.data.map((r: { customer: { id: string } }) => r.customer.id)).toEqual([d.customer.id])
    // The balance is the only customer money figure the depot gains.
    expect(res.raw).not.toMatch(/"(goodsValue|goodsInvoiceValue|goodsFundedAmount|goodsCommissionAmount|creditLimit)":"/)
    expect((await call('driver', 'GET', '/depot/customers')).status).toBe(403)
  }, 90_000)

  it('the checklist keeps exactly which cartons were ticked, and refuses wrong numbers', async () => {
    const d = await w.readyDelivery(4)
    const url = `/depot/shipments/${d.shipment.id}/check`
    const row = async () => (await ok('lebanon', 'GET', `/depot/customers?customerId=${d.customer.id}`)).data[0].shipments[0]
    const { from } = (await row()).cartons as { from: number }
    expect((await call('lebanon', 'POST', url, { receivedParcels: 2, cartons: [from] })).code).toBe('INVALID_COUNT')
    expect((await call('lebanon', 'POST', url, { receivedParcels: 1, cartons: [from + 9] })).code).toBe('INVALID_COUNT')
    await ok('lebanon', 'POST', url, { receivedParcels: 3, cartons: [from + 3, from, from + 1] })
    expect((await row()).depotCheck).toMatchObject({ status: 'PARTIAL', receivedParcels: 3, receivedCartons: [from, from + 1, from + 3] })
    expect(await prisma.depotIssue.count({ where: { shipmentId: d.shipment.id, kind: 'MISSING', parcels: 1 } })).toBe(1)
    // Typing only a number still works and clears the old ticks.
    await ok('lebanon', 'POST', url, { receivedParcels: 4 })
    expect((await row()).depotCheck).toMatchObject({ status: 'RECEIVED', receivedCartons: [] })
  }, 90_000)

  it('a count made offline is dated when it was made, is safe to send twice, and never replaces a newer count', async () => {
    const d = await w.readyDelivery(2)
    const url = `/depot/shipments/${d.shipment.id}/check`
    const at = new Date(Date.now() - 60_000).toISOString()
    await ok('lebanon', 'POST', url, { receivedParcels: 2, countedAt: at })
    await ok('lebanon', 'POST', url, { receivedParcels: 2, countedAt: at })
    expect((await prisma.depotCheck.findUniqueOrThrow({ where: { shipmentId: d.shipment.id } })).checkedAt.toISOString()).toBe(at)
    await ok('lebanon', 'POST', url, { receivedParcels: 2 })
    expect((await call('lebanon', 'POST', url, { receivedParcels: 0, countedAt: at })).code).toBe('COUNTED_SINCE')
    expect((await prisma.depotCheck.findUniqueOrThrow({ where: { shipmentId: d.shipment.id } })).receivedParcels).toBe(2)
    // A device clock in the future is not believed.
    await ok('lebanon', 'POST', url, { receivedParcels: 2, countedAt: new Date(Date.now() + 86_400_000).toISOString() })
    expect((await prisma.depotCheck.findUniqueOrThrow({ where: { shipmentId: d.shipment.id } })).checkedAt.getTime()).toBeLessThanOrEqual(Date.now())
  }, 90_000)

  it('driver card: goods money collected at the door stays visible, and a cancelled job asks for nothing', async () => {
    const d = await funded()
    const card = async () => (await ok('driver', 'GET', `/deliveries/${d.delivery.id}`)).driverCard
    // Before the office decides: the driver sees that the goods are unpaid, but is asked for the shipping only.
    expect(await card()).toMatchObject({ toCollect: '100.00', shippingLeft: '100.00', goodsLeft: '1000.00', goodsAsked: false })
    await ok('lebanon', 'PUT', `/deliveries/${d.delivery.id}/collection-instruction`, { instruction: 'FULL' })
    expect(await card()).toMatchObject({ total: '1100.00', alreadyPaid: '0.00', toCollect: '1100.00', collected: '0.00' })
    // Shipping and goods together, without having to call the goods money an advance.
    await recordCollection(prisma, { deliveryId: d.delivery.id, amount: '700.00', paymentMethod: 'Cash', createdById: w.lebanon, actingDriverId: driverId })
    expect(await card()).toMatchObject({ total: '1100.00', alreadyPaid: '700.00', toCollect: '400.00', collected: '700.00', shipping: '100.00', shippingLeft: '0.00', goodsPaid: '600.00', goodsLeft: '400.00', goodsAsked: true })
    await recordCollection(prisma, { deliveryId: d.delivery.id, amount: '400.00', paymentMethod: 'Cash', createdById: w.lebanon, actingDriverId: driverId })
    expect(await card()).toMatchObject({ total: '1100.00', alreadyPaid: '1100.00', toCollect: '0.00', collected: '1100.00' })
    // Finance sees what every payment was for and who holds it.
    const detail = await ok('finance', 'GET', `/deliveries/${d.delivery.id}`)
    expect(detail.collections.map((c: Record<string, unknown>) => [c.amount, c.forShipping, c.forGoods, (c.receivedInto as { kind: string }).kind]).sort()).toEqual([['400', '0.00', '400.00', 'DRIVER'], ['700', '100.00', '600.00', 'DRIVER']])

    const gone = await funded()
    await ok('lebanon', 'PUT', `/deliveries/${gone.delivery.id}/collection-instruction`, { instruction: 'FULL' })
    await ok('lebanon', 'PATCH', `/deliveries/${gone.delivery.id}/status`, { status: 'CANCELLED', reason: 'Customer refused' })
    expect((await ok('driver', 'GET', `/deliveries/${gone.delivery.id}`)).driverCard).toMatchObject({ total: '0.00', alreadyPaid: '0.00', toCollect: '0.00', mustCollect: false })
  }, 120_000)

  it('customer money: a payment goes to goods and shipping, the rest stays in the balance, the same on every list', async () => {
    const d = await funded()
    const order = await prisma.customerOrder.create({ data: { orderNumber: uid('CO'), customerId: d.customer.id, description: 'Two boxes', createdById: w.turkey } })
    await prisma.receiving.update({ where: { id: d.receiving.id }, data: { customerOrderId: order.id } })
    const rowOf = async (role: string) => (await ok(role, 'GET', `/customer-money/${d.customer.id}`)).currencies[0]
    expect(await rowOf('turkey')).toMatchObject({ balance: '1100.00', goodsOwed: '1000.00', shippingAtDoor: '100.00', goodsPaid: '0.00', shippingPaid: '0.00', unusedCredit: '0.00' })
    await recordPayment(prisma, { accountId: d.account.id, amount: '1250.00', paymentMethod: 'Cash', cashboxAccountId: w.cashA, createdById: w.finance, canApprove: true, allowCredit: true, appliesTo: 'GOODS' })
    const paid = { balance: '-150.00', goodsOwed: '0.00', shippingAtDoor: '0.00', goodsPaid: '1000.00', shippingPaid: '100.00', unusedCredit: '150.00', status: 'IN_CREDIT' }
    const fin = await rowOf('finance')
    expect(fin).toMatchObject(paid)
    expect(await rowOf('turkey')).toEqual(fin)
    // Lebanon sees the balance, never what goods not yet confirmed cost. A driver sees nothing of it.
    expect(await rowOf('lebanon')).toMatchObject({ ...paid, goodsToConfirm: null })
    expect((await call('driver', 'GET', `/customer-money/${d.customer.id}`)).status).toBe(403)
    // Without opening anything: the customer list and the order list.
    for (const role of ['owner', 'turkey']) {
      const c = (await ok(role, 'GET', `/customers?search=${encodeURIComponent(d.customer.code)}`)).data.find((x: { id: string }) => x.id === d.customer.id)
      expect(c.money[0]).toMatchObject(paid)
      expect(c.orders).toEqual({ total: 1, open: 1 })
      const o = (await ok(role, 'GET', `/customer-orders?search=${encodeURIComponent(order.orderNumber)}`)).data[0]
      expect(o.goods).toMatchObject({ entries: 1, cartons: 1, toWeigh: 0 })
      expect(o.payment.byCurrency[0]).toMatchObject({ charged: '1100.00', paid: '1100.00', remaining: '0.00' })
      expect(o.customerMoney[0]).toMatchObject(paid)
    }
  }, 120_000)

  it('driver history: collections, handovers and earnings add up; reversed money is shown but not counted', async () => {
    const before = (await money()).totals
    const d = await funded()
    await prisma.delivery.update({ where: { id: d.delivery.id }, data: { driverEarningAmount: '5.00' } })
    await ok('lebanon', 'PUT', `/deliveries/${d.delivery.id}/collection-instruction`, { instruction: 'FULL' })
    expect(usd((await money()).totals.toCollect) - usd(before.toCollect)).toBeCloseTo(1100)
    const bad = await recordCollection(prisma, { deliveryId: d.delivery.id, amount: '50.00', paymentMethod: 'Cash', createdById: w.lebanon, actingDriverId: driverId })
    await reverseEvent(prisma, { kind: 'COLLECTION', id: bad.id, reason: 'Typed by mistake', actorId: w.admin, actorRole: 'ADMIN' })
    await recordCollection(prisma, { deliveryId: d.delivery.id, amount: '1100.00', paymentMethod: 'Cash', createdById: w.lebanon, actingDriverId: driverId })
    await ok('driver', 'PATCH', `/deliveries/${d.delivery.id}/status`, { status: 'OUT_FOR_DELIVERY' })
    await ok('driver', 'PATCH', `/deliveries/${d.delivery.id}/status`, { status: 'DELIVERED' })
    await recordHandover(prisma, { driverId, cashboxAccountId: w.cashA, amountReceived: '200.00', createdById: w.finance, canApplyDeductions: true })

    const res = await call('driver', 'GET', '/drivers/me/money/history?limit=2000')
    const after = res.body.totals
    expect(usd(after.collected) - usd(before.collected)).toBeCloseTo(1100)
    expect(usd(after.collectedToday) - usd(before.collectedToday)).toBeCloseTo(1100)
    expect(usd(after.handedOver) - usd(before.handedOver)).toBeCloseTo(200)
    expect(usd(after.earned) - usd(before.earned)).toBeCloseTo(5)
    expect(usd(after.toCollect)).toBeCloseTo(usd(before.toCollect))
    const mine = res.body.data.filter((e: { deliveryId?: string }) => e.deliveryId === d.delivery.id)
    expect(mine.map((e: { kind: string; amount: string; reversed: boolean }) => [e.kind, e.amount, e.reversed]).sort()).toEqual([['COLLECTION', '1100.00', false], ['COLLECTION', '50.00', true], ['EARNING', '5.00', false]])
    expect(mine[0].customer.code).toBe(d.customer.code)
    expect(mine.find((e: { amount: string }) => e.amount === '1100.00')).toMatchObject({ forShipping: '100.00', forGoods: '1000.00', advance: '0.00' })
    // Never the goods cost, and only his own money.
    expect(res.raw).not.toContain('goodsValue')
    expect((await call('driver', 'GET', `/drivers/${driverId}/money/history`)).status).toBe(403)
    expect((await call('turkey', 'GET', `/drivers/${driverId}/money/history`)).status).toBe(403)
    expect((await ok('finance', 'GET', `/drivers/${driverId}/money/history?limit=1`)).hasMore).toBe(true)

    // The office's driver pages give the same totals.
    const detail = await getDriverDetail(prisma, driverId)
    expect(usd(detail.summary.collectedByCurrency)).toBeCloseTo(usd(after.collected))
    expect(usd(detail.summary.toCollectByCurrency)).toBeCloseTo(usd(after.toCollect))
    const list = await listDrivers(prisma, { page: 1, pageSize: 500, skip: 0, take: 500 })
    expect(usd(list.data.find((x) => x.id === driverId)!.stats.toCollectByCurrency)).toBeCloseTo(usd(after.toCollect) + usd(after.leftAfterDelivery))
  }, 120_000)

  it('driver work: To do and Done are complete lists, and Finance has every delivery', async () => {
    const count = async (role: string, queue: string) => (await ok(role, 'GET', `/deliveries?queue=${queue}&pageSize=1`)).pagination.total as number
    const all = await prisma.delivery.count({ where: { driverId } })
    expect((await count('driver', 'todo')) + (await count('driver', 'done'))).toBe(all)
    expect(await count('finance', 'all')).toBe(await prisma.delivery.count())
    const queues = (await ok('finance', 'GET', '/work/summary?area=finance')).queues as Array<{ key: string; count: number }>
    expect(queues.find((q) => q.key === 'all-deliveries')?.count).toBe(await prisma.delivery.count())
  }, 60_000)
})
