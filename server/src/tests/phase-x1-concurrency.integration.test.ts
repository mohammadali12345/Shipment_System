/**
 * Phase 1: simultaneous requests must never double-post money.
 * These are the two failures reproduced in the production-readiness audit (collections, goods
 * confirmation) plus the other money-writing paths. Isolated database only (guarded by globalSetup).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { createCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { createDriver } from '../services/master/driverService.js'
import { createEmployee } from '../services/master/employeeService.js'
import { createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { createLoad, assignShipmentsToLoad } from '../services/operations/shipmentLoadService.js'
import { processLoadArrival, updateLoadStatus } from '../services/operations/loadService.js'
import { assignDriver, updateDeliveryStatus } from '../services/operations/deliveryService.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
import { getAccountBalance, recordCollection } from '../services/finance/ledger.js'
import { createTransfer, recordAdvance, recordPayment, recordRepayment } from '../services/finance/financeService.js'
import { fundAllCashboxes } from './testFunding.js'

const prisma = new PrismaClient()
const TAG = `PHASE-X1-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe('Phase 1: simultaneous money requests (isolated database)', () => {
  let owner = '', turkey = '', lebanon = '', usd = '', goodsType = '', cashA = '', cashB = ''

  beforeAll(async () => {
    owner = (await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })).id
    await fundAllCashboxes(prisma)
    turkey = (await prisma.user.findUniqueOrThrow({ where: { email: 'turkey@dev.shiperp.local' } })).id
    lebanon = (await prisma.user.findUniqueOrThrow({ where: { email: 'lebanon@dev.shiperp.local' } })).id
    const c = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    usd = c.id
    goodsType = (await prisma.goodsType.findFirstOrThrow()).id
    const boxes = await prisma.account.findMany({ where: { type: 'INTERNAL', currencyId: c.id }, orderBy: { createdAt: 'asc' } })
    cashA = boxes.find((b) => /lebanon/i.test(b.label ?? ''))!.id
    cashB = boxes.find((b) => /turkey/i.test(b.label ?? ''))!.id
  })
  afterAll(async () => { await prisma.$disconnect() })

  const bal = async (id: string) => (await getAccountBalance(prisma, id)).balance.toFixed(2)

  async function newShipment(goods = '1000.00') {
    const customer = await createCustomer(prisma, { name: uid('c'), phone: '+96170000000', seaShippingRatePerKg: '10.00', canManageRules: true, userId: owner, clientMutationId: uid('cm') })
    const merchant = await createMerchant(prisma, { name: uid('m'), userId: owner })
    const receiving = await createReceiving(prisma, {
      customerId: customer.id, merchantId: merchant.id, goodsTypeId: goodsType, description: 'x', parcels: 1, pieces: 1,
      weightKg: '10.000', goodsInvoiceValue: goods, goodsCurrencyId: usd, createdById: turkey, clientMutationId: uid('r'),
    })
    const shipment = await createShipmentFromReceiving(prisma, receiving.id, {
      method: 'SEA', shippingCurrencyId: usd, manualRateOverride: true, shippingRatePerKg: '10.00', manualRateOverrideReason: 't',
      createdById: turkey, clientMutationId: uid('s'),
    })
    const load = await createLoad(prisma, { method: 'SEA', origin: 'a', destination: 'b', createdById: turkey, clientMutationId: uid('l') })
    await prisma.load.update({ where: { id: load.id }, data: { depotHandoverRequired: false } }) // a pre-4-Dec-2026 load: no mandatory depot handover (rule tested in operations-workflow)
    await assignShipmentsToLoad(prisma, { shipmentIds: [shipment.id], loadId: load.id, userId: turkey })
    for (const s of ['LOADING', 'ON_THE_WAY', 'ARRIVED'] as const) await updateLoadStatus(prisma, load.id, s, turkey)
    return { customer, merchant, receiving, shipment, load }
  }

  /** A shipment that has arrived and is Ready for Delivery: one delivery due 100.00. */
  async function readyDelivery() {
    const s = await newShipment()
    await processLoadArrival(prisma, s.load.id, lebanon, uid('arr'))
    await updateLoadStatus(prisma, s.load.id, 'UNLOADING', lebanon)
    await updateLoadStatus(prisma, s.load.id, 'READY_FOR_DELIVERY', lebanon)
    const delivery = await prisma.delivery.findFirstOrThrow({ where: { shipmentId: s.shipment.id } })
    const account = await prisma.account.findFirstOrThrow({ where: { customerId: s.customer.id } })
    return { ...s, delivery, account }
  }

  // These race tests send intentional overpayments, so they confirm the extra as an advance (owner decision 25 Nov
  // 2026: an unconfirmed extra is refused — see the test right after the first one).
  const collect = (deliveryId: string, amount: string, key?: string, confirmAdvance = true) =>
    recordCollection(prisma, { deliveryId, amount, paymentMethod: 'CASH', cashboxAccountId: cashA, createdById: lebanon, clientMutationId: key ?? uid('col'), confirmAdvance })

  it('two simultaneous unconfirmed collections that together exceed the amount due: only what is due is accepted', async () => {
    const { delivery, account } = await readyDelivery()
    const results = await Promise.allSettled([collect(delivery.id, '80.00', undefined, false), collect(delivery.id, '80.00', undefined, false)])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const refusedCodes = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map((r) => (r.reason as { code?: string }).code)
    expect(refusedCodes).toEqual(['COLLECTION_EXCEEDS_DUE'])
    const after = await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })
    expect(after.amountCollected.toString()).toBe('80')
    expect(await prisma.ledgerEntry.count({ where: { accountId: account.id, type: 'ADVANCE' } })).toBe(0)
  })

  it('two simultaneous collections that together exceed the amount due: both accepted, excess goes as ADVANCE', async () => {
    const { delivery, account } = await readyDelivery()
    const results = await Promise.allSettled([collect(delivery.id, '80.00'), collect(delivery.id, '80.00')])
    // Both collections succeed; second is serialised by the row lock and runs after the first
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2)
    const d = await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })
    // amountCollected is capped at amountDue; excess from second collection goes as ADVANCE
    expect(d.amountCollected.toFixed(2)).toBe('100.00')
    expect(await prisma.collection.count({ where: { deliveryId: delivery.id } })).toBe(2)
    // Customer account has ADVANCE credit for the $60 overpayment (80+80=160 collected, 100 = due, 60 excess)
    const advEntries = await prisma.ledgerEntry.findMany({ where: { accountId: account.id, type: 'ADVANCE' } })
    expect(advEntries.length).toBeGreaterThan(0)
  })

  it('ten simultaneous collections of 30.00 on 100.00 due: all accepted, delivery capped at due, excess as ADVANCE', async () => {
    const { delivery, account } = await readyDelivery()
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => collect(delivery.id, '30.00')))
    // All 10 collections succeed; excess beyond amountDue goes as ADVANCE
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(10)
    const d = await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })
    expect(d.amountCollected.toFixed(2)).toBe('100.00')
    // 10 × 30 = 300 total collected; 100 applied to delivery, 200 as ADVANCE
    const sum = await prisma.collection.aggregate({ where: { deliveryId: delivery.id }, _sum: { amount: true } })
    expect(sum._sum.amount!.toFixed(2)).toBe('300.00')
    const advEntries = await prisma.ledgerEntry.findMany({ where: { accountId: account.id, type: 'ADVANCE' } })
    expect(advEntries.length).toBeGreaterThan(0)
  })

  it('the same collection request sent twice at once is recorded once and both callers get the same record', async () => {
    const { delivery } = await readyDelivery()
    const key = uid('same-key')
    const [a, b] = await Promise.all([collect(delivery.id, '40.00', key), collect(delivery.id, '40.00', key)])
    expect(a.id).toBe(b.id)
    expect(await prisma.collection.count({ where: { deliveryId: delivery.id } })).toBe(1)
    const d = await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })
    expect(d.amountCollected.toFixed(2)).toBe('40.00')
  })

  it('stress: many deliveries collected from by many parallel requests at once, no deadlock, every total consistent', async () => {
    const deliveries = [] as Array<Awaited<ReturnType<typeof readyDelivery>>>
    for (let i = 0; i < 6; i += 1) deliveries.push(await readyDelivery())
    const jobs = deliveries.flatMap((d) => Array.from({ length: 5 }, () => collect(d.delivery.id, '40.00')))
    const results = await Promise.allSettled(jobs)
    // All requests succeed; excess beyond amountDue goes as ADVANCE
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0)
    for (const d of deliveries) {
      const row = await prisma.delivery.findUniqueOrThrow({ where: { id: d.delivery.id } })
      const sum = await prisma.collection.aggregate({ where: { deliveryId: d.delivery.id }, _sum: { amount: true } })
      // amountCollected capped at amountDue (100); 5×40=200 total collected, 100 excess as ADVANCE
      expect(row.amountCollected.toFixed(2)).toBe('100.00')
      expect(sum._sum.amount!.toFixed(2)).toBe('200.00')
    }
  // 6 deliveries × 5 parallel requests = 30 concurrent DB ops — needs more than the global 5s default
  }, 20_000)

  it('two simultaneous goods confirmations: posted once, the second is refused (audit bug B)', async () => {
    const { receiving, customer, merchant } = await newShipment('1000.00')
    const results = await Promise.allSettled([
      confirmGoodsPayment(prisma, receiving.id, { responsibility: 'COMPANY_ADVANCES', createdById: owner }),
      confirmGoodsPayment(prisma, receiving.id, { responsibility: 'COMPANY_ADVANCES', createdById: owner }),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ code: 'GOODS_ALREADY_POSTED' })
    const cust = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
    const merch = await prisma.account.findFirstOrThrow({ where: { merchantId: merchant.id } })
    expect(await bal(cust.id)).toBe('1000.00')
    expect(await bal(merch.id)).toBe('1000.00')
    expect(await prisma.ledgerEntry.count({ where: { accountId: cust.id, type: 'GOODS_CHARGE' } })).toBe(1)
  })

  it('five simultaneous funded confirmations with commission: one debt, one commission', async () => {
    const { receiving, customer } = await newShipment('2000.00')
    const results = await Promise.allSettled(Array.from({ length: 5 }, () =>
      confirmGoodsPayment(prisma, receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '1000.00', commissionPercent: '1', createdById: owner })))
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const cust = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
    expect(await bal(cust.id)).toBe('1010.00')
    expect(await prisma.ledgerEntry.count({ where: { accountId: cust.id, type: 'COMMISSION' } })).toBe(1)
  })

  it('two simultaneous arrival check-ins: one set of charges and deliveries, both callers get an answer', async () => {
    const { shipment, load, customer } = await newShipment()
    const results = await Promise.allSettled([processLoadArrival(prisma, load.id, lebanon, uid('a1')), processLoadArrival(prisma, load.id, lebanon, uid('a2'))])
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true)
    const idempotent = results.map((r) => (r as PromiseFulfilledResult<{ idempotent: boolean }>).value.idempotent)
    expect(idempotent.filter(Boolean)).toHaveLength(1)
    const acct = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
    expect(await prisma.ledgerEntry.count({ where: { accountId: acct.id, type: 'SHIPPING_CHARGE' } })).toBe(1)
    expect(await prisma.delivery.count({ where: { shipmentId: shipment.id } })).toBe(1)
  })

  it('marking a delivery Delivered twice at once posts the driver earning once', async () => {
    const { delivery } = await readyDelivery()
    const driver = await createDriver(prisma, { name: uid('drv'), phone: '+96173000000', areaIds: [(await prisma.area.findFirstOrThrow()).id], defaultDeliveryEarning: '7.00', userId: owner })
    await assignDriver(prisma, delivery.id, { driverId: driver.id, userId: lebanon })
    await updateDeliveryStatus(prisma, delivery.id, { status: 'OUT_FOR_DELIVERY', userId: lebanon })
    const results = await Promise.allSettled([
      updateDeliveryStatus(prisma, delivery.id, { status: 'DELIVERED', userId: lebanon }),
      updateDeliveryStatus(prisma, delivery.id, { status: 'DELIVERED', userId: lebanon }),
    ])
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true)
    expect(await prisma.expense.count({ where: { driverId: driver.id, category: 'DRIVER_COST' } })).toBe(1)
    expect(await prisma.ledgerEntry.count({ where: { referenceType: 'DELIVERY', referenceId: delivery.id, type: 'DRIVER_EARNING' } })).toBe(1)
  })

  it('repayments that together exceed the advance: the total repaid never exceeds what was lent', async () => {
    const emp = await createEmployee(prisma, { name: uid('emp'), phone: '+96171000000', roleTitle: 'Clerk', userId: owner })
    const empAccount = await prisma.account.findFirstOrThrow({ where: { employeeId: emp.id } })
    // fund a cashbox so the advance can be paid out
    const payer = await createCustomer(prisma, { name: uid('payer'), phone: '+96170000001', userId: owner, clientMutationId: uid('pm') })
    const payerAcct = (await prisma.account.findFirst({ where: { customerId: payer.id } })) ?? (await prisma.account.create({ data: { type: 'CUSTOMER', customerId: payer.id, currencyId: usd } }))
    await recordPayment(prisma, { accountId: payerAcct.id, amount: '500.00', paymentMethod: 'CASH', cashboxAccountId: cashA, appliesTo: 'SHIPPING', allowCredit: true, createdById: owner, clientMutationId: uid('fund') })
    await recordAdvance(prisma, { employeeAccountId: empAccount.id, amount: '100.00', description: 'advance', cashboxAccountId: cashA, createdById: owner, clientMutationId: uid('adv') })
    const results = await Promise.allSettled(Array.from({ length: 3 }, () =>
      recordRepayment(prisma, { employeeAccountId: empAccount.id, amount: '60.00', description: 'back', cashboxAccountId: cashA, createdById: owner, clientMutationId: uid('rep') })))
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(Number(await bal(empAccount.id))).toBeGreaterThanOrEqual(0)
    expect(await bal(empAccount.id)).toBe('40.00')
  })

  it('two simultaneous receivings with the same bag number: only one succeeds', async () => {
    const bagNumber = `BAG-${uid('bag')}`
    const customer = await createCustomer(prisma, { name: uid('c'), phone: '+96170000000', seaShippingRatePerKg: '10.00', canManageRules: true, userId: owner, clientMutationId: uid('cm') })
    const merchant = await createMerchant(prisma, { name: uid('m'), userId: owner })
    const makeReceiving = () => createReceiving(prisma, {
      customerId: customer.id, merchantId: merchant.id, goodsTypeId: goodsType, description: 'x', parcels: 1, pieces: 1,
      weightKg: '10.000', goodsInvoiceValue: '500.00', goodsCurrencyId: usd, createdById: turkey,
      clientMutationId: uid('r'), packageBagNumber: bagNumber,
    })
    const results = await Promise.allSettled([makeReceiving(), makeReceiving()])
    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[]
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(rejected[0].reason).toMatchObject({ code: 'DUPLICATE_BAG_NUMBER' })
    expect(await prisma.receiving.count({ where: { packageBagNumber: bagNumber } })).toBe(1)
  })

  it('bag number race across customers: five at once → one receiving, four clear refusals, no stray audit rows', async () => {
    const bagNumber = `BAG-${uid('bag5')}`
    const merchant = await createMerchant(prisma, { name: uid('m5'), userId: owner })
    const customers = await Promise.all([0, 1, 2, 3, 4].map((i) => createCustomer(prisma, { name: uid(`c5-${i}`), phone: `+9617000010${i}`, seaShippingRatePerKg: '10.00', canManageRules: true, userId: owner, clientMutationId: uid('cm5') })))
    const auditBefore = await prisma.auditLog.count({ where: { entityType: 'Receiving' } })
    const results = await Promise.allSettled(customers.map((c) => createReceiving(prisma, {
      customerId: c.id, merchantId: merchant.id, goodsTypeId: goodsType, description: 'x', parcels: 1, pieces: 1,
      weightKg: '2.000', goodsInvoiceValue: '10.00', goodsCurrencyId: usd, createdById: turkey, clientMutationId: uid('r5'), packageBagNumber: bagNumber,
    })))
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[]
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(rejected.map((r) => (r.reason as { code?: string }).code)).toEqual(['DUPLICATE_BAG_NUMBER', 'DUPLICATE_BAG_NUMBER', 'DUPLICATE_BAG_NUMBER', 'DUPLICATE_BAG_NUMBER'])
    expect(rejected.every((r) => (r.reason as { statusCode?: number }).statusCode === 409)).toBe(true)
    expect(await prisma.receiving.count({ where: { packageBagNumber: bagNumber } })).toBe(1)
    // The audit is written inside the transaction now: only the receiving that exists has a CREATE record.
    expect(await prisma.auditLog.count({ where: { entityType: 'Receiving' } })).toBe(auditBefore + 1)
  })

  it('the same receiving request sent twice at once is recorded once; receivings without a bag number never clash', async () => {
    const customer = await createCustomer(prisma, { name: uid('c6'), phone: '+96170000106', seaShippingRatePerKg: '10.00', canManageRules: true, userId: owner, clientMutationId: uid('cm6') })
    const merchant = await createMerchant(prisma, { name: uid('m6'), userId: owner })
    const base = { customerId: customer.id, merchantId: merchant.id, goodsTypeId: goodsType, description: 'x', parcels: 1, pieces: 1, weightKg: '1.000', goodsInvoiceValue: '5.00', goodsCurrencyId: usd, createdById: turkey }
    const key = uid('same-key')
    const [a, b] = await Promise.all([createReceiving(prisma, { ...base, clientMutationId: key, packageBagNumber: `BAG-${key}` }), createReceiving(prisma, { ...base, clientMutationId: key, packageBagNumber: `BAG-${key}` })])
    expect(a.id).toBe(b.id)
    expect(await prisma.receiving.count({ where: { clientMutationId: key } })).toBe(1)
    const plain = await Promise.all([0, 1, 2].map(() => createReceiving(prisma, { ...base, clientMutationId: uid('nobag') })))
    expect(new Set(plain.map((r) => r.id)).size).toBe(3)
  })

  it('the same payment or transfer request sent twice at once is recorded once', async () => {
    const payer = await createCustomer(prisma, { name: uid('payer2'), phone: '+96170000002', userId: owner, clientMutationId: uid('pm2') })
    const acct = (await prisma.account.findFirst({ where: { customerId: payer.id } })) ?? (await prisma.account.create({ data: { type: 'CUSTOMER', customerId: payer.id, currencyId: usd } }))
    const key = uid('pay-key')
    const pay = () => recordPayment(prisma, { accountId: acct.id, amount: '25.00', paymentMethod: 'CASH', cashboxAccountId: cashA, appliesTo: 'SHIPPING', allowCredit: true, createdById: owner, clientMutationId: key })
    const [p1, p2] = await Promise.all([pay(), pay()])
    expect(p1.id).toBe(p2.id)
    expect(await prisma.ledgerEntry.count({ where: { accountId: acct.id, type: 'PAYMENT' } })).toBe(1)

    const tkey = uid('trf-key')
    const move = () => createTransfer(prisma, { fromAccountId: cashA, toAccountId: cashB, amount: '5.00', createdById: owner, clientMutationId: tkey })
    const [t1, t2] = await Promise.all([move(), move()])
    expect(t1.id).toBe(t2.id)
    expect(await prisma.transfer.count({ where: { clientMutationId: tkey } })).toBe(1)
  })
})

describe('Phase 1: the database refuses impossible or duplicate postings by itself', () => {
  let owner = '', usd = '', account = ''
  beforeAll(async () => {
    owner = (await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })).id
    const c = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    usd = c.id
    account = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: c.id, label: { contains: 'Lebanon', mode: 'insensitive' } } })).id
  })

  const insertEntry = (over: Record<string, unknown>) =>
    prisma.ledgerEntry.create({
      data: {
        accountId: account, entryNumber: uid('LED'), type: 'ADJUSTMENT', referenceType: 'MANUAL', description: 'db rule test',
        debit: '1.00', credit: '0', currencyId: usd, occurredAt: new Date(), createdById: owner, ...over,
      } as never,
    })

  it('negative amounts, entries with both sides, and empty entries are refused', async () => {
    await expect(insertEntry({ debit: '-1.00' })).rejects.toThrow(/ledger_amounts_valid|check constraint/i)
    await expect(insertEntry({ debit: '1.00', credit: '1.00' })).rejects.toThrow(/ledger_amounts_valid|check constraint/i)
    await expect(insertEntry({ debit: '0', credit: '0' })).rejects.toThrow(/ledger_amounts_valid|check constraint/i)
  })

  it('a second shipping charge, goods charge, commission or collection for the same event is refused', async () => {
    const ref = randomUUID()
    await insertEntry({ type: 'SHIPPING_CHARGE', referenceType: 'SHIPMENT', referenceId: ref })
    await expect(insertEntry({ type: 'SHIPPING_CHARGE', referenceType: 'SHIPMENT', referenceId: ref })).rejects.toThrow(/ux_ledger_shipping_charge|Unique constraint/i)
    const ref2 = randomUUID()
    await insertEntry({ type: 'GOODS_CHARGE', referenceType: 'RECEIVING', referenceId: ref2 })
    await expect(insertEntry({ type: 'GOODS_CHARGE', referenceType: 'RECEIVING', referenceId: ref2 })).rejects.toThrow(/ux_ledger_goods_and_commission|Unique constraint/i)
    await insertEntry({ type: 'COMMISSION', referenceType: 'RECEIVING', referenceId: ref2 })
    await expect(insertEntry({ type: 'COMMISSION', referenceType: 'RECEIVING', referenceId: ref2 })).rejects.toThrow(/ux_ledger_goods_and_commission|Unique constraint/i)
    const ref3 = randomUUID()
    await insertEntry({ type: 'COLLECTION', referenceType: 'COLLECTION', referenceId: ref3 })
    await expect(insertEntry({ type: 'COLLECTION', referenceType: 'COLLECTION', referenceId: ref3 })).rejects.toThrow(/ux_ledger_collection|Unique constraint/i)
  })

  it('a delivery cannot hold more collected money than is due, or a negative amount', async () => {
    const d = await prisma.delivery.findFirst()
    if (!d) return
    await expect(prisma.delivery.update({ where: { id: d.id }, data: { amountCollected: (Number(d.amountDue) + 1).toFixed(2) } })).rejects.toThrow(/deliveries_collected_within_due|check constraint/i)
    await expect(prisma.delivery.update({ where: { id: d.id }, data: { amountCollected: '-1.00' } })).rejects.toThrow(/deliveries_collected_within_due|check constraint/i)
  })
})
