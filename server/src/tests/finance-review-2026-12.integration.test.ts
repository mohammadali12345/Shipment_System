/**
 * Finance review (8 Dec 2026): fixes found by the deep check of cashboxes, deliveries, income and expenses.
 * Every figure is worked out by hand in the comments. Isolated test database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'
import { makeWorld } from './fixtures.js'
import { fundAllCashboxes } from './testFunding.js'
import { assignDriver } from '../services/operations/deliveryService.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
import { createTransfer, recordPayment } from '../services/finance/financeService.js'
import { recordCollection } from '../services/finance/ledger.js'
import { reverseEvent } from '../services/finance/reversalService.js'
import { decideCashCount, recordCashCount } from '../services/finance/cashControlService.js'
import { createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { createCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { getMoneyOverview } from '../services/analytics/moneyOverviewService.js'
import { runDataChecks } from '../services/finance/dataChecks.js'
import { businessDate, expenseDayFilter } from '../utils/businessDay.js'

const prisma = new PrismaClient()
const TAG = `FRV-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe('expense day filter (unit)', () => {
  it('turns Beirut-midnight bounds into the business days a DATE column holds', () => {
    // 1 Dec 2026 starts at 30 Nov 22:00Z in Beirut (UTC+2): the filter must say 1 Dec, not 30 Nov.
    const f = expenseDayFilter({ gte: new Date('2026-11-30T22:00:00.000Z'), lte: new Date('2026-12-31T21:59:59.999Z') })
    expect(f?.gte?.toISOString()).toBe('2026-12-01T00:00:00.000Z')
    expect(f?.lte?.toISOString()).toBe('2026-12-31T00:00:00.000Z')
    expect(expenseDayFilter(undefined)).toBeUndefined()
    expect(businessDate(new Date('2026-11-30T22:30:00.000Z'))).toBe('2026-12-01')
  })
})

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Finance review fixes (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  let driverId = ''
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

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    await fundAllCashboxes(prisma)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin', 'finance', 'lebanon', 'driver']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (res.json() as { token: string }).token
    }
    driverId = (await prisma.user.findUniqueOrThrow({ where: { email: 'driver@dev.shiperp.local' } })).driverId!
  }, 180_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  it('transfers: only cashbox to cashbox (or same kind); the fee is a non-cash expense that the reversal cancels', async () => {
    const d = await w.readyDelivery()
    // Cashbox → customer would move cash into a debt account without any payment: refused.
    await expect(createTransfer(prisma, { fromAccountId: w.cashA, toAccountId: d.account.id, amount: '10.00', createdById: w.finance, canApprove: true }))
      .rejects.toMatchObject({ code: 'TRANSFER_ACCOUNT_TYPE' })
    // 100.00 sent from A to B, the bank kept 2.00: A −100, B +98, one 2.00 fee expense that moves no cash itself.
    const a0 = Number(await w.bal(w.cashA)), b0 = Number(await w.bal(w.cashB))
    const t = await createTransfer(prisma, { fromAccountId: w.cashA, toAccountId: w.cashB, amount: '100.00', feeAmount: '2.00', createdById: w.finance, canApprove: true, clientMutationId: uid('tr') })
    expect(Number(await w.bal(w.cashA)) - a0).toBeCloseTo(-100, 2)
    expect(Number(await w.bal(w.cashB)) - b0).toBeCloseTo(98, 2)
    const fee = await prisma.expense.findFirstOrThrow({ where: { sourceType: 'Transfer', sourceId: t.id } })
    expect(fee.amount.toFixed(2)).toBe('2.00')
    expect(fee.nonCash).toBe(true)
    expect(fee.reversedAt).toBeNull()
    // Reversing the transfer puts both cashboxes back and cancels the fee expense (it is no longer a cost).
    await reverseEvent(prisma, { kind: 'TRANSFER', id: t.id, reason: 'Sent to the wrong cashbox', actorId: w.admin, actorRole: 'ADMIN' })
    expect(Number(await w.bal(w.cashA)) - a0).toBeCloseTo(0, 2)
    expect(Number(await w.bal(w.cashB)) - b0).toBeCloseTo(0, 2)
    expect((await prisma.expense.findFirstOrThrow({ where: { id: fee.id } })).reversedAt).not.toBeNull()
  }, 60_000)

  it('a cash count waiting for approval blocks a second count on the same cashbox', async () => {
    const balance = Number(await w.bal(w.cashB))
    const first = await recordCashCount(prisma, { accountId: w.cashB, countedAmount: (balance - 1).toFixed(2), explanation: 'One short at closing', createdById: w.finance })
    expect(first.status).toBe('PENDING_APPROVAL')
    await expect(recordCashCount(prisma, { accountId: w.cashB, countedAmount: (balance - 2).toFixed(2), explanation: 'Counted again', createdById: w.finance }))
      .rejects.toMatchObject({ code: 'CASH_COUNT_PENDING' })
    await decideCashCount(prisma, { countId: first.id, decision: 'REJECT', note: 'Recounted, nothing missing', actorId: w.admin, actorRole: 'ADMIN' })
    expect(Number(await w.bal(w.cashB))).toBeCloseTo(balance, 2)
  }, 60_000)

  it('income: a transfer fee the customer bore is not counted twice in "money in this month"', async () => {
    const d = await w.readyDelivery() // owes 100.00 shipping
    const before = await getMoneyOverview(prisma)
    const usdIn = (o: typeof before) => Number(o.thisMonth.moneyIn.find((l) => l.code === 'USD')?.amount ?? '0')
    // Customer sends 105.00; the transfer service keeps 5.00 (customer bears it). Cash in: 100.00. Shipping paid: 100.00.
    await recordPayment(prisma, { accountId: d.account.id, amount: '105.00', paymentMethod: 'Money Transfer', cashboxAccountId: w.cashA, appliesTo: 'SHIPPING', transferFee: '5.00', feeBorneBy: 'CUSTOMER', createdById: w.finance, canApprove: true, clientMutationId: uid('pay') })
    const after = await getMoneyOverview(prisma)
    expect(usdIn(after) - usdIn(before)).toBeCloseTo(100, 2)
  }, 60_000)

  it('FULL instruction: goods money taken at this door is not asked again when the account gave it to older goods first', async () => {
    const d = await w.readyDelivery() // shipping 100.00
    // Older goods of the same customer: 500.00 funded first (so the account pays them first).
    const older = await createReceiving(prisma, {
      customerId: d.customer.id, merchantId: d.merchant.id, goodsTypeId: w.goodsType, description: 'older goods', parcels: 1, pieces: 1,
      weightKg: '5.000', goodsInvoiceValue: '500.00', goodsCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('r0'),
    })
    await confirmGoodsPayment(prisma, older.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '500.00', commissionPercent: '0', createdById: w.owner })
    await confirmGoodsPayment(prisma, d.receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '1000.00', commissionPercent: '0', createdById: w.owner })
    await assignDriver(prisma, d.delivery.id, { driverId, userId: w.lebanon })
    await ok('lebanon', 'PUT', `/deliveries/${d.delivery.id}/collection-instruction`, { instruction: 'FULL' })
    expect((await ok('finance', 'GET', `/deliveries/${d.delivery.id}`)).collection).toMatchObject({ shippingLeft: '100.00', goodsLeft: '1000.00', toCollectNow: '1100.00' })
    // The driver collects 1100.00: 100 shipping + 1000 goods. The account gives the 1000 to the older 500 first, then 500 here.
    const col = await recordCollection(prisma, { deliveryId: d.delivery.id, amount: '1100.00', paymentMethod: 'Cash', createdById: w.lebanon, actingDriverId: driverId, clientMutationId: uid('col') })
    // The customer still owes 500.00 in total (1600 owed − 1100 paid), but nothing more is asked at this door.
    expect(await w.bal(d.account.id)).toBe('500.00')
    const view = (await ok('finance', 'GET', `/deliveries/${d.delivery.id}`)).collection
    expect(view.toCollectNow).toBe('0.00')
    expect((await call('driver', 'PATCH', `/deliveries/${d.delivery.id}/status`, { status: 'OUT_FOR_DELIVERY' })).status).toBe(200)
    expect((await call('driver', 'PATCH', `/deliveries/${d.delivery.id}/status`, { status: 'DELIVERED' })).status).toBe(200)
    // The data check counts the door goods payment with its collection: no "collection without its ledger entry".
    const checks = await runDataChecks(prisma)
    const missing = checks.checks.find((c) => c.id === 'collection-without-ledger')
    expect(JSON.stringify(missing?.examples ?? [])).not.toContain(col.collectionNumber)
  }, 120_000)

  it('a customer with no account yet cannot get waiting shipments priced in two currencies', async () => {
    const lbp = (await prisma.currency.findUniqueOrThrow({ where: { code: 'LBP' } })).id
    const customer = await createCustomer(prisma, { name: uid('c'), phone: '+96170000000', seaShippingRatePerKg: '10.00', canManageRules: true, userId: w.owner, clientMutationId: uid('cm') })
    // A customer from before accounts were opened at creation: no account until the first check-in.
    await prisma.account.deleteMany({ where: { customerId: customer.id } })
    const merchant = await createMerchant(prisma, { name: uid('m'), userId: w.owner })
    const receive = (label: string) => createReceiving(prisma, {
      customerId: customer.id, merchantId: merchant.id, goodsTypeId: w.goodsType, description: label, parcels: 1, pieces: 1,
      weightKg: '10.000', goodsInvoiceValue: '100.00', goodsCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('r'),
    })
    const shipIn = async (currencyId: string) => createShipmentFromReceiving(prisma, (await receive('x')).id, {
      method: 'SEA', shippingCurrencyId: currencyId, manualRateOverride: true, shippingRatePerKg: '10.00', manualRateOverrideReason: 't', createdById: w.turkey, clientMutationId: uid('s'),
    })
    await shipIn(w.usd)
    await expect(shipIn(lbp)).rejects.toMatchObject({ code: 'SHIPPING_CURRENCY_NOT_SUPPORTED' })
    await shipIn(w.usd) // same currency is fine
  }, 60_000)
})
