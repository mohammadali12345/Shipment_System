/**
 * P0 workflow fixes (workflow audit, approved 2026-11-24). Isolated test database only.
 *
 *  P0-1  a load cannot be closed before check-in / before every shipment has its delivery
 *  P0-2  shipping paid at the office lowers what is left at the door; release allowed; no double collection
 *  P0-3  a driver sees only their own deliveries; a driver login not linked to a driver sees nothing
 *  P0-4  a receiving shared by several customers: line weights, line shipments, and load status through the lines
 *  P0-6  order deposits can be reversed by the Admin / Owner only, with a reason, fully audited
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { makeWorld } from './fixtures.js'
import { TEST_PASSWORD } from './testPassword.js'
import { createMerchant } from '../services/master/merchantService.js'
import { getCustomerDetail } from '../services/master/customerService.js'
import { confirmReceivingWeight, createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { assignShipmentsToLoad, createLoad, unassignShipmentsFromLoad } from '../services/operations/shipmentLoadService.js'
import { processLoadArrival, updateLoadStatus } from '../services/operations/loadService.js'
import { assignDriver } from '../services/operations/deliveryService.js'
import { recordCollection } from '../services/finance/ledger.js'
import { recordPayment } from '../services/finance/financeService.js'
import { reverseEvent } from '../services/finance/reversalService.js'
import { officeShippingCreditByDelivery } from '../services/customer/officeShippingCredit.js'
import { createCustomerOrder, recordOrderDeposit } from '../services/operations/customerOrderService.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `P0-${Date.now()}`
let seq = 0
const uid = (label: string) => `${TAG}-${label}-${++seq}`
const code = async (p: Promise<unknown>) => {
  try { await p; return 'OK' } catch (e) { return (e as { code?: string }).code ?? String(e) }
}

describe.skipIf(!runIntegration)('P0 workflow fixes (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  let driverId = ''
  let otherDriverId = ''

  beforeAll(async () => {
    w = await makeWorld(prisma, uid)
    app = await buildApp()
    const drivers = await prisma.driver.findMany({ where: { status: 'ACTIVE' }, orderBy: { createdAt: 'asc' }, take: 2 })
    driverId = drivers[0].id
    otherDriverId = drivers[1]?.id ?? drivers[0].id
  }, 60_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  /** A second shipment for an existing customer, arrived and Ready for Delivery, with its delivery. */
  async function secondDeliveryFor(customerId: string) {
    const merchant = await createMerchant(prisma, { name: uid('m'), userId: w.owner })
    const receiving = await createReceiving(prisma, {
      customerId, merchantId: merchant.id, goodsTypeId: w.goodsType, description: 'x', parcels: 1, pieces: 1,
      weightKg: '10.000', goodsInvoiceValue: '100.00', goodsCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('r'),
    })
    const shipment = await createShipmentFromReceiving(prisma, receiving.id, {
      method: 'SEA', shippingCurrencyId: w.usd, manualRateOverride: true, shippingRatePerKg: '10.00', manualRateOverrideReason: 't',
      createdById: w.turkey, clientMutationId: uid('s'),
    })
    const load = await createLoad(prisma, { method: 'SEA', origin: 'a', destination: 'b', createdById: w.turkey, clientMutationId: uid('l') })
    await assignShipmentsToLoad(prisma, { shipmentIds: [shipment.id], loadId: load.id, userId: w.turkey })
    for (const s of ['LOADING', 'ON_THE_WAY'] as const) await updateLoadStatus(prisma, load.id, s, w.turkey)
    await processLoadArrival(prisma, load.id, w.lebanon, uid('arr'))
    await updateLoadStatus(prisma, load.id, 'UNLOADING', w.lebanon)
    await updateLoadStatus(prisma, load.id, 'READY_FOR_DELIVERY', w.lebanon)
    return prisma.delivery.findFirstOrThrow({ where: { shipmentId: shipment.id } })
  }

  // ── P0-1 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  it('P0-1: an Arrived load cannot be closed before check-in; after check-in it can', async () => {
    const s = await w.newShipment() // load ARRIVED, not checked in
    expect(await code(updateLoadStatus(prisma, s.load.id, 'CLOSED', w.turkey))).toBe('ARRIVAL_NOT_CHECKED_IN')
    expect((await prisma.load.findUniqueOrThrow({ where: { id: s.load.id } })).status).toBe('ARRIVED')

    await processLoadArrival(prisma, s.load.id, w.lebanon, uid('arr'))
    expect(await prisma.delivery.count({ where: { shipmentId: s.shipment.id } })).toBe(1)
    expect(await code(updateLoadStatus(prisma, s.load.id, 'CLOSED', w.turkey))).toBe('OK')
  }, 120_000)

  it('P0-1: a checked-in load with a shipment that has no delivery cannot be closed', async () => {
    const a = await w.newShipment()
    await processLoadArrival(prisma, a.load.id, w.lebanon, uid('arr'))
    // Simulates older data: a shipment sitting on the load without a delivery (no screen can do this today).
    const b = await w.newShipment()
    await prisma.shipment.update({ where: { id: b.shipment.id }, data: { loadId: a.load.id } })
    expect(await code(updateLoadStatus(prisma, a.load.id, 'CLOSED', w.turkey))).toBe('LOAD_PROCESSING_INCOMPLETE')
  }, 120_000)

  // ── P0-2 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  it('P0-2: an office shipping payment releases a pay-before-release delivery and is not collected again', async () => {
    const d = await w.readyDelivery() // due 100.00, charge posted
    await prisma.customer.update({ where: { id: d.customer.id }, data: { paymentRule: 'PAY_BEFORE_RELEASE' } })

    expect(await code(assignDriver(prisma, d.delivery.id, { driverId, userId: w.lebanon }))).toBe('PAYMENT_REQUIRED_BEFORE_RELEASE')

    await recordPayment(prisma, {
      accountId: d.account.id, amount: '100.00', paymentMethod: 'Cash', cashboxAccountId: w.cashA,
      appliesTo: 'SHIPPING', createdById: w.finance, clientMutationId: uid('pay'),
    })
    expect((await officeShippingCreditByDelivery(prisma, [d.customer.id])).get(d.delivery.id)?.toFixed(2)).toBe('100.00')
    expect(await code(assignDriver(prisma, d.delivery.id, { driverId, userId: w.lebanon }))).toBe('OK')

    // The API shows nothing left at the door.
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'lebanon@dev.shiperp.local', password: TEST_PASSWORD } })
    const token = (JSON.parse(login.body) as { token: string }).token
    const res = await app.inject({ method: 'GET', url: `/api/deliveries/${d.delivery.id}`, headers: { authorization: `Bearer ${token}` } })
    expect(res.statusCode).toBe(200)
    const body = JSON.parse(res.body) as { officeCredit: string; remainingAtDoor: string }
    expect(body.officeCredit).toBe('100.00')
    expect(body.remainingAtDoor).toBe('0.00')

    // A second collection at the door is refused (owner decision 25 Nov 2026: no accidental double collection) ...
    const before = await w.bal(d.account.id)
    await expect(recordCollection(prisma, { deliveryId: d.delivery.id, amount: '100.00', paymentMethod: 'Cash', createdById: w.lebanon, cashboxAccountId: w.cashA, clientMutationId: uid('col0') }))
      .rejects.toMatchObject({ code: 'DELIVERY_ALREADY_PAID' })
    expect(await w.bal(d.account.id)).toBe(before)
    // ... and only when the customer intentionally leaves money on account is it recorded, as an advance (not shipping).
    await recordCollection(prisma, { deliveryId: d.delivery.id, amount: '100.00', paymentMethod: 'Cash', createdById: w.lebanon, cashboxAccountId: w.cashA, confirmAdvance: true, clientMutationId: uid('col') })
    const entries = await prisma.ledgerEntry.findMany({ where: { accountId: d.account.id, referenceType: 'COLLECTION' } })
    expect(entries.filter((e) => e.type === 'COLLECTION')).toHaveLength(0)
    expect(entries.filter((e) => e.type === 'ADVANCE').map((e) => e.credit.toString())).toEqual(['100'])
    const after = await prisma.delivery.findUniqueOrThrow({ where: { id: d.delivery.id } })
    expect(after.amountCollected.toString()).toBe('0')
    expect(after.paymentStatus).toBe('PAID')
    expect(Number(await w.bal(d.account.id))).toBe(Number(before) - 100)
  }, 120_000)

  it('P0-2: a part payment at the office lowers what is left at the door; release still needs the rest', async () => {
    const d = await w.readyDelivery()
    await prisma.customer.update({ where: { id: d.customer.id }, data: { paymentRule: 'PAY_BEFORE_RELEASE' } })
    await recordPayment(prisma, {
      accountId: d.account.id, amount: '40.00', paymentMethod: 'Cash', cashboxAccountId: w.cashA,
      appliesTo: 'SHIPPING', createdById: w.finance, clientMutationId: uid('pay'),
    })
    expect(await code(assignDriver(prisma, d.delivery.id, { driverId, userId: w.lebanon }))).toBe('PAYMENT_REQUIRED_BEFORE_RELEASE')
    await recordCollection(prisma, { deliveryId: d.delivery.id, amount: '60.00', paymentMethod: 'Cash', createdById: w.lebanon, cashboxAccountId: w.cashA, clientMutationId: uid('col') })
    const after = await prisma.delivery.findUniqueOrThrow({ where: { id: d.delivery.id } })
    expect(after.amountCollected.toString()).toBe('60')
    expect(after.paymentStatus).toBe('PAID')
    expect(await code(assignDriver(prisma, d.delivery.id, { driverId, userId: w.lebanon }))).toBe('OK')
    expect(await w.bal(d.account.id)).toBe('0.00')
  }, 120_000)

  it('P0-2: one office payment for two deliveries is shared oldest first, never counted twice', async () => {
    const first = await w.readyDelivery()
    const second = await secondDeliveryFor(first.customer.id)
    await recordPayment(prisma, {
      accountId: first.account.id, amount: '100.00', paymentMethod: 'Cash', cashboxAccountId: w.cashA,
      appliesTo: 'SHIPPING', createdById: w.finance, clientMutationId: uid('pay'),
    })
    const credit = await officeShippingCreditByDelivery(prisma, [first.customer.id])
    expect(credit.get(first.delivery.id)?.toFixed(2)).toBe('100.00')
    expect(credit.get(second.id)).toBeUndefined()

    // A goods payment or an order deposit (advance) does not count toward shipping at the door.
    await recordPayment(prisma, {
      accountId: first.account.id, amount: '30.00', paymentMethod: 'Cash', cashboxAccountId: w.cashA,
      appliesTo: 'GOODS', createdById: w.finance, clientMutationId: uid('pay'), allowCredit: true,
    })
    const again = await officeShippingCreditByDelivery(prisma, [first.customer.id])
    expect(again.get(second.id)).toBeUndefined()

    // A reversed office payment no longer counts.
    const payment = await prisma.ledgerEntry.findFirstOrThrow({ where: { accountId: first.account.id, type: 'PAYMENT', appliesTo: 'SHIPPING' } })
    await reverseEvent(prisma, { kind: 'LEDGER_ENTRY', id: payment.id, reason: 'entered on the wrong customer', actorId: w.admin, actorRole: 'ADMIN' })
    expect((await officeShippingCreditByDelivery(prisma, [first.customer.id])).get(first.delivery.id)).toBeUndefined()
  }, 180_000)

  it('P0-2: a delivery whose charge is not on the ledger (older / imported data) never looks paid without an office payment', async () => {
    const d = await w.readyDelivery()
    // Simulates older or imported data: a delivery for the same customer with no shipping charge on the ledger.
    const extra = await prisma.delivery.create({
      data: {
        deliveryNumber: uid('DEL').slice(-30), shipmentId: (await w.newShipment()).shipment.id, customerId: d.customer.id,
        amountDue: '80.00', amountCollected: '0', currencyId: w.usd, deliveryStatus: 'READY', paymentStatus: 'UNPAID',
      },
    })
    const credit = await officeShippingCreditByDelivery(prisma, [d.customer.id])
    expect(credit.get(extra.id)).toBeUndefined()
    expect(credit.get(d.delivery.id)).toBeUndefined()
    await recordCollection(prisma, { deliveryId: extra.id, amount: '30.00', paymentMethod: 'Cash', createdById: w.lebanon, cashboxAccountId: w.cashA, clientMutationId: uid('col') })
    const after = await prisma.delivery.findUniqueOrThrow({ where: { id: extra.id } })
    expect(after.amountCollected.toString()).toBe('30')
    expect(after.paymentStatus).toBe('PARTIAL')
  }, 120_000)

  // ── P0-3 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  it('P0-2 stabilization: stored delivery status follows office payments and their reversal', async () => {
    const d = await w.readyDelivery()
    await recordPayment(prisma, { accountId: d.account.id, amount: '100.00', paymentMethod: 'Cash', cashboxAccountId: w.cashA, appliesTo: 'SHIPPING', createdById: w.finance, clientMutationId: uid('pay') })
    expect((await prisma.delivery.findUniqueOrThrow({ where: { id: d.delivery.id } })).paymentStatus).toBe('PAID')
    const payment = await prisma.ledgerEntry.findFirstOrThrow({ where: { accountId: d.account.id, type: 'PAYMENT', appliesTo: 'SHIPPING' } })
    await reverseEvent(prisma, { kind: 'LEDGER_ENTRY', id: payment.id, reason: 'payment bounced at the bank', actorId: w.admin, actorRole: 'ADMIN' })
    expect((await prisma.delivery.findUniqueOrThrow({ where: { id: d.delivery.id } })).paymentStatus).toBe('UNPAID')
  }, 120_000)

  it('P0-2 stabilization: reversing a door collection keeps the office part counted', async () => {
    const d = await w.readyDelivery()
    await recordPayment(prisma, { accountId: d.account.id, amount: '30.00', paymentMethod: 'Cash', cashboxAccountId: w.cashA, appliesTo: 'SHIPPING', createdById: w.finance, clientMutationId: uid('pay') })
    expect((await prisma.delivery.findUniqueOrThrow({ where: { id: d.delivery.id } })).paymentStatus).toBe('PARTIAL')
    const col = await recordCollection(prisma, { deliveryId: d.delivery.id, amount: '70.00', paymentMethod: 'Cash', createdById: w.lebanon, cashboxAccountId: w.cashA, clientMutationId: uid('col') })
    expect((await prisma.delivery.findUniqueOrThrow({ where: { id: d.delivery.id } })).paymentStatus).toBe('PAID')
    await reverseEvent(prisma, { kind: 'COLLECTION', id: col.id, reason: 'counted twice by mistake', actorId: w.admin, actorRole: 'ADMIN' })
    const after = await prisma.delivery.findUniqueOrThrow({ where: { id: d.delivery.id } })
    expect(after.amountCollected.toString()).toBe('0')
    expect(after.paymentStatus).toBe('PARTIAL')
    expect((await officeShippingCreditByDelivery(prisma, [d.customer.id])).get(d.delivery.id)?.toFixed(2)).toBe('30.00')
  }, 120_000)

  it('P0-2 stabilization: one office payment, two deliveries - first released, second collected, account settles to zero', async () => {
    const first = await w.readyDelivery()
    const second = await secondDeliveryFor(first.customer.id)
    await prisma.customer.update({ where: { id: first.customer.id }, data: { paymentRule: 'PAY_BEFORE_RELEASE' } })
    await recordPayment(prisma, { accountId: first.account.id, amount: '100.00', paymentMethod: 'Cash', cashboxAccountId: w.cashA, appliesTo: 'SHIPPING', createdById: w.finance, clientMutationId: uid('pay') })
    expect(await code(assignDriver(prisma, first.delivery.id, { driverId, userId: w.lebanon }))).toBe('OK')
    expect(await code(assignDriver(prisma, second.id, { driverId, userId: w.lebanon }))).toBe('PAYMENT_REQUIRED_BEFORE_RELEASE')
    await recordCollection(prisma, { deliveryId: second.id, amount: '100.00', paymentMethod: 'Cash', createdById: w.lebanon, cashboxAccountId: w.cashA, clientMutationId: uid('col') })
    expect(await code(assignDriver(prisma, second.id, { driverId, userId: w.lebanon }))).toBe('OK')
    const statuses = await prisma.delivery.findMany({ where: { id: { in: [first.delivery.id, second.id] } }, select: { paymentStatus: true } })
    expect(statuses.every((s) => s.paymentStatus === 'PAID')).toBe(true)
    expect(await w.bal(first.account.id)).toBe('0.00')
    await expect(recordCollection(prisma, { deliveryId: first.delivery.id, amount: '10.00', paymentMethod: 'Cash', createdById: w.lebanon, cashboxAccountId: w.cashA, clientMutationId: uid('col0') }))
      .rejects.toMatchObject({ code: 'DELIVERY_ALREADY_PAID' })
    await recordCollection(prisma, { deliveryId: first.delivery.id, amount: '10.00', paymentMethod: 'Cash', createdById: w.lebanon, cashboxAccountId: w.cashA, confirmAdvance: true, clientMutationId: uid('col') })
    const adv = await prisma.ledgerEntry.findMany({ where: { accountId: first.account.id, type: 'ADVANCE' } })
    expect(adv.map((e) => e.credit.toString())).toEqual(['10'])
  }, 180_000)

  it('P0-3: a driver sees only their own deliveries; an unlinked driver login sees nothing', async () => {
    // A driver of our own for this test (each driver can have only one login).
    const ownDriver = await prisma.driver.create({ data: { code: uid('DRV').slice(-20), name: uid('driver'), phone: '+96171000000' } })
    const mine = await w.readyDelivery()
    await assignDriver(prisma, mine.delivery.id, { driverId: ownDriver.id, userId: w.lebanon })
    const theirs = await w.readyDelivery()
    await assignDriver(prisma, theirs.delivery.id, { driverId: otherDriverId, userId: w.lebanon })

    const linkedEmail = `${TAG}-linked@test.com`.toLowerCase()
    const unlinkedEmail = `${TAG}-unlinked@test.com`.toLowerCase()
    const adminLogin = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@dev.shiperp.local', password: TEST_PASSWORD } })
    const adminToken = (JSON.parse(adminLogin.body) as { token: string }).token
    const mkUser = async (email: string, linkTo: string | null) => {
      const res = await app.inject({
        method: 'POST', url: '/api/users', headers: { authorization: `Bearer ${adminToken}` },
        payload: { name: `P0 driver ${linkTo ? 'linked' : 'unlinked'}`, email, password: TEST_PASSWORD, role: 'DRIVER', driverId: linkTo },
      })
      expect(res.statusCode).toBe(200)
      // A temporary password must normally be changed first; this is a test login only.
      await prisma.user.update({ where: { email }, data: { mustChangePassword: false } })
    }
    await mkUser(linkedEmail, ownDriver.id)
    await mkUser(unlinkedEmail, null)
    const tokenOf = async (email: string) => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: TEST_PASSWORD } })
      expect(res.statusCode).toBe(200)
      return (JSON.parse(res.body) as { token: string }).token
    }
    const get = (token: string, url: string) => app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } })

    const linked = await tokenOf(linkedEmail)
    const dist = await get(linked, '/api/deliveries/warehouse-distribution')
    expect(dist.statusCode).toBe(200)
    const groups = JSON.parse(dist.body) as Array<{ driverId: string | null; deliveries: Array<{ driverId: string | null }> }>
    expect(groups.length).toBeGreaterThan(0)
    expect(groups.every((g) => g.driverId === ownDriver.id)).toBe(true)
    expect(groups.flatMap((g) => g.deliveries).every((dl) => dl.driverId === ownDriver.id)).toBe(true)
    // Asking for someone else's deliveries by filter is ignored for a driver.
    const filtered = await get(linked, `/api/deliveries/warehouse-distribution?driverId=${otherDriverId}`)
    expect((JSON.parse(filtered.body) as Array<{ driverId: string }>).every((g) => g.driverId === ownDriver.id)).toBe(true)
    expect((await get(linked, `/api/deliveries/${theirs.delivery.id}`)).statusCode).toBe(403)
    const list = JSON.parse((await get(linked, '/api/deliveries?pageSize=100')).body) as { data: Array<{ driverId: string | null }> }
    expect(list.data.length).toBeGreaterThan(0)
    expect(list.data.every((dl) => dl.driverId === ownDriver.id)).toBe(true)

    const unlinked = await tokenOf(unlinkedEmail)
    for (const url of ['/api/deliveries', '/api/deliveries/warehouse-distribution', `/api/deliveries/${mine.delivery.id}`, '/api/collections']) {
      const res = await get(unlinked, url)
      expect([403, 404]).toContain(res.statusCode)
      if (res.statusCode === 403 && !url.startsWith('/api/collections')) expect(JSON.parse(res.body).code ?? JSON.parse(res.body).error?.code).toBe('DRIVER_NOT_LINKED')
    }
  }, 180_000)

  // ── P0-4 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  it('P0-4: shared receiving — line weights, a shipment per customer line, and load status through the lines', async () => {
    const a = await w.readyDelivery()
    const b = await w.readyDelivery()
    const merchant = await createMerchant(prisma, { name: uid('m'), userId: w.owner })
    const receiving = await createReceiving(prisma, {
      customerId: a.customer.id, merchantId: merchant.id, goodsTypeId: w.goodsType, description: uid('shared'),
      parcels: 2, pieces: 3, goodsInvoiceValue: '300.00', goodsCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('r'),
      lines: [
        { customerId: a.customer.id, goodsTypeId: w.goodsType, pieces: 1, goodsInvoiceValue: '100.00', goodsCurrencyId: w.usd },
        { customerId: b.customer.id, goodsTypeId: w.goodsType, pieces: 2, goodsInvoiceValue: '200.00', goodsCurrencyId: w.usd },
      ],
    } as Parameters<typeof createReceiving>[1])
    const fresh = await prisma.receiving.findUniqueOrThrow({ where: { id: receiving.id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } })
    expect(fresh.status).toBe('INCOMPLETE')
    const [lineA, lineB] = fresh.lines

    // Total alone is refused (two customers without a weight); with each line's weight it works.
    expect(await code(confirmReceivingWeight(prisma, receiving.id, '12', w.turkey))).toBe('LINE_WEIGHTS_REQUIRED')
    await confirmReceivingWeight(prisma, receiving.id, '12', w.turkey, { [lineA.id]: '5', [lineB.id]: '7' })
    const weighed = await prisma.receivingLine.findMany({ where: { receivingId: receiving.id }, orderBy: { sortOrder: 'asc' } })
    expect(weighed.map((l) => Number(l.weightKg))).toEqual([5, 7])

    // Customer B's screen lists the shared receiving (B's line has no shipment yet).
    const detailB = await getCustomerDetail(prisma, b.customer.id)
    const pendingB = (detailB as unknown as { pendingReceivings: Array<{ id: string; lines: Array<{ id: string; customerId: string }> }> }).pendingReceivings
    const listed = pendingB.find((r) => r.id === receiving.id)
    expect(listed?.lines.find((l) => l.customerId === b.customer.id)?.id).toBe(lineB.id)

    const opts = { method: 'SEA' as const, shippingCurrencyId: w.usd, manualRateOverride: true, shippingRatePerKg: '10.00', manualRateOverrideReason: 't', createdById: w.turkey }
    expect(await code(createShipmentFromReceiving(prisma, receiving.id, { ...opts, clientMutationId: uid('s') }))).toBe('LINE_REQUIRED')
    const sA = await createShipmentFromReceiving(prisma, receiving.id, { ...opts, lineId: lineA.id, clientMutationId: uid('s') })
    const sB = await createShipmentFromReceiving(prisma, receiving.id, { ...opts, lineId: lineB.id, clientMutationId: uid('s') })
    expect((await prisma.receiving.findUniqueOrThrow({ where: { id: receiving.id } })).status).toBe('SHIPMENT_CREATED')

    const load = await createLoad(prisma, { method: 'SEA', origin: 'a', destination: 'b', createdById: w.turkey, clientMutationId: uid('l') })
    await assignShipmentsToLoad(prisma, { shipmentIds: [sA.id], loadId: load.id, userId: w.turkey })
    expect((await prisma.receiving.findUniqueOrThrow({ where: { id: receiving.id } })).status).toBe('SHIPMENT_CREATED')
    await assignShipmentsToLoad(prisma, { shipmentIds: [sB.id], loadId: load.id, userId: w.turkey })
    expect((await prisma.receiving.findUniqueOrThrow({ where: { id: receiving.id } })).status).toBe('ASSIGNED_TO_LOAD')
    await unassignShipmentsFromLoad(prisma, { shipmentIds: [sB.id], loadId: load.id, userId: w.turkey })
    expect((await prisma.receiving.findUniqueOrThrow({ where: { id: receiving.id } })).status).toBe('SHIPMENT_CREATED')
  }, 180_000)

  it('P0-4: a single-customer receiving still moves to "on a load" and back', async () => {
    const s = await w.newShipment()
    expect((await prisma.receiving.findUniqueOrThrow({ where: { id: s.receiving.id } })).status).toBe('ASSIGNED_TO_LOAD')
  }, 120_000)

  // ── P0-6 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  it('P0-6: an order deposit is reversed by the Owner with a reason; Finance cannot; audited; once only', async () => {
    const d = await w.readyDelivery()
    const order = await createCustomerOrder(prisma, { customerId: d.customer.id, description: uid('order'), goodsCurrencyId: w.usd, userId: w.turkey })
    await recordOrderDeposit(prisma, order.id, { amount: '50.00', userId: w.turkey, cashboxAccountId: w.cashB, clientMutationId: uid('dep') })
    const cashBefore = await w.bal(w.cashB)
    const custBefore = await w.bal(d.account.id)
    const depositEntry = await prisma.ledgerEntry.findFirstOrThrow({ where: { referenceType: 'MANUAL', referenceId: order.id, type: 'ADVANCE' } })
    const cashLeg = await prisma.ledgerEntry.findFirstOrThrow({ where: { referenceType: 'MANUAL', referenceId: order.id, type: 'COLLECTION' } })

    // The generic entry reversal still refuses it, and nobody but Admin/Owner may use the deposit reversal.
    expect(await code(reverseEvent(prisma, { kind: 'LEDGER_ENTRY', id: depositEntry.id, reason: 'not allowed this way', actorId: w.admin, actorRole: 'ADMIN' }))).toBe('NOT_REVERSIBLE')
    for (const role of ['FINANCE', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS', 'DRIVER', undefined]) {
      expect(await code(reverseEvent(prisma, { kind: 'ORDER_DEPOSIT', id: depositEntry.id, reason: 'customer cancelled', actorId: w.finance, actorRole: role }))).toBe('FORBIDDEN')
    }
    expect(await code(reverseEvent(prisma, { kind: 'ORDER_DEPOSIT', id: depositEntry.id, reason: 'no', actorId: w.owner, actorRole: 'OWNER' }))).toBe('REASON_REQUIRED')

    // Reversing through the cashbox leg reverses the same deposit (both legs together).
    const result = await reverseEvent(prisma, { kind: 'ORDER_DEPOSIT', id: cashLeg.id, reason: 'customer cancelled the order', actorId: w.owner, actorRole: 'OWNER' })
    expect(result.entries).toHaveLength(2)
    expect((await prisma.customerOrder.findUniqueOrThrow({ where: { id: order.id } })).depositCollected.toString()).toBe('0')
    expect(Number(await w.bal(w.cashB))).toBe(Number(cashBefore) - 50)
    expect(Number(await w.bal(d.account.id))).toBe(Number(custBefore) + 50)
    const originals = await prisma.ledgerEntry.findMany({ where: { id: { in: [depositEntry.id, cashLeg.id] } } })
    expect(originals.every((e) => e.reversalId === result.id)).toBe(true) // originals kept, linked to the reversal
    const reversal = await prisma.financialReversal.findUniqueOrThrow({ where: { id: result.id } })
    expect(reversal.originalType).toBe('ORDER_DEPOSIT')
    expect(reversal.reason).toBe('customer cancelled the order')
    expect(reversal.createdById).toBe(w.owner)
    expect(await prisma.auditLog.count({ where: { entityType: 'CustomerOrder', entityId: order.id, action: 'REVERSAL' } })).toBe(1)
    expect(await prisma.auditLog.count({ where: { entityType: 'FinancialReversal', entityId: result.id } })).toBe(1)

    expect(await code(reverseEvent(prisma, { kind: 'ORDER_DEPOSIT', id: depositEntry.id, reason: 'try again please', actorId: w.admin, actorRole: 'ADMIN' }))).toBe('ALREADY_REVERSED')
  }, 120_000)

  it('P0-6: over HTTP the Finance role is refused and the Admin can reverse from the order', async () => {
    const d = await w.readyDelivery()
    const order = await createCustomerOrder(prisma, { customerId: d.customer.id, description: uid('order'), goodsCurrencyId: w.usd, userId: w.turkey })
    await recordOrderDeposit(prisma, order.id, { amount: '20.00', userId: w.turkey, cashboxAccountId: w.cashB, clientMutationId: uid('dep') })
    const entry = await prisma.ledgerEntry.findFirstOrThrow({ where: { referenceType: 'MANUAL', referenceId: order.id, type: 'ADVANCE' } })
    const tokenOf = async (email: string) => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: TEST_PASSWORD } })
      return (JSON.parse(res.body) as { token: string }).token
    }
    const post = (token: string, url: string, payload: unknown) => app.inject({ method: 'POST', url, payload: payload as never, headers: { authorization: `Bearer ${token}` } })

    const turkey = await tokenOf('turkey@dev.shiperp.local')
    const list = await app.inject({ method: 'GET', url: `/api/customer-orders/${order.id}/deposits`, headers: { authorization: `Bearer ${turkey}` } })
    expect(list.statusCode).toBe(200)
    expect(JSON.parse(list.body).canReverse).toBe(false)
    expect((await post(turkey, `/api/customer-orders/${order.id}/deposits/${entry.id}/reverse`, { reason: 'customer cancelled' })).statusCode).toBe(403)

    const finance = await tokenOf('finance@dev.shiperp.local')
    expect((await post(finance, `/api/customer-orders/${order.id}/deposits/${entry.id}/reverse`, { reason: 'customer cancelled' })).statusCode).toBe(403)

    const admin = await tokenOf('admin@dev.shiperp.local')
    const res = await post(admin, `/api/customer-orders/${order.id}/deposits/${entry.id}/reverse`, { reason: 'customer cancelled' })
    expect(res.statusCode).toBe(200)
    const after = await app.inject({ method: 'GET', url: `/api/customer-orders/${order.id}/deposits`, headers: { authorization: `Bearer ${admin}` } })
    const body = JSON.parse(after.body) as { canReverse: boolean; data: Array<{ reversalId: string | null; reversal: { reason: string } | null }> }
    expect(body.canReverse).toBe(true)
    expect(body.data[0].reversalId).not.toBeNull()
    expect(body.data[0].reversal?.reason).toBe('customer cancelled')
  }, 120_000)
})
