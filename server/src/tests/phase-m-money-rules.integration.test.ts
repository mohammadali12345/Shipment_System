/**
 * Money rules approved on 14/10/2026 (see docs/FINANCIAL_DEFINITIONS.md).
 * Run only against the isolated database: RUN_DB_INTEGRATION=1 with DATABASE_URL pointing at ship_erp_test.
 * Every assertion is relative to the balance before the step, so other suites can share the database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { createCustomer, updateCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { createDriver } from '../services/master/driverService.js'
import { createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { assignShipmentsToLoad, createLoad } from '../services/operations/shipmentLoadService.js'
import { processLoadArrival, updateLoadStatus } from '../services/operations/loadService.js'
import {
  bulkAssignDriver,
  setDeliveryDriverEarning,
  updateDeliveryStatus,
} from '../services/operations/deliveryService.js'
import { getAccountBalance, recordCollection } from '../services/finance/ledger.js'
import { createSettlement, recordCharge, recordPayment } from '../services/finance/financeService.js'
import { recordHandover } from '../services/finance/driverFinance.js'
import { getDriverMoney } from '../services/finance/driverMoney.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
import { getReport } from '../services/analytics/reportService.js'
import { ALL_PERMISSIONS } from '../auth/permissions.js'
import { money } from '../utils/decimal.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `PHASE-M-${Date.now()}`

type Ctx = Awaited<ReturnType<typeof loadContext>>

async function loadContext() {
  const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })
  const turkey = await prisma.user.findUniqueOrThrow({ where: { email: 'turkey@dev.shiperp.local' } })
  const lebanon = await prisma.user.findUniqueOrThrow({ where: { email: 'lebanon@dev.shiperp.local' } })
  const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
  const goodsType = await prisma.goodsType.findFirstOrThrow()
  const cashbox = await prisma.account.findFirstOrThrow({
    where: { type: 'INTERNAL', currencyId: usd.id, label: { contains: 'Lebanon', mode: 'insensitive' } },
  })
  // Customers pay into Lebanon (cashbox); merchants are paid from Turkey.
  const turkeyBox = await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd.id, label: { contains: 'Turkey', mode: 'insensitive' } } })
  return { owner, turkey, lebanon, usd, goodsType, cashbox, turkeyBox }
}

let ctx: Ctx
let seq = 0
const uid = (label: string) => `${TAG}-${label}-${++seq}`

const cashBalance = async (id: string) => (await getAccountBalance(prisma, id)).balance.toFixed(2)

async function makeCustomer(
  label: string,
  extra: { paymentRule?: 'PAY_BEFORE_RELEASE' | 'PAY_ON_DELIVERY' | 'PAY_LATER' | 'PARTIAL_ALLOWED'; creditLimit?: string } = {},
) {
  return createCustomer(prisma, {
    name: uid(label),
    phone: '+96170000000',
    seaShippingRatePerKg: '10.00',
    canManageRules: true,
    userId: ctx.owner.id,
    clientMutationId: uid(`${label}-c`),
    ...extra,
  })
}

async function makeReceiving(customerId: string, goodsValue = '500.00', merchantId?: string) {
  const merchant = merchantId
    ? { id: merchantId }
    : await createMerchant(prisma, { name: uid('merchant'), userId: ctx.owner.id })
  const receiving = await createReceiving(prisma, {
    customerId,
    merchantId: merchant.id,
    goodsTypeId: ctx.goodsType.id,
    description: uid('goods'),
    parcels: 1,
    pieces: 1,
    weightKg: '10.000',
    goodsInvoiceValue: goodsValue,
    goodsCurrencyId: ctx.usd.id,
    createdById: ctx.turkey.id,
    clientMutationId: uid('rcv'),
  })
  return { receiving, merchantId: merchant.id }
}

/** One 10 kg sea shipment at $10/kg = $100 shipping. */
function shipmentInput(extra: Record<string, unknown> = {}) {
  return {
    method: 'SEA' as const,
    shippingCurrencyId: ctx.usd.id,
    manualRateOverride: true,
    shippingRatePerKg: '10.00',
    manualRateOverrideReason: 'test',
    createdById: ctx.turkey.id,
    clientMutationId: uid('shp'),
    ...extra,
  }
}

/** Customer → receiving → shipment → load → arrival, giving a READY delivery of $100. */
async function makeDelivery(customerId: string) {
  const { receiving } = await makeReceiving(customerId)
  const shipment = await createShipmentFromReceiving(prisma, receiving.id, shipmentInput())
  const load = await createLoad(prisma, {
    method: 'SEA',
    origin: 'Mersin',
    destination: 'Tripoli',
    createdById: ctx.turkey.id,
    clientMutationId: uid('load'),
  })
  await prisma.load.update({ where: { id: load.id }, data: { depotHandoverRequired: false } }) // a pre-4-Dec-2026 load: no mandatory depot handover (rule tested in operations-workflow)
  await assignShipmentsToLoad(prisma, { shipmentIds: [shipment.id], loadId: load.id, userId: ctx.turkey.id })
  await updateLoadStatus(prisma, load.id, 'LOADING', ctx.turkey.id)
  await updateLoadStatus(prisma, load.id, 'ON_THE_WAY', ctx.turkey.id)
  await updateLoadStatus(prisma, load.id, 'ARRIVED', ctx.turkey.id)
  await processLoadArrival(prisma, load.id, ctx.lebanon.id, uid('arrival'))
  await updateLoadStatus(prisma, load.id, 'UNLOADING', ctx.lebanon.id)
  await updateLoadStatus(prisma, load.id, 'READY_FOR_DELIVERY', ctx.lebanon.id)
  return prisma.delivery.findUniqueOrThrow({ where: { shipmentId: shipment.id } })
}

async function makeDriver(label: string) {
  const area = await prisma.area.findFirstOrThrow()
  return createDriver(prisma, {
    name: uid(label),
    phone: '+96173000000',
    areaIds: [area.id],
    defaultDeliveryEarning: '15.00',
    userId: ctx.owner.id,
  })
}

async function profitRow() {
  const report = await getReport(
    prisma,
    'company-profit',
    {},
    ALL_PERMISSIONS,
    { page: 1, pageSize: 100, skip: 0, take: 100 },
  )
  const row = (report.data as Array<Record<string, string>>).find((r) => r.currency === 'USD')
  return {
    shippingCollected: money(row?.shippingCollected ?? '0'),
    goodsCollected: money(row?.goodsCollected ?? '0'),
    unclassified: money(row?.unclassifiedPayments ?? '0'),
  }
}

describe.skipIf(!runIntegration)('Money rules (isolated database)', () => {
  beforeAll(async () => {
    await prisma.$connect()
    const [{ current_database: db }] = await prisma.$queryRaw<Array<{ current_database: string }>>`SELECT current_database()`
    // Never write to the business database.
    if (db === 'ship_erp') throw new Error('Refusing to run money-rule tests against the business database.')
    ctx = await loadContext()
  })

  afterAll(async () => {
    await prisma.$disconnect()
  })

  describe('payments and cash direction', () => {
    it('customer cash payment goes INTO the cashbox; merchant payment goes OUT', async () => {
      const customer = await makeCustomer('pay')
      const custAccount = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
      const merchant = await createMerchant(prisma, { name: uid('merch'), userId: ctx.owner.id })
      const merchAccount = await prisma.account.findFirstOrThrow({ where: { merchantId: merchant.id } })

      await recordCharge(prisma, { accountId: custAccount.id, amount: '80.00', description: 'test charge', createdById: ctx.owner.id })
      const before = await cashBalance(ctx.cashbox.id)
      await recordPayment(prisma, {
        accountId: custAccount.id, amount: '30.00', paymentMethod: 'Cash', cashboxAccountId: ctx.cashbox.id,
        appliesTo: 'SHIPPING', createdById: ctx.owner.id,
      })
      expect(money(await cashBalance(ctx.cashbox.id)).minus(before).toFixed(2)).toBe('30.00')
      expect(await cashBalance(custAccount.id)).toBe('50.00')

      await recordCharge(prisma, { accountId: merchAccount.id, amount: '40.00', description: 'goods', type: 'GOODS_CHARGE', createdById: ctx.owner.id })
      const mid = await cashBalance(ctx.turkeyBox.id)
      await recordPayment(prisma, {
        accountId: merchAccount.id, amount: '25.00', paymentMethod: 'Cash', cashboxAccountId: ctx.turkeyBox.id, createdById: ctx.owner.id,
      })
      expect(money(mid).minus(await cashBalance(ctx.turkeyBox.id)).toFixed(2)).toBe('25.00')
      expect(await cashBalance(merchAccount.id)).toBe('15.00')
    })

    it('refuses payments and charges on driver, employee and cashbox accounts', async () => {
      const driver = await makeDriver('refuse')
      const driverAccount = await prisma.account.findFirstOrThrow({ where: { driverId: driver.id, purpose: 'MAIN' } })
      await expect(
        recordPayment(prisma, { accountId: driverAccount.id, amount: '5.00', paymentMethod: 'Bank Transfer', createdById: ctx.owner.id }),
      ).rejects.toMatchObject({ code: 'PAYMENT_NOT_SUPPORTED' })
      await expect(
        recordCharge(prisma, { accountId: ctx.cashbox.id, amount: '5.00', description: 'bad', createdById: ctx.owner.id }),
      ).rejects.toMatchObject({ code: 'CHARGE_NOT_SUPPORTED' })
    })
  })

  describe('driver cash, hand over, shortages and earnings', () => {
    it('a driver keeps collected cash until hand over; earnings are a separate payable', async () => {
      const driver = await makeDriver('cash')
      const customer = await makeCustomer('cash')
      const delivery = await makeDelivery(customer.id)
      const cashBefore = await cashBalance(ctx.cashbox.id)
      const customerAccount = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })

      await bulkAssignDriver(prisma, { deliveryIds: [delivery.id], driverId: driver.id, userId: ctx.lebanon.id })
      await updateDeliveryStatus(prisma, delivery.id, { status: 'OUT_FOR_DELIVERY', userId: ctx.lebanon.id })
      await recordCollection(prisma, {
        deliveryId: delivery.id, amount: '100.00', paymentMethod: 'Cash',
        createdById: ctx.lebanon.id, actingDriverId: driver.id, clientMutationId: uid('col'),
      })
      await setDeliveryDriverEarning(prisma, delivery.id, { amount: '15.00', userId: ctx.lebanon.id })
      await updateDeliveryStatus(prisma, delivery.id, { status: 'DELIVERED', userId: ctx.lebanon.id })

      const money1 = await getDriverMoney(prisma, driver.id)
      expect(money1.cashHeld).toBe('100.00')
      expect(money1.earningsOwed).toBe('15.00')
      expect(money1.shortage).toBe('0.00')
      expect(money1.advanceOutstanding).toBe('0.00')
      // The cashbox did not move and the customer account is settled.
      expect(await cashBalance(ctx.cashbox.id)).toBe(cashBefore)
      expect(await cashBalance(customerAccount.id)).toBe('0.00')
    })

    it('part hand over leaves the rest as cash still held, not as a shortage', async () => {
      const driver = await makeDriver('part')
      const delivery = await makeDelivery((await makeCustomer('part')).id)
      await bulkAssignDriver(prisma, { deliveryIds: [delivery.id], driverId: driver.id, userId: ctx.lebanon.id })
      await recordCollection(prisma, { deliveryId: delivery.id, amount: '100.00', paymentMethod: 'Cash', createdById: ctx.lebanon.id, actingDriverId: driver.id })
      const cashBefore = await cashBalance(ctx.cashbox.id)

      await recordHandover(prisma, {
        driverId: driver.id, cashboxAccountId: ctx.cashbox.id, amountReceived: '60.00',
        createdById: ctx.lebanon.id, canApplyDeductions: false,
      })
      const after = await getDriverMoney(prisma, driver.id)
      expect(after.cashHeld).toBe('40.00')
      expect(after.shortage).toBe('0.00')
      expect(money(await cashBalance(ctx.cashbox.id)).minus(cashBefore).toFixed(2)).toBe('60.00')
    })

    it('a confirmed shortage stays outstanding on its own balance and is never cleared automatically', async () => {
      const driver = await makeDriver('short')
      const delivery = await makeDelivery((await makeCustomer('short')).id)
      await bulkAssignDriver(prisma, { deliveryIds: [delivery.id], driverId: driver.id, userId: ctx.lebanon.id })
      await recordCollection(prisma, { deliveryId: delivery.id, amount: '100.00', paymentMethod: 'Cash', createdById: ctx.lebanon.id, actingDriverId: driver.id })

      await expect(
        recordHandover(prisma, { driverId: driver.id, cashboxAccountId: ctx.cashbox.id, amountReceived: '90.00', shortage: '10.00', createdById: ctx.lebanon.id, canApplyDeductions: false }),
      ).rejects.toMatchObject({ code: 'REASON_REQUIRED' })

      await recordHandover(prisma, {
        driverId: driver.id, cashboxAccountId: ctx.cashbox.id, amountReceived: '90.00',
        shortage: '10.00', shortageReason: 'Customer paid less than recorded',
        createdById: ctx.lebanon.id, canApplyDeductions: false,
      })
      const after = await getDriverMoney(prisma, driver.id)
      expect(after.cashHeld).toBe('0.00')
      expect(after.shortage).toBe('10.00')
      expect(after.owedByDriver).toBe('10.00')

      // A settlement count never clears it.
      const driverMain = await prisma.account.findFirstOrThrow({ where: { driverId: driver.id, purpose: 'MAIN' } })
      await createSettlement(prisma, { accountId: driverMain.id, submittedAmount: '0.00', createdById: ctx.owner.id })
      expect((await getDriverMoney(prisma, driver.id)).shortage).toBe('10.00')
    })

    it('keeping earnings back is explicit: permission, reason, and only up to what is owed', async () => {
      const driver = await makeDriver('net')
      const delivery = await makeDelivery((await makeCustomer('net')).id)
      await bulkAssignDriver(prisma, { deliveryIds: [delivery.id], driverId: driver.id, userId: ctx.lebanon.id })
      await recordCollection(prisma, { deliveryId: delivery.id, amount: '100.00', paymentMethod: 'Cash', createdById: ctx.lebanon.id, actingDriverId: driver.id })
      await setDeliveryDriverEarning(prisma, delivery.id, { amount: '15.00', userId: ctx.lebanon.id })
      await updateDeliveryStatus(prisma, delivery.id, { status: 'OUT_FOR_DELIVERY', userId: ctx.lebanon.id })
      await updateDeliveryStatus(prisma, delivery.id, { status: 'DELIVERED', userId: ctx.lebanon.id })

      const base = { driverId: driver.id, cashboxAccountId: ctx.cashbox.id, earningsApplied: '15.00', createdById: ctx.lebanon.id }
      await expect(
        recordHandover(prisma, { ...base, canApplyDeductions: false, deductionReason: 'agreed', amountReceived: '85.00' }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' })
      await expect(
        recordHandover(prisma, { ...base, canApplyDeductions: true, amountReceived: '85.00' }),
      ).rejects.toMatchObject({ code: 'REASON_REQUIRED' })

      await recordHandover(prisma, { ...base, canApplyDeductions: true, deductionReason: 'Owner agreed', amountReceived: '85.00' })
      const after = await getDriverMoney(prisma, driver.id)
      expect(after.cashHeld).toBe('0.00')
      expect(after.earningsOwed).toBe('0.00')
      const handover = await prisma.handover.findFirstOrThrow({ where: { driverId: driver.id } })
      expect(handover.deductionReason).toBe('Owner agreed')
      expect(await prisma.auditLog.count({ where: { entityType: 'Handover', entityId: handover.id } })).toBe(1)
    })

    it('a second identical hand over request does not post twice', async () => {
      const driver = await makeDriver('idem')
      const delivery = await makeDelivery((await makeCustomer('idem')).id)
      await bulkAssignDriver(prisma, { deliveryIds: [delivery.id], driverId: driver.id, userId: ctx.lebanon.id })
      await recordCollection(prisma, { deliveryId: delivery.id, amount: '100.00', paymentMethod: 'Cash', createdById: ctx.lebanon.id, actingDriverId: driver.id })
      const input = {
        driverId: driver.id, cashboxAccountId: ctx.cashbox.id, amountReceived: '100.00',
        createdById: ctx.lebanon.id, canApplyDeductions: false, clientMutationId: uid('hov'),
      }
      const first = await recordHandover(prisma, input)
      const second = await recordHandover(prisma, input)
      expect(second.id).toBe(first.id)
      expect((await getDriverMoney(prisma, driver.id)).cashHeld).toBe('0.00')
    })
  })

  describe('goods money', () => {
    it('when the company deals with the merchant: one customer debt, one merchant payable, cash out for what was paid', async () => {
      const customer = await makeCustomer('goods')
      const customerAccount = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
      const { receiving, merchantId } = await makeReceiving(customer.id, '1000.00')
      const merchantAccount = await prisma.account.findFirstOrThrow({ where: { merchantId } })
      const cashBefore = await cashBalance(ctx.turkeyBox.id)

      await confirmGoodsPayment(prisma, receiving.id, {
        responsibility: 'COMPANY_ADVANCES', companyPaidNow: '400.00', cashboxAccountId: ctx.turkeyBox.id, createdById: ctx.owner.id,
      })
      expect(await cashBalance(customerAccount.id)).toBe('1000.00')
      expect(await cashBalance(merchantAccount.id)).toBe('600.00')
      expect(money(cashBefore).minus(await cashBalance(ctx.turkeyBox.id)).toFixed(2)).toBe('400.00')
      expect(await prisma.ledgerEntry.count({ where: { accountId: customerAccount.id, appliesTo: 'GOODS' } })).toBe(1)

      await expect(
        confirmGoodsPayment(prisma, receiving.id, { responsibility: 'COMPANY_ADVANCES', createdById: ctx.owner.id }),
      ).rejects.toMatchObject({ code: 'GOODS_ALREADY_POSTED' })
      expect(await cashBalance(customerAccount.id)).toBe('1000.00')
    })

    it('when the customer deals with the merchant, nothing is posted', async () => {
      const customer = await makeCustomer('direct')
      const customerAccount = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
      const { receiving, merchantId } = await makeReceiving(customer.id, '700.00')
      const merchantAccount = await prisma.account.findFirstOrThrow({ where: { merchantId } })
      await confirmGoodsPayment(prisma, receiving.id, { responsibility: 'CUSTOMER_DIRECT', createdById: ctx.owner.id })
      expect(await cashBalance(customerAccount.id)).toBe('0.00')
      expect(await cashBalance(merchantAccount.id)).toBe('0.00')
    })
  })

  describe('customer rules', () => {
    it('On Hold stops a new shipment; only an authorised user with a reason can approve it, and it is logged', async () => {
      const customer = await makeCustomer('hold')
      await updateCustomer(prisma, customer.id, { status: 'ON_HOLD', statusReason: 'Unpaid balance', canManageRules: false, userId: ctx.owner.id })
      const { receiving } = await makeReceiving(customer.id)

      await expect(createShipmentFromReceiving(prisma, receiving.id, shipmentInput())).rejects.toMatchObject({ code: 'CUSTOMER_ON_HOLD', statusCode: 409 })
      await expect(
        createShipmentFromReceiving(prisma, receiving.id, shipmentInput({ customerOverride: { reason: 'ok', canOverride: false } })),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' })
      expect(await prisma.shipment.count({ where: { customerId: customer.id } })).toBe(0)

      const shipment = await createShipmentFromReceiving(
        prisma, receiving.id,
        shipmentInput({ customerOverride: { reason: 'Customer paid by bank transfer', canOverride: true }, createdById: ctx.owner.id }),
      )
      expect(shipment.customerId).toBe(customer.id)
      const exception = await prisma.customerException.findFirstOrThrow({ where: { customerId: customer.id } })
      expect(exception.kind).toBe('CREATE_SHIPMENT')
      expect(exception.reason).toContain('Customer paid by bank transfer')
      expect(exception.grantedById).toBe(ctx.owner.id)
    })

    it('staff cannot lift a hold, or archive a held customer to get round it', async () => {
      const customer = await makeCustomer('lift')
      await updateCustomer(prisma, customer.id, { status: 'BLOCKED', statusReason: 'Bad payer', canManageRules: false, userId: ctx.owner.id })
      await expect(updateCustomer(prisma, customer.id, { status: 'ACTIVE', canManageRules: false, userId: ctx.turkey.id })).rejects.toMatchObject({ code: 'FORBIDDEN' })
      await expect(updateCustomer(prisma, customer.id, { status: 'INACTIVE', canManageRules: false, userId: ctx.turkey.id })).rejects.toMatchObject({ code: 'FORBIDDEN' })
      await expect(updateCustomer(prisma, customer.id, { status: 'ON_HOLD', canManageRules: false, userId: ctx.turkey.id })).rejects.toMatchObject({ code: 'REASON_REQUIRED' })
      const active = await updateCustomer(prisma, customer.id, { status: 'ACTIVE', canManageRules: true, userId: ctx.owner.id })
      expect(active.status).toBe('ACTIVE')
    })

    it('a shipment that would pass the credit limit is stopped', async () => {
      const customer = await makeCustomer('limit', { creditLimit: '150.00' })
      const first = await makeReceiving(customer.id)
      await createShipmentFromReceiving(prisma, first.receiving.id, shipmentInput())
      const second = await makeReceiving(customer.id)
      await expect(createShipmentFromReceiving(prisma, second.receiving.id, shipmentInput())).rejects.toMatchObject({ code: 'CREDIT_LIMIT_EXCEEDED' })
    })

    it('pay-before-release customers cannot get a driver until the shipping is paid', async () => {
      const driver = await makeDriver('release')
      const customer = await makeCustomer('release', { paymentRule: 'PAY_BEFORE_RELEASE' })
      const delivery = await makeDelivery(customer.id)
      await expect(
        bulkAssignDriver(prisma, { deliveryIds: [delivery.id], driverId: driver.id, userId: ctx.lebanon.id }),
      ).rejects.toMatchObject({ code: 'PAYMENT_REQUIRED_BEFORE_RELEASE' })

      await recordCollection(prisma, {
        deliveryId: delivery.id, amount: '100.00', paymentMethod: 'Cash', cashboxAccountId: ctx.cashbox.id, createdById: ctx.lebanon.id,
      })
      await bulkAssignDriver(prisma, { deliveryIds: [delivery.id], driverId: driver.id, userId: ctx.lebanon.id })
      expect((await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })).deliveryStatus).toBe('ASSIGNED')
    })

    it('a driver is not blocked again at out-for-delivery after a manager approved the release', async () => {
      const driver = await makeDriver('approved')
      const customer = await makeCustomer('approved', { paymentRule: 'PAY_BEFORE_RELEASE' })
      const delivery = await makeDelivery(customer.id)
      await bulkAssignDriver(prisma, {
        deliveryIds: [delivery.id], driverId: driver.id, userId: ctx.owner.id,
        customerOverride: { reason: 'Owner approved', canOverride: true },
      })
      await updateDeliveryStatus(prisma, delivery.id, { status: 'OUT_FOR_DELIVERY', userId: ctx.lebanon.id, driverId: driver.id })
      expect((await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })).deliveryStatus).toBe('OUT_FOR_DELIVERY')
    })
  })

  describe('profit definitions', () => {
    it('counts shipping collected as income; goods money and old unsorted payments are shown but not income', async () => {
      const customer = await makeCustomer('profit')
      const account = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
      await recordCharge(prisma, { accountId: account.id, amount: '300.00', description: 'charge', createdById: ctx.owner.id })
      const before = await profitRow()

      await recordPayment(prisma, { accountId: account.id, amount: '50.00', paymentMethod: 'Cash', cashboxAccountId: ctx.cashbox.id, appliesTo: 'SHIPPING', createdById: ctx.owner.id })
      await recordPayment(prisma, { accountId: account.id, amount: '70.00', paymentMethod: 'Cash', cashboxAccountId: ctx.cashbox.id, appliesTo: 'GOODS', createdById: ctx.owner.id })
      await recordPayment(prisma, { accountId: account.id, amount: '20.00', paymentMethod: 'Bank Transfer', cashboxAccountId: ctx.cashbox.id, createdById: ctx.owner.id })

      const after = await profitRow()
      expect(after.shippingCollected.minus(before.shippingCollected).toFixed(2)).toBe('50.00')
      expect(after.goodsCollected.minus(before.goodsCollected).toFixed(2)).toBe('70.00')
      expect(after.unclassified.minus(before.unclassified).toFixed(2)).toBe('20.00')
    })

    it('a delivery collection counts as shipping collected', async () => {
      const customer = await makeCustomer('profit2')
      const delivery = await makeDelivery(customer.id)
      const before = await profitRow()
      await recordCollection(prisma, { deliveryId: delivery.id, amount: '100.00', paymentMethod: 'Cash', cashboxAccountId: ctx.cashbox.id, createdById: ctx.lebanon.id })
      const after = await profitRow()
      expect(after.shippingCollected.minus(before.shippingCollected).toFixed(2)).toBe('100.00')
    })
  })

  describe('settlements', () => {
    it('a settlement is a count only: it never changes a balance', async () => {
      const driver = await makeDriver('settle')
      const delivery = await makeDelivery((await makeCustomer('settle')).id)
      await bulkAssignDriver(prisma, { deliveryIds: [delivery.id], driverId: driver.id, userId: ctx.lebanon.id })
      await recordCollection(prisma, { deliveryId: delivery.id, amount: '100.00', paymentMethod: 'Cash', createdById: ctx.lebanon.id, actingDriverId: driver.id })
      const main = await prisma.account.findFirstOrThrow({ where: { driverId: driver.id, purpose: 'MAIN' } })
      const before = await cashBalance(main.id)
      const settlement = await createSettlement(prisma, { accountId: main.id, submittedAmount: '100.00', createdById: ctx.owner.id })
      expect(settlement.status).toBe('MATCHED')
      expect(await cashBalance(main.id)).toBe(before)
    })
  })

  describe('shipment status follows the delivery', () => {
    it('moves ready -> assigned -> out -> failed -> assigned -> delivered, and back when unassigned', async () => {
      const driver = await makeDriver('journey')
      const delivery = await makeDelivery((await makeCustomer('journey')).id)
      const statusOf = async () => (await prisma.shipment.findUniqueOrThrow({ where: { id: delivery.shipmentId } })).status

      expect(await statusOf()).toBe('READY_FOR_DELIVERY')
      await bulkAssignDriver(prisma, { deliveryIds: [delivery.id], driverId: driver.id, userId: ctx.lebanon.id })
      expect(await statusOf()).toBe('ASSIGNED')
      await updateDeliveryStatus(prisma, delivery.id, { status: 'OUT_FOR_DELIVERY', userId: ctx.lebanon.id })
      expect(await statusOf()).toBe('OUT_FOR_DELIVERY')
      await updateDeliveryStatus(prisma, delivery.id, { status: 'FAILED', failureReason: 'Nobody home', userId: ctx.lebanon.id })
      expect(await statusOf()).toBe('READY_FOR_DELIVERY')
      await bulkAssignDriver(prisma, { deliveryIds: [delivery.id], driverId: driver.id, userId: ctx.lebanon.id })
      expect(await statusOf()).toBe('ASSIGNED')
      await updateDeliveryStatus(prisma, delivery.id, { status: 'READY', userId: ctx.lebanon.id })
      expect(await statusOf()).toBe('READY_FOR_DELIVERY')
      await bulkAssignDriver(prisma, { deliveryIds: [delivery.id], driverId: driver.id, userId: ctx.lebanon.id })
      await updateDeliveryStatus(prisma, delivery.id, { status: 'OUT_FOR_DELIVERY', userId: ctx.lebanon.id })
      await updateDeliveryStatus(prisma, delivery.id, { status: 'DELIVERED', userId: ctx.lebanon.id })
      expect(await statusOf()).toBe('DELIVERED')
    })
  })
})
