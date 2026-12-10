/**
 * Operations workflow (3 Dec 2026): transfer fees, additional goods costs, collection instructions (driver sees one
 * amount), driver view without internal costs, depot counts / discrepancies / verification / handover, reassignment
 * reason, weight correction before arrival, money summary by permission, LAND loads and transport reference search.
 * Every money figure is worked out by hand in the comments. Isolated test database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'
import { makeWorld } from './fixtures.js'
import { fundAllCashboxes } from './testFunding.js'
import { assignDriver } from '../services/operations/deliveryService.js'
import { createDriver } from '../services/master/driverService.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
import { recordPayment } from '../services/finance/financeService.js'
import { recordCollection } from '../services/finance/ledger.js'
import { createCustomerOrder, recordOrderDeposit } from '../services/operations/customerOrderService.js'
import { reverseEvent } from '../services/finance/reversalService.js'
import { addGoodsCostAdjustment } from '../services/finance/goodsCostService.js'
import { createLoad } from '../services/operations/shipmentLoadService.js'

const prisma = new PrismaClient()
const TAG = `OPS-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Operations workflow (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  let driverId = ''
  let otherDriverId = ''
  const call = async (role: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: unknown) => {
    const res = await app.inject({ method, url: `/api${url}`, payload: payload as never, headers: { authorization: `Bearer ${tok[role]}` } })
    const body = JSON.parse(res.body || '{}') as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    return { status: res.statusCode, body, code: (body as { error?: { code?: string } }).error?.code }
  }
  const ok = async (role: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: unknown) => {
    const r = await call(role, method, url, payload)
    if (r.status >= 300) throw new Error(`${role} ${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`)
    return r.body
  }
  const expenseFor = (sourceType: string, sourceId: string) => prisma.expense.findFirst({ where: { sourceType, sourceId } })

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    await fundAllCashboxes(prisma)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin', 'finance', 'turkey', 'lebanon', 'driver']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (res.json() as { token: string }).token
    }
    driverId = (await prisma.user.findUniqueOrThrow({ where: { email: 'driver@dev.shiperp.local' } })).driverId!
    otherDriverId = (await createDriver(prisma, { name: uid('drv'), phone: '+96173000009', areaIds: [(await prisma.area.findFirstOrThrow()).id], userId: w.owner })).id
  }, 180_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  // ─── Transfer fees ───────────────────────────────────────────────────────────
  it('transfer fee borne by the customer: customer credited the gross, charged the fee separately; cashbox gets the net; reversal undoes all', async () => {
    const d = await w.readyDelivery() // customer owes 100.00 shipping
    const cash0 = Number(await w.bal(w.cashA))
    // Sent 105.00, the transfer service kept 5.00 (customer bears it): 100 shipping + 5 fee are owed → fully paid, no credit.
    const pay = await recordPayment(prisma, { accountId: d.account.id, amount: '105.00', paymentMethod: 'Money Transfer', cashboxAccountId: w.cashA, appliesTo: 'SHIPPING', transferFee: '5.00', feeBorneBy: 'CUSTOMER', createdById: w.finance, canApprove: true, clientMutationId: uid('pay') })
    expect(await w.bal(d.account.id)).toBe('0.00')
    expect(Number(await w.bal(w.cashA)) - cash0).toBeCloseTo(100, 2)
    const fee = await prisma.ledgerEntry.findFirstOrThrow({ where: { accountId: d.account.id, type: 'ADDITIONAL_FEE', referenceId: pay.id } })
    expect(fee.debit.toFixed(2)).toBe('5.00')
    expect(await expenseFor('PaymentTransferFee', pay.id)).toBeNull() // counted once: as the customer's fee only
    // Retry with the same key records nothing more.
    await recordPayment(prisma, { accountId: d.account.id, amount: '105.00', paymentMethod: 'Money Transfer', cashboxAccountId: w.cashA, appliesTo: 'SHIPPING', transferFee: '5.00', feeBorneBy: 'CUSTOMER', createdById: w.finance, canApprove: true, clientMutationId: pay.clientMutationId! })
    expect(await w.bal(d.account.id)).toBe('0.00')
    await reverseEvent(prisma, { kind: 'LEDGER_ENTRY', id: pay.id, reason: 'Recorded on the wrong customer', actorId: w.admin, actorRole: 'ADMIN' })
    expect(await w.bal(d.account.id)).toBe('100.00')
    expect(Number(await w.bal(w.cashA)) - cash0).toBeCloseTo(0, 2)
  }, 60_000)

  it('transfer fee borne by the company: customer credited the gross, cashbox the net, one non-cash company expense; reversal voids it', async () => {
    const d = await w.readyDelivery()
    const cash0 = Number(await w.bal(w.cashA))
    const pay = await recordPayment(prisma, { accountId: d.account.id, amount: '100.00', paymentMethod: 'Money Transfer', cashboxAccountId: w.cashA, appliesTo: 'SHIPPING', transferFee: '4.00', feeBorneBy: 'COMPANY', createdById: w.finance, canApprove: true })
    expect(await w.bal(d.account.id)).toBe('0.00')
    expect(Number(await w.bal(w.cashA)) - cash0).toBeCloseTo(96, 2)
    const exp = await expenseFor('PaymentTransferFee', pay.id)
    expect([exp?.amount.toFixed(2), exp?.nonCash, exp?.reversedAt]).toEqual(['4.00', true, null])
    expect(await prisma.ledgerEntry.count({ where: { accountId: d.account.id, type: 'ADDITIONAL_FEE' } })).toBe(0)
    await reverseEvent(prisma, { kind: 'LEDGER_ENTRY', id: pay.id, reason: 'Bank returned the transfer', actorId: w.admin, actorRole: 'ADMIN' })
    expect((await expenseFor('PaymentTransferFee', pay.id))?.reversedAt).not.toBeNull()
    expect(await w.bal(d.account.id)).toBe('100.00')
    // Rules: no bearer → refused; fee ≥ amount → refused; no fee on a merchant payment.
    await expect(recordPayment(prisma, { accountId: d.account.id, amount: '10.00', paymentMethod: 'Money Transfer', cashboxAccountId: w.cashA, appliesTo: 'SHIPPING', transferFee: '1.00', createdById: w.finance })).rejects.toMatchObject({ code: 'FEE_BEARER_REQUIRED' })
    await expect(recordPayment(prisma, { accountId: d.account.id, amount: '10.00', paymentMethod: 'Money Transfer', cashboxAccountId: w.cashA, appliesTo: 'SHIPPING', transferFee: '10.00', feeBorneBy: 'COMPANY', createdById: w.finance })).rejects.toMatchObject({ code: 'INVALID_FEE' })
  }, 60_000)

  it('order deposit with a transfer fee (customer / company) and the Admin reversal of each', async () => {
    const d = await w.readyDelivery()
    const order = await createCustomerOrder(prisma, { customerId: d.customer.id, description: uid('order'), goodsCurrencyId: w.usd, userId: w.turkey })
    const cash0 = Number(await w.bal(w.cashB))
    // 50 sent, 2 kept, customer bears it: customer credit 50 − fee 2 → account −100+... start: owes 100; after: 100 − 50 + 2 = 52.
    await recordOrderDeposit(prisma, order.id, { amount: '50.00', userId: w.turkey, cashboxAccountId: w.cashB, clientMutationId: uid('dep'), transferFee: '2.00', feeBorneBy: 'CUSTOMER' })
    expect(await w.bal(d.account.id)).toBe('52.00')
    expect(Number(await w.bal(w.cashB)) - cash0).toBeCloseTo(48, 2)
    // 30 sent, 3 kept by the company: customer 52 − 30 = 22; cashbox +27; company expense 3.
    await recordOrderDeposit(prisma, order.id, { amount: '30.00', userId: w.turkey, cashboxAccountId: w.cashB, clientMutationId: uid('dep'), transferFee: '3.00', feeBorneBy: 'COMPANY' })
    expect(await w.bal(d.account.id)).toBe('22.00')
    expect(Number(await w.bal(w.cashB)) - cash0).toBeCloseTo(75, 2)
    const legs = await prisma.ledgerEntry.findMany({ where: { referenceType: 'MANUAL', referenceId: order.id, type: 'ADVANCE' }, orderBy: { entryNumber: 'asc' } })
    expect(legs.map((l) => l.credit.toFixed(2))).toEqual(['50.00', '30.00'])
    const companyExp = await expenseFor('DepositTransferFee', legs[1].id)
    expect(companyExp?.amount.toFixed(2)).toBe('3.00')
    // Reverse both (Admin only): the customer, the cashbox, the fee and the expense all go back.
    await reverseEvent(prisma, { kind: 'ORDER_DEPOSIT', id: legs[1].id, reason: 'Deposit recorded twice', actorId: w.admin, actorRole: 'ADMIN' })
    expect((await expenseFor('DepositTransferFee', legs[1].id))?.reversedAt).not.toBeNull()
    // Starting from the cash leg (net 48, not 50) still finds the whole deposit.
    const cashLeg = await prisma.ledgerEntry.findFirstOrThrow({ where: { referenceType: 'MANUAL', referenceId: order.id, type: 'COLLECTION', debit: '48.00' } })
    await reverseEvent(prisma, { kind: 'ORDER_DEPOSIT', id: cashLeg.id, reason: 'Transfer was cancelled', actorId: w.admin, actorRole: 'ADMIN' })
    expect(await w.bal(d.account.id)).toBe('100.00')
    expect(Number(await w.bal(w.cashB)) - cash0).toBeCloseTo(0, 2)
    expect((await prisma.customerOrder.findUniqueOrThrow({ where: { id: order.id } })).depositCollected.toFixed(2)).toBe('0.00')
  }, 60_000)

  // ─── Additional goods cost ───────────────────────────────────────────────────
  it('additional goods cost: charged to the customer as goods and owed to the merchant, never to another customer; reversible on its own', async () => {
    const d = await w.readyDelivery()
    await confirmGoodsPayment(prisma, d.receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '1000.00', commissionPercent: '0', createdById: w.owner })
    expect(await w.bal(d.account.id)).toBe('1100.00') // 100 shipping + 1000 goods
    const merchantAcc = await prisma.account.findFirstOrThrow({ where: { type: 'MERCHANT', merchantId: d.merchant.id } })
    expect(await w.bal(merchantAcc.id)).toBe('1000.00')
    const adj = await addGoodsCostAdjustment(prisma, d.receiving.id, { amount: '40.00', reason: 'Final merchant invoice higher', reference: 'INV-77', createdById: w.turkey, clientMutationId: uid('gca') })
    expect(await w.bal(d.account.id)).toBe('1140.00')
    expect(await w.bal(merchantAcc.id)).toBe('1040.00')
    // Retry with the same key: once.
    await addGoodsCostAdjustment(prisma, d.receiving.id, { amount: '40.00', reason: 'Final merchant invoice higher', createdById: w.turkey, clientMutationId: adj.clientMutationId! })
    expect(await w.bal(d.account.id)).toBe('1140.00')
    // Money summary (Finance sees amounts): goods owed 1040, shipping at the door 100.
    const fin = await ok('finance', 'GET', `/customer-money/${d.customer.id}`)
    expect(fin.amountsVisible).toBe(true)
    expect(fin.currencies[0]).toMatchObject({ balance: '1140.00', goodsOwed: '1040.00', shippingAtDoor: '100.00', status: 'OWES' })
    // Turkey (no finance-sensitive right) sees the status only.
    const tr = await ok('turkey', 'GET', `/customer-money/${d.customer.id}`)
    expect(tr.amountsVisible).toBe(false)
    expect(tr.currencies[0]).toEqual({ currencyId: w.usd, currency: 'USD', status: 'OWES', goodsUnpaid: true })
    // Reverse the adjustment alone: the funding stays.
    await reverseEvent(prisma, { kind: 'GOODS_COST_ADJUSTMENT', id: adj.id, reason: 'Merchant corrected the invoice', actorId: w.admin, actorRole: 'ADMIN' })
    expect(await w.bal(d.account.id)).toBe('1100.00')
    expect(await w.bal(merchantAcc.id)).toBe('1000.00')
    expect((await prisma.goodsCostAdjustment.findUniqueOrThrow({ where: { id: adj.id } })).reversedAt).not.toBeNull()
    // A second adjustment stays live; reversing the whole goods funding takes it too, so nothing is left owed.
    const adj2 = await addGoodsCostAdjustment(prisma, d.receiving.id, { amount: '15.00', reason: 'Packing charge', createdById: w.turkey })
    expect(await w.bal(d.account.id)).toBe('1115.00')
    await reverseEvent(prisma, { kind: 'GOODS_FUNDING', id: d.receiving.id, reason: 'Funding recorded on the wrong carton', actorId: w.admin, actorRole: 'ADMIN' })
    expect(await w.bal(d.account.id)).toBe('100.00')
    expect(await w.bal(merchantAcc.id)).toBe('0.00')
    expect((await prisma.goodsCostAdjustment.findUniqueOrThrow({ where: { id: adj2.id } })).reversedAt).not.toBeNull()
    // Not funded by the company → refused.
    const other = await w.readyDelivery()
    await expect(addGoodsCostAdjustment(prisma, other.receiving.id, { amount: '5.00', reason: 'Higher price', createdById: w.turkey })).rejects.toMatchObject({ code: 'GOODS_NOT_FUNDED' })
  }, 90_000)

  // ─── Collection instruction ──────────────────────────────────────────────────
  it('collection instruction: driver sees one amount; FULL must be collected before Delivered; goods money is a goods payment; office payments lower it; never negative', async () => {
    const d = await w.readyDelivery()
    await confirmGoodsPayment(prisma, d.receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '1000.00', commissionPercent: '0', createdById: w.owner })
    await assignDriver(prisma, d.delivery.id, { driverId, userId: w.lebanon })
    // Default (no instruction): the driver is asked the shipping only.
    let mine = (await ok('driver', 'GET', `/deliveries/${d.delivery.id}`))
    expect(mine.driverCard.toCollect).toBe('100.00')
    // The driver never sees internal costs.
    expect(mine.shipment.finalShippingCharge).toBeUndefined()
    expect(JSON.stringify(mine)).not.toContain('goodsValue')
    expect(mine.collection).toBeUndefined()
    // Lebanon dispatch sets FULL; reducing needs the customer-exceptions right (Lebanon has none).
    await ok('lebanon', 'PUT', `/deliveries/${d.delivery.id}/collection-instruction`, { instruction: 'FULL' })
    expect((await call('lebanon', 'PUT', `/deliveries/${d.delivery.id}/collection-instruction`, { instruction: 'NONE_ON_ACCOUNT', reason: 'Trusted customer' })).status).toBe(403)
    expect((await call('driver', 'PUT', `/deliveries/${d.delivery.id}/collection-instruction`, { instruction: 'NONE_ON_ACCOUNT', reason: 'x' })).status).toBe(403)
    mine = await ok('driver', 'GET', `/deliveries/${d.delivery.id}`)
    expect(mine.driverCard).toMatchObject({ toCollect: '1100.00', total: '1100.00', alreadyPaid: '0.00', mustCollect: true })
    // Office view: full breakdown.
    const office = await ok('finance', 'GET', `/deliveries/${d.delivery.id}`)
    expect(office.collection).toMatchObject({ shippingLeft: '100.00', goodsLeft: '1000.00', fullAmount: '1100.00', toCollectNow: '1100.00' })
    // Customer pays 300 goods at the office after assignment: the driver's amount drops to 800.
    await recordPayment(prisma, { accountId: d.account.id, amount: '300.00', paymentMethod: 'Cash', cashboxAccountId: w.cashA, appliesTo: 'GOODS', createdById: w.finance, canApprove: true })
    mine = await ok('driver', 'GET', `/deliveries/${d.delivery.id}`)
    expect(mine.driverCard.toCollect).toBe('800.00')
    // Out for delivery; Delivered is refused until collected.
    expect((await call('driver', 'PATCH', `/deliveries/${d.delivery.id}/status`, { status: 'OUT_FOR_DELIVERY' })).status).toBe(200)
    expect((await call('driver', 'PATCH', `/deliveries/${d.delivery.id}/status`, { status: 'DELIVERED' })).code).toBe('COLLECTION_REQUIRED')
    // The driver collects 800: 100 shipping (COLLECTION) + 700 goods (goods PAYMENT). Nothing extra, nothing twice.
    const col = await recordCollection(prisma, { deliveryId: d.delivery.id, amount: '800.00', paymentMethod: 'Cash', createdById: w.lebanon, actingDriverId: driverId, clientMutationId: uid('col') })
    const posts = await prisma.ledgerEntry.findMany({ where: { referenceType: 'COLLECTION', referenceId: col.id, accountId: d.account.id } })
    expect(posts.map((p) => [p.type, p.appliesTo, p.credit.toFixed(2)]).sort()).toEqual([['COLLECTION', 'SHIPPING', '100.00'], ['PAYMENT', 'GOODS', '700.00']])
    expect(await w.bal(d.account.id)).toBe('0.00')
    mine = await ok('driver', 'GET', `/deliveries/${d.delivery.id}`)
    expect(mine.driverCard.toCollect).toBe('0.00')
    expect((await call('driver', 'PATCH', `/deliveries/${d.delivery.id}/status`, { status: 'DELIVERED' })).status).toBe(200)
    // Collecting again is refused (nothing left; never negative).
    await expect(recordCollection(prisma, { deliveryId: d.delivery.id, amount: '10.00', paymentMethod: 'Cash', createdById: w.lebanon, actingDriverId: driverId })).rejects.toMatchObject({ code: 'DELIVERY_ALREADY_PAID' })
    // Reversing the collection restores both parts.
    await reverseEvent(prisma, { kind: 'COLLECTION', id: col.id, reason: 'Counterfeit notes found', actorId: w.admin, actorRole: 'ADMIN' })
    expect(await w.bal(d.account.id)).toBe('800.00')
    expect((await prisma.delivery.findUniqueOrThrow({ where: { id: d.delivery.id } })).amountCollected.toFixed(2)).toBe('0.00')
  }, 90_000)

  it('special amount and nothing-now instructions: approved by a manager with a reason, capped at the full amount, debt unchanged', async () => {
    const d = await w.readyDelivery()
    await confirmGoodsPayment(prisma, d.receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '1000.00', commissionPercent: '0', createdById: w.owner })
    await assignDriver(prisma, d.delivery.id, { driverId, userId: w.lebanon })
    expect((await call('owner', 'PUT', `/deliveries/${d.delivery.id}/collection-instruction`, { instruction: 'SPECIAL_AMOUNT', amount: '2000.00', reason: 'Agreed' })).code).toBe('ABOVE_FULL_AMOUNT')
    expect((await call('owner', 'PUT', `/deliveries/${d.delivery.id}/collection-instruction`, { instruction: 'SPECIAL_AMOUNT', amount: '300.00' })).code).toBe('REASON_REQUIRED')
    await ok('owner', 'PUT', `/deliveries/${d.delivery.id}/collection-instruction`, { instruction: 'SPECIAL_AMOUNT', amount: '300.00', reason: 'Agreed with the customer' })
    expect((await ok('driver', 'GET', `/deliveries/${d.delivery.id}`)).driverCard).toMatchObject({ toCollect: '300.00', mustCollect: true })
    await ok('owner', 'PUT', `/deliveries/${d.delivery.id}/collection-instruction`, { instruction: 'NONE_ON_ACCOUNT', reason: 'Monthly account customer' })
    const card = (await ok('driver', 'GET', `/deliveries/${d.delivery.id}`)).driverCard
    expect(card).toMatchObject({ toCollect: '0.00', mustCollect: false, instruction: 'NONE_ON_ACCOUNT' })
    expect(await w.bal(d.account.id)).toBe('1100.00') // nothing waived
    const audit = await prisma.auditLog.findFirst({ where: { entityType: 'Delivery', entityId: d.delivery.id, action: 'UPDATE' }, orderBy: { createdAt: 'desc' } })
    expect(JSON.stringify(audit?.afterJson)).toContain('Monthly account customer')
  }, 60_000)

  // ─── Depot, handover, reassignment ───────────────────────────────────────────
  it('depot: counted ≠ verified, discrepancies escalate, missing goods are never handed over, no double handover, reassign needs a reason', async () => {
    const d = await w.readyDelivery() // 1 carton expected
    const loadId = d.load.id
    let depot = await ok('lebanon', 'GET', `/depot/loads/${loadId}`)
    expect(depot.counts).toMatchObject({ expectedParcels: 1, verifiedParcels: 0, remainingParcels: 1 })
    expect(depot.verificationState).toBe('NOT_STARTED')
    await assignDriver(prisma, d.delivery.id, { driverId, userId: w.lebanon })
    // Nothing counted yet → cannot hand over.
    expect((await call('lebanon', 'POST', '/depot/handover', { deliveryIds: [d.delivery.id] })).code).toBe('HANDOVER_BLOCKED')
    // Counted 0 → missing.
    await ok('lebanon', 'POST', `/depot/shipments/${d.shipment.id}/check`, { receivedParcels: 0 })
    depot = await ok('lebanon', 'GET', `/depot/loads/${loadId}`)
    expect(depot.counts).toMatchObject({ verifiedParcels: 0, missingParcels: 1, remainingParcels: 0 })
    expect((await call('lebanon', 'POST', '/depot/handover', { deliveryIds: [d.delivery.id] })).code).toBe('HANDOVER_BLOCKED')
    const issue = await ok('lebanon', 'POST', `/depot/loads/${loadId}/issues`, { kind: 'MISSING', parcels: 1, shipmentId: d.shipment.id, description: 'Carton not on the pallet' })
    expect((await call('lebanon', 'POST', `/depot/loads/${loadId}/complete`)).status).toBeGreaterThanOrEqual(400) // open issue
    // The carton is found: recount, the supervisor resolves, verification completes.
    await ok('lebanon', 'POST', `/depot/shipments/${d.shipment.id}/check`, { receivedParcels: 1 })
    expect((await call('lebanon', 'POST', `/depot/issues/${issue.id}`, { action: 'RESOLVE', resolution: 'Found' })).status).toBe(403)
    // The low count raised its own MISSING issue as well as the one reported by hand: every open issue needs a supervisor.
    const open = await prisma.depotIssue.findMany({ where: { loadId, status: { not: 'RESOLVED' } } })
    expect(open.length).toBe(2)
    for (const i of open) await ok('owner', 'POST', `/depot/issues/${i.id}`, { action: 'RESOLVE', resolution: 'Found behind the pallet' })
    // Depot supervisor rights (owner decision 4 Dec 2026): Lebanon staff count and escalate; the supervisor verifies.
    expect((await call('lebanon', 'POST', `/depot/loads/${loadId}/complete`)).status).toBe(403)
    await ok('owner', 'POST', `/depot/loads/${loadId}/complete`)
    expect((await ok('lebanon', 'GET', `/depot/loads/${loadId}`)).verificationState).toBe('VERIFIED')
    // Start is refused before the handover (the depot is in use on this load).
    expect((await call('driver', 'PATCH', `/deliveries/${d.delivery.id}/status`, { status: 'OUT_FOR_DELIVERY' })).status).toBeGreaterThanOrEqual(400)
    await ok('lebanon', 'POST', '/depot/handover', { deliveryIds: [d.delivery.id] })
    await ok('lebanon', 'POST', '/depot/handover', { deliveryIds: [d.delivery.id] }) // idempotent, no second record
    expect(await prisma.auditLog.count({ where: { entityType: 'Delivery', entityId: d.delivery.id, action: 'HANDOVER' } })).toBe(1)
    // Goods are with this driver: reassigning to another is refused until they are back at the depot.
    await expect(assignDriver(prisma, d.delivery.id, { driverId: otherDriverId, userId: w.lebanon, reason: 'Closer route' })).rejects.toMatchObject({ code: 'GOODS_WITH_OTHER_DRIVER' })
    await ok('lebanon', 'POST', `/depot/deliveries/${d.delivery.id}/return`, { reason: 'Driver car broke down' })
    await expect(assignDriver(prisma, d.delivery.id, { driverId: otherDriverId, userId: w.lebanon })).rejects.toMatchObject({ code: 'REASSIGN_REASON_REQUIRED' })
    await assignDriver(prisma, d.delivery.id, { driverId: otherDriverId, userId: w.lebanon, reason: 'Driver car broke down' })
    const row = await prisma.delivery.findUniqueOrThrow({ where: { id: d.delivery.id } })
    expect([row.driverId, row.goodsHandedOverAt]).toEqual([otherDriverId, null])
    // No money moved by any of this.
    expect(await w.bal(d.account.id)).toBe('100.00')
  }, 90_000)

  it('driver recommendations assist only (ranked with reasons); planning keeps a planned date and reason in the audit', async () => {
    const d = await w.readyDelivery()
    const rec = await ok('lebanon', 'POST', '/deliveries/recommend-drivers', { deliveryIds: [d.delivery.id] })
    expect(rec.drivers.length).toBeGreaterThan(0)
    expect(rec.drivers[0].reasons.length).toBeGreaterThan(0)
    const res = await ok('lebanon', 'POST', '/deliveries/bulk-plan-driver', { deliveryIds: [d.delivery.id], driverId: otherDriverId, plannedDeliveryDate: '2026-12-10', reason: 'Route east' })
    expect(res.data[0].plannedDriverId).toBe(otherDriverId)
    const row = await prisma.delivery.findUniqueOrThrow({ where: { id: d.delivery.id } })
    expect([row.deliveryStatus, row.driverId, row.plannedDeliveryDate?.toISOString().slice(0, 10)]).toEqual(['READY', null, '2026-12-10'])
  }, 60_000)

  // ─── Weight correction, LAND, search ─────────────────────────────────────────
  it('weight correction re-prices before arrival only; LAND loads and transport references are searchable', async () => {
    const s = await w.newShipment() // on a load marked Arrived but not checked in: no charge posted yet
    const fixed = await ok('turkey', 'POST', `/shipment-weight/${s.shipment.id}`, { weightKg: '12', reason: 'Re-weighed at the airport' })
    expect(Number(fixed.finalShippingCharge)).toBe(120)
    expect((await call('turkey', 'POST', `/shipment-weight/${s.shipment.id}`, { weightKg: '13', reason: '' })).code).toBe('REASON_REQUIRED')
    const d = await w.readyDelivery()
    expect((await call('turkey', 'POST', `/shipment-weight/${d.shipment.id}`, { weightKg: '12', reason: 'Too late' })).code).toBe('WEIGHT_LOCKED')

    const ref = `CMR-${Date.now()}`
    const land = await createLoad(prisma, { method: 'LAND', origin: 'Istanbul', destination: 'Beirut', createdById: w.turkey, clientMutationId: uid('land') })
    expect(land.loadNumber.startsWith('LAND-')).toBe(true)
    await ok('turkey', 'PATCH', `/load-transport/${land.id}`, { carrierName: 'Road Co', transportReference: ref })
    expect((await call('turkey', 'PATCH', `/load-arrival-details/${land.id}`, { arrivalLocation: 'Beirut depot' })).status).toBe(403)
    expect((await call('lebanon', 'PATCH', `/load-arrival-details/${land.id}`, { arrivalLocation: 'Beirut depot' })).code).toBe('LOAD_NOT_ARRIVED')
    const found = await ok('owner', 'GET', `/search?q=${encodeURIComponent(ref)}`)
    expect(JSON.stringify(found)).toContain(land.loadNumber)
  }, 60_000)

  // ─── Owner decisions 4 Dec 2026 ──────────────────────────────────────────────
  it('every new load needs a depot handover before dispatch; depot supervisor rights can be granted to a depot lead', async () => {
    // A load created by the application requires the handover; an older load (flag false) keeps its rules.
    const fresh = await createLoad(prisma, { method: 'AIR', origin: 'Istanbul', destination: 'Beirut', createdById: w.turkey, clientMutationId: uid('newload') })
    expect(fresh.depotHandoverRequired).toBe(true)
    const d = await w.readyDelivery()
    expect((await prisma.load.findUniqueOrThrow({ where: { id: d.load.id } })).depotHandoverRequired).toBe(false)
    await prisma.load.update({ where: { id: d.load.id }, data: { depotHandoverRequired: true } }) // as if created from this release on
    await assignDriver(prisma, d.delivery.id, { driverId, userId: w.lebanon }) // pre-assignment stays allowed
    // Nothing counted yet: the driver cannot start, and the goods cannot be handed over.
    expect((await call('driver', 'PATCH', `/deliveries/${d.delivery.id}/status`, { status: 'OUT_FOR_DELIVERY' })).status).toBeGreaterThanOrEqual(400)
    expect((await call('lebanon', 'POST', '/depot/handover', { deliveryIds: [d.delivery.id] })).code).toBe('HANDOVER_BLOCKED')
    await ok('lebanon', 'POST', `/depot/shipments/${d.shipment.id}/check`, { receivedParcels: 1 })
    await ok('lebanon', 'POST', '/depot/handover', { deliveryIds: [d.delivery.id] })
    await ok('driver', 'PATCH', `/deliveries/${d.delivery.id}/status`, { status: 'OUT_FOR_DELIVERY' })
    // Depot supervisor rights: Lebanon staff cannot verify or resolve until the Admin grants them.
    const issue = await ok('lebanon', 'POST', `/depot/loads/${d.load.id}/issues`, { kind: 'DAMAGED', parcels: 1, shipmentId: d.shipment.id, description: 'Corner crushed' })
    expect((await call('lebanon', 'POST', `/depot/issues/${issue.id}`, { action: 'RESOLVE', resolution: 'Customer accepted' })).code).toBe('FORBIDDEN')
    expect((await call('lebanon', 'POST', `/depot/loads/${d.load.id}/complete`)).status).toBe(403)
    const lead = await prisma.user.findUniqueOrThrow({ where: { email: 'lebanon@dev.shiperp.local' } })
    await prisma.user.update({ where: { id: lead.id }, data: { permissionGrants: { set: [...new Set([...lead.permissionGrants, 'depot:verify', 'depot:resolve'])] } } })
    try {
      await ok('lebanon', 'POST', `/depot/issues/${issue.id}`, { action: 'RESOLVE', resolution: 'Customer accepted the box' })
      await ok('lebanon', 'POST', `/depot/loads/${d.load.id}/complete`)
      expect((await prisma.load.findUniqueOrThrow({ where: { id: d.load.id } })).verifiedAt).not.toBeNull()
    } finally {
      await prisma.user.update({ where: { id: lead.id }, data: { permissionGrants: { set: lead.permissionGrants } } })
    }
  }, 60_000)
})
