/**
 * The money rules as seen through the HTTP API, signed in as real roles.
 * Run only against an isolated database: RUN_DB_INTEGRATION=1 with DATABASE_URL pointing at ship_erp_test.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { createCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { createDriver } from '../services/master/driverService.js'
import { createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { assignShipmentsToLoad, createLoad } from '../services/operations/shipmentLoadService.js'
import { processLoadArrival, updateLoadStatus } from '../services/operations/loadService.js'
import { bulkAssignDriver } from '../services/operations/deliveryService.js'
import { getAccountBalance, recordCollection } from '../services/finance/ledger.js'
import { getDriverMoney } from '../services/finance/driverMoney.js'
import { money } from '../utils/decimal.js'
import { TEST_PASSWORD } from './testPassword.js'
import { fundAllCashboxes } from './testFunding.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `PHASE-M2-${Date.now()}`
let seq = 0
const uid = (label: string) => `${TAG}-${label}-${++seq}`

const EMAILS = {
  owner: 'owner@dev.shiperp.local',
  finance: 'finance@dev.shiperp.local',
  turkey: 'turkey@dev.shiperp.local',
  lebanon: 'lebanon@dev.shiperp.local',
  driver: 'driver@dev.shiperp.local',
} as const
type Role = keyof typeof EMAILS

describe.skipIf(!runIntegration)('Money rules through the API (isolated database)', () => {
  let app: FastifyInstance
  const token = {} as Record<Role, string>
  let usdId: string
  let goodsTypeId: string
  let cashboxId: string
  let ownerId: string
  let turkeyId: string
  let lebanonId: string
  let seededDriverId: string

  const call = (role: Role, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) =>
    app.inject({ method, url: `/api${url}`, headers: { authorization: `Bearer ${token[role]}` }, payload: payload as never })

  beforeAll(async () => {
    await prisma.$connect()
    const [{ current_database: db }] = await prisma.$queryRaw<Array<{ current_database: string }>>`SELECT current_database()`
    if (db === 'ship_erp') throw new Error('Refusing to run against the business database.')
    await fundAllCashboxes(prisma)
    app = await buildApp()
    await app.ready()
    for (const role of Object.keys(EMAILS) as Role[]) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: EMAILS[role], password: TEST_PASSWORD } })
      expect(res.statusCode).toBe(200)
      token[role] = (res.json() as { token: string }).token
    }
    usdId = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
    goodsTypeId = (await prisma.goodsType.findFirstOrThrow()).id
    cashboxId = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usdId, label: { contains: 'Lebanon', mode: 'insensitive' } } })).id
    ownerId = (await prisma.user.findUniqueOrThrow({ where: { email: EMAILS.owner } })).id
    turkeyId = (await prisma.user.findUniqueOrThrow({ where: { email: EMAILS.turkey } })).id
    lebanonId = (await prisma.user.findUniqueOrThrow({ where: { email: EMAILS.lebanon } })).id
    seededDriverId = (await prisma.user.findUniqueOrThrow({ where: { email: EMAILS.driver } })).driverId!
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  const newCustomer = (label: string, extra: Record<string, unknown> = {}) =>
    createCustomer(prisma, {
      name: uid(label), phone: '+96170000001', seaShippingRatePerKg: '10.00',
      canManageRules: true, userId: ownerId, clientMutationId: uid(`${label}-c`), ...extra,
    })

  const newReceiving = async (customerId: string) => {
    const merchant = await createMerchant(prisma, { name: uid('m'), userId: ownerId })
    return createReceiving(prisma, {
      customerId, merchantId: merchant.id, goodsTypeId, description: uid('g'), parcels: 1, pieces: 1,
      weightKg: '10.000', goodsInvoiceValue: '100.00', goodsCurrencyId: usdId, createdById: turkeyId, clientMutationId: uid('rcv'),
    })
  }

  async function newDelivery(customerId: string) {
    const receiving = await newReceiving(customerId)
    const shipment = await createShipmentFromReceiving(prisma, receiving.id, {
      method: 'SEA', shippingCurrencyId: usdId, manualRateOverride: true, shippingRatePerKg: '10.00',
      manualRateOverrideReason: 'test', createdById: turkeyId, clientMutationId: uid('shp'),
    })
    const load = await createLoad(prisma, { method: 'SEA', origin: 'Mersin', destination: 'Tripoli', createdById: turkeyId, clientMutationId: uid('load') })
    await assignShipmentsToLoad(prisma, { shipmentIds: [shipment.id], loadId: load.id, userId: turkeyId })
    for (const s of ['LOADING', 'ON_THE_WAY', 'ARRIVED'] as const) await updateLoadStatus(prisma, load.id, s, turkeyId)
    await processLoadArrival(prisma, load.id, lebanonId, uid('arr'))
    await updateLoadStatus(prisma, load.id, 'UNLOADING', lebanonId)
    await updateLoadStatus(prisma, load.id, 'READY_FOR_DELIVERY', lebanonId)
    return prisma.delivery.findUniqueOrThrow({ where: { shipmentId: shipment.id } })
  }

  async function driverHolding(amount: string) {
    const area = await prisma.area.findFirstOrThrow()
    const driver = await createDriver(prisma, { name: uid('drv'), phone: '+96173111111', areaIds: [area.id], defaultDeliveryEarning: '15.00', userId: ownerId })
    const delivery = await newDelivery((await newCustomer('holder')).id)
    await bulkAssignDriver(prisma, { deliveryIds: [delivery.id], driverId: driver.id, userId: lebanonId })
    await recordCollection(prisma, { deliveryId: delivery.id, amount, paymentMethod: 'Cash', createdById: lebanonId, actingDriverId: driver.id })
    return driver
  }

  describe('customer rules: who may do what', () => {
    it('only a manager can set a credit limit or payment rule', async () => {
      const body = { name: uid('api-c'), phone: '+96170000002', creditLimit: '500' }
      expect((await call('turkey', 'POST', '/customers', body)).statusCode).toBe(403)
      const ok = await call('owner', 'POST', '/customers', { ...body, name: uid('api-c2'), paymentRule: 'PAY_BEFORE_RELEASE' })
      expect(ok.statusCode).toBe(200)
      const created = ok.json() as { creditLimit: string; paymentRule: string }
      expect(Number(created.creditLimit)).toBe(500)
      expect(created.paymentRule).toBe('PAY_BEFORE_RELEASE')
    })

    it('staff can put a customer On Hold with a reason, but cannot lift it', async () => {
      const customer = await newCustomer('hold-api')
      expect((await call('turkey', 'PATCH', `/customers/${customer.id}`, { status: 'ON_HOLD' })).statusCode).toBe(422)
      expect((await call('turkey', 'PATCH', `/customers/${customer.id}`, { status: 'ON_HOLD', statusReason: 'Unpaid' })).statusCode).toBe(200)
      expect((await call('turkey', 'PATCH', `/customers/${customer.id}`, { status: 'ACTIVE' })).statusCode).toBe(403)
      expect((await call('owner', 'PATCH', `/customers/${customer.id}`, { status: 'ACTIVE' })).statusCode).toBe(200)
    })

    it('a held customer: shipment is refused (409), staff cannot approve (403), the owner can and it is logged', async () => {
      const customer = await newCustomer('hold-ship')
      await call('owner', 'PATCH', `/customers/${customer.id}`, { status: 'ON_HOLD', statusReason: 'Check balance' })
      const receiving = await newReceiving(customer.id)
      const url = `/receivings/${receiving.id}/create-shipment`
      const body = { method: 'SEA', shippingCurrencyId: usdId, manualRateOverride: true, shippingRatePerKg: '10.00', manualRateOverrideReason: 't' }

      const refused = await call('turkey', 'POST', url, body)
      expect(refused.statusCode).toBe(409)
      expect(refused.json()).toMatchObject({ error: { code: 'CUSTOMER_ON_HOLD', details: { overridable: true, exceptionKind: 'CREATE_SHIPMENT' } } })

      expect((await call('turkey', 'POST', url, { ...body, overrideReason: 'please' })).statusCode).toBe(403)
      expect(await prisma.shipment.count({ where: { customerId: customer.id } })).toBe(0)

      const approved = await call('owner', 'POST', url, { ...body, overrideReason: 'Owner approved: paid in cash' })
      expect(approved.statusCode).toBe(200)
      const exceptions = await prisma.customerException.findMany({ where: { customerId: customer.id } })
      expect(exceptions).toHaveLength(1)
      expect(exceptions[0]).toMatchObject({ kind: 'CREATE_SHIPMENT', grantedById: ownerId })
    })
  })

  describe('cashboxes and account access by role', () => {
    it('Lebanon Operations can pick a cashbox but cannot read accounts; a driver can do neither', async () => {
      const cash = await call('lebanon', 'GET', '/cashboxes')
      expect(cash.statusCode).toBe(200)
      expect((cash.json() as { data: unknown[] }).data.length).toBeGreaterThan(0)
      expect((await call('lebanon', 'GET', '/accounts?page=1&pageSize=5')).statusCode).toBe(403)
      expect((await call('driver', 'GET', '/cashboxes')).statusCode).toBe(403)
      expect((await call('driver', 'GET', '/handovers/overview')).statusCode).toBe(403)
    })
  })

  describe('payments', () => {
    it('a customer payment must say Shipping or Goods; driver accounts refuse payments', async () => {
      const customer = await newCustomer('pay-api')
      const account = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
      const base = { accountId: account.id, amount: '12.50', paymentMethod: 'Cash', cashboxAccountId: cashboxId }
      expect((await call('finance', 'POST', '/payments', base)).json()).toMatchObject({ error: { code: 'APPLIES_TO_REQUIRED' } })
      const before = money((await getAccountBalance(prisma, cashboxId)).balance)
      // The customer owes nothing yet, so the payment must be confirmed as customer credit.
      expect((await call('finance', 'POST', '/payments', { ...base, appliesTo: 'SHIPPING' })).json()).toMatchObject({ error: { code: 'CUSTOMER_OVERPAYMENT' } })
      expect((await call('finance', 'POST', '/payments', { ...base, appliesTo: 'SHIPPING', allowCredit: true })).statusCode).toBe(200)
      expect(money((await getAccountBalance(prisma, cashboxId)).balance).minus(before).toFixed(2)).toBe('12.50')

      const driver = await createDriver(prisma, { name: uid('pd'), phone: '+96173222222', areaIds: [], userId: ownerId })
      const driverAccount = await prisma.account.findFirstOrThrow({ where: { driverId: driver.id, purpose: 'MAIN' } })
      expect((await call('finance', 'POST', '/payments', { accountId: driverAccount.id, amount: '5', paymentMethod: 'Bank Transfer' })).json())
        .toMatchObject({ error: { code: 'PAYMENT_NOT_SUPPORTED' } })
    })
  })

  describe('driver hand over through the API', () => {
    it('a driver cannot record a hand over; Lebanon can, and by default takes everything held', async () => {
      const driver = await driverHolding('100.00')
      const body = { driverId: driver.id, cashboxAccountId: cashboxId }
      expect((await call('driver', 'POST', '/handovers', body)).statusCode).toBe(403)

      const before = money((await getAccountBalance(prisma, cashboxId)).balance)
      const done = await call('lebanon', 'POST', '/handovers', body)
      expect(done.statusCode).toBe(200)
      const handover = done.json() as { amountReceived: string; stillHolding: string; shortageRecorded: string }
      expect([Number(handover.amountReceived), Number(handover.stillHolding), Number(handover.shortageRecorded)]).toEqual([100, 0, 0])
      expect(money((await getAccountBalance(prisma, cashboxId)).balance).minus(before).toFixed(2)).toBe('100.00')
      expect((await getDriverMoney(prisma, driver.id)).cashHeld).toBe('0.00')
    })

    it('keeping earnings back: refused for Lebanon even with a reason, allowed for the owner with a reason', async () => {
      const driver = await driverHolding('100.00')
      // give the driver something owed so there is an amount to keep back
      const account = await prisma.account.create({ data: { type: 'DRIVER', purpose: 'DRIVER_EARNINGS', driverId: driver.id, currencyId: usdId } })
      await prisma.ledgerEntry.create({
        data: { accountId: account.id, entryNumber: uid('LED'), type: 'DRIVER_EARNING', referenceType: 'MANUAL', description: 'test earning',
          debit: '0', credit: '20.00', currencyId: usdId, occurredAt: new Date(), createdById: ownerId },
      })
      const body = { driverId: driver.id, cashboxAccountId: cashboxId, amountReceived: '80.00', earningsApplied: '20.00', deductionReason: 'Agreed' }
      expect((await call('lebanon', 'POST', '/handovers', body)).statusCode).toBe(403)
      expect((await call('owner', 'POST', '/handovers', { ...body, deductionReason: '' })).statusCode).toBe(422)
      expect((await call('owner', 'POST', '/handovers', body)).statusCode).toBe(200)
      expect(await getDriverMoney(prisma, driver.id)).toMatchObject({ cashHeld: '0.00', earningsOwed: '0.00' })
    })

    it('a driver sees only their own money', async () => {
      const mine = await call('driver', 'GET', '/drivers/me/money')
      expect(mine.statusCode).toBe(200)
      expect(mine.json()).toMatchObject({ accounts: expect.any(Object) })
      expect((await getDriverMoney(prisma, seededDriverId)).cashHeld).toBe((mine.json() as { cashHeld: string }).cashHeld)
      expect((await call('driver', 'GET', `/drivers/${seededDriverId}/money`)).statusCode).toBe(403)
    })
  })

  describe('driver advances and earnings', () => {
    it('advance, repayment and payout are separate, limited, and finance-only', async () => {
      const area = await prisma.area.findFirstOrThrow()
      const driver = await createDriver(prisma, { name: uid('adv'), phone: '+96173444444', areaIds: [area.id], userId: ownerId })
      const leg = (amount: string) => ({ cashboxAccountId: cashboxId, amount, description: 'test' })

      expect((await call('lebanon', 'POST', `/drivers/${driver.id}/advances`, leg('50.00'))).statusCode).toBe(403)

      const cashStart = money((await getAccountBalance(prisma, cashboxId)).balance)
      expect((await call('finance', 'POST', `/drivers/${driver.id}/advances`, leg('50.00'))).statusCode).toBe(200)
      expect(await getDriverMoney(prisma, driver.id)).toMatchObject({ advanceOutstanding: '50.00', cashHeld: '0.00', earningsOwed: '0.00' })
      expect(cashStart.minus((await getAccountBalance(prisma, cashboxId)).balance).toFixed(2)).toBe('50.00')

      expect((await call('finance', 'POST', `/drivers/${driver.id}/advance-repayments`, leg('60.00'))).json())
        .toMatchObject({ error: { code: 'REPAYMENT_EXCEEDS_OUTSTANDING' } })
      expect((await call('finance', 'POST', `/drivers/${driver.id}/advance-repayments`, leg('20.00'))).statusCode).toBe(200)
      expect((await getDriverMoney(prisma, driver.id)).advanceOutstanding).toBe('30.00')

      expect((await call('finance', 'POST', `/drivers/${driver.id}/earnings-payouts`, leg('1.00'))).json())
        .toMatchObject({ error: { code: 'PAYOUT_EXCEEDS_OWED' } })
    })
  })
})
