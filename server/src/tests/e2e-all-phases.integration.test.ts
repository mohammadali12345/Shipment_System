/**
 * End-to-end business phases on isolated DB schema (RUN_DB_INTEGRATION=1, DATABASE_URL schema=e2e_isolated).
 * Prefix: E2E-PHASE-*
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import {
  createCustomer,
  updateCustomer,
  deleteCustomerSafe,
} from '../services/master/customerService.js'
import { createMerchant, updateMerchant } from '../services/master/merchantService.js'
import { createDriver } from '../services/master/driverService.js'
import { createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { createLoad, assignShipmentsToLoad } from '../services/operations/shipmentLoadService.js'
import { processLoadArrival, updateLoadStatus } from '../services/operations/loadService.js'
import {
  bulkAssignDriver,
  setDeliveryDriverEarning,
  updateDeliveryStatus,
} from '../services/operations/deliveryService.js'
import { getAccountBalance, recordCollection } from '../services/finance/ledger.js'
import { createExpense, createSettlement, recordCharge } from '../services/finance/financeService.js'
import { money } from '../utils/decimal.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `E2E-PHASE-${Date.now()}`

describe.skipIf(!runIntegration)('E2E all phases (isolated PostgreSQL schema)', () => {
  beforeAll(async () => {
    await prisma.$connect()
    const schema = process.env.DATABASE_URL?.includes('e2e_isolated')
    if (!schema) {
      console.warn('WARN: DATABASE_URL does not use e2e_isolated schema')
    }
  })

  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('Phase 1 — master records (customer, merchant, driver)', async () => {
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })
    const area = await prisma.area.findFirstOrThrow()

    const customer = await createCustomer(prisma, {
      name: `${TAG} Customer`,
      phone: '+96171112233',
      areaId: area.id,
      userId: owner.id,
      clientMutationId: `${TAG}-cust`,
    })
    expect(customer.code).toMatch(/^C-/)
    const custAccount = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id, type: 'CUSTOMER' } })
    expect(custAccount).toBeTruthy()

    await updateCustomer(prisma, customer.id, { name: `${TAG} Customer Edited`, userId: owner.id })
    await updateCustomer(prisma, customer.id, { status: 'INACTIVE', userId: owner.id })
    await updateCustomer(prisma, customer.id, { status: 'ACTIVE', userId: owner.id })

    const disposable = await createCustomer(prisma, {
      name: `${TAG} Disposable`,
      phone: '+96171112244',
      userId: owner.id,
      clientMutationId: `${TAG}-disp`,
    })
    await deleteCustomerSafe(prisma, disposable.id, owner.id)

    const turkey = await prisma.user.findUniqueOrThrow({ where: { email: 'turkey@dev.shiperp.local' } })
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const merchant0 = await prisma.merchant.findFirstOrThrow()
    const goodsType0 = await prisma.goodsType.findFirstOrThrow()
    await createReceiving(prisma, {
      customerId: customer.id,
      merchantId: merchant0.id,
      goodsTypeId: goodsType0.id,
      description: `${TAG} link receiving`,
      parcels: 1,
      pieces: 1,
      weightKg: '1.000',
      goodsInvoiceValue: '10.00',
      goodsCurrencyId: usd.id,
      createdById: turkey.id,
      clientMutationId: `${TAG}-link-rcv`,
    })

    await expect(deleteCustomerSafe(prisma, customer.id, owner.id)).rejects.toMatchObject({
      code: 'CUSTOMER_DELETE_BLOCKED',
    })

    const merchant = await createMerchant(prisma, {
      name: `${TAG} Merchant`,
      userId: owner.id,
    })
    expect(merchant.code).toMatch(/^M-/)
    await prisma.account.findFirstOrThrow({ where: { merchantId: merchant.id, type: 'MERCHANT' } })
    await updateMerchant(prisma, merchant.id, { status: 'INACTIVE', userId: owner.id })
    await updateMerchant(prisma, merchant.id, { status: 'ACTIVE', userId: owner.id })

    const driver = await createDriver(prisma, {
      name: `${TAG} Driver`,
      phone: '+96173334455',
      areaIds: [area.id],
      defaultDeliveryEarning: '15.00',
      userId: owner.id,
    })
    expect(driver.code).toMatch(/^DRV-/)
    await prisma.account.findFirstOrThrow({ where: { driverId: driver.id, type: 'DRIVER' } })
  })

  it('Phases 2–7 — receiving through $100 collection ($60 + $40)', async () => {
    const turkey = await prisma.user.findUniqueOrThrow({ where: { email: 'turkey@dev.shiperp.local' } })
    const lebanon = await prisma.user.findUniqueOrThrow({ where: { email: 'lebanon@dev.shiperp.local' } })
    const driverUser = await prisma.user.findUniqueOrThrow({ where: { email: 'driver@dev.shiperp.local' } })
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const merchant = await prisma.merchant.findFirstOrThrow()
    const goodsType = await prisma.goodsType.findFirstOrThrow()
    const suffix = `${TAG}-flow`

    const customer = await createCustomer(prisma, {
      name: `${suffix} Cust`,
      phone: '+96174445566',
      seaShippingRatePerKg: '10.00',
      userId: turkey.id,
      clientMutationId: `${suffix}-c`,
    })
    const account = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })

    const receiving = await createReceiving(prisma, {
      customerId: customer.id,
      merchantId: merchant.id,
      goodsTypeId: goodsType.id,
      description: `${suffix} textiles`,
      parcels: 2,
      pieces: 4,
      weightKg: '10.000',
      goodsInvoiceValue: '500.00',
      goodsCurrencyId: usd.id,
      goodsPaymentArrangement: 'DEPOSIT_PARTIAL',
      goodsAmountPaid: '100.00',
      externalDocumentNumber: `EXT-${suffix}`,
      packageBagNumber: `BAG-${suffix}`,
      referenceAirportNumber: `APT-${suffix}`,
      createdById: turkey.id,
      clientMutationId: `${suffix}-rcv`,
    })
    expect(receiving.receivingNumber).toMatch(/^RCV-/)
    const ledgerBeforeArrival = await prisma.ledgerEntry.count({ where: { accountId: account.id, type: 'SHIPPING_CHARGE' } })
    expect(ledgerBeforeArrival).toBe(0)

    const shipment = await createShipmentFromReceiving(prisma, receiving.id, {
      method: 'SEA',
      shippingCurrencyId: usd.id,
      manualRateOverride: true,
      shippingRatePerKg: '10.00',
      manualRateOverrideReason: 'E2E fixed $100 charge',
      deliveryFee: '0',
      additionalFees: '0',
      discount: '0',
      createdById: turkey.id,
      clientMutationId: `${suffix}-shp`,
    })
    expect(shipment.customerId).toBe(customer.id)
    expect(money(shipment.finalShippingCharge.toString()).toFixed(2)).toBe('100.00')

    await expect(
      createShipmentFromReceiving(prisma, receiving.id, {
        method: 'SEA',
        shippingCurrencyId: usd.id,
        createdById: turkey.id,
        clientMutationId: `${suffix}-shp-dup`,
      }),
    ).rejects.toMatchObject({ code: 'SHIPMENT_ALREADY_EXISTS' })

    const load = await createLoad(prisma, {
      method: 'SEA',
      origin: 'Mersin',
      destination: 'Tripoli',
      createdById: turkey.id,
      clientMutationId: `${suffix}-load`,
    })
    await prisma.load.update({ where: { id: load.id }, data: { depotHandoverRequired: false } }) // a pre-4-Dec-2026 load: no mandatory depot handover (rule tested in operations-workflow)
    await assignShipmentsToLoad(prisma, { shipmentIds: [shipment.id], loadId: load.id, userId: turkey.id })
    await updateLoadStatus(prisma, load.id, 'LOADING', turkey.id)
    await updateLoadStatus(prisma, load.id, 'ON_THE_WAY', turkey.id)
    await updateLoadStatus(prisma, load.id, 'ARRIVED', turkey.id)

    const arrival1 = await processLoadArrival(prisma, load.id, lebanon.id, `${suffix}-arrival`)
    expect(arrival1.idempotent).toBe(false)
    expect(arrival1.created.length).toBe(1)
    const arrival2 = await processLoadArrival(prisma, load.id, lebanon.id, `${suffix}-arrival`)
    expect(arrival2.idempotent).toBe(true)
    // Drivers can only be assigned once the load is unloaded and Ready for Delivery.
    await updateLoadStatus(prisma, load.id, 'UNLOADING', lebanon.id)
    await updateLoadStatus(prisma, load.id, 'READY_FOR_DELIVERY', lebanon.id)

    const delivery = await prisma.delivery.findUniqueOrThrow({ where: { shipmentId: shipment.id } })
    expect(money(delivery.amountDue.toString()).toFixed(2)).toBe('100.00')
    const shipChargeCount = await prisma.ledgerEntry.count({
      where: { accountId: account.id, type: 'SHIPPING_CHARGE', referenceId: shipment.id },
    })
    expect(shipChargeCount).toBe(1)
    const balanceAfterArrival = await getAccountBalance(prisma, account.id)
    expect(money(balanceAfterArrival.balance).toFixed(2)).toBe('100.00')

    await bulkAssignDriver(prisma, {
      deliveryIds: [delivery.id],
      driverId: driverUser.driverId!,
      userId: lebanon.id,
    })
    await updateDeliveryStatus(prisma, delivery.id, { status: 'OUT_FOR_DELIVERY', userId: lebanon.id })
    await setDeliveryDriverEarning(prisma, delivery.id, { amount: '15.00', userId: lebanon.id })
    await updateDeliveryStatus(prisma, delivery.id, { status: 'DELIVERED', userId: lebanon.id })

    const afterDelivered = await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })
    expect(afterDelivered.driverEarningExpenseId).toBeTruthy()

    const cashbox = await prisma.account.findFirstOrThrow({
      where: { type: 'INTERNAL', currencyId: usd.id, label: { contains: 'Lebanon', mode: 'insensitive' } },
    })
    const cashBefore = await getAccountBalance(prisma, cashbox.id)

    await recordCollection(prisma, {
      deliveryId: delivery.id,
      amount: '60.00',
      paymentMethod: 'CASH',
      cashboxAccountId: cashbox.id,
      createdById: lebanon.id,
      clientMutationId: `${suffix}-col1`,
    })
    const partial = await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })
    expect(partial.paymentStatus).toBe('PARTIAL')
    expect(money(partial.amountCollected.toString()).toFixed(2)).toBe('60.00')

    await recordCollection(prisma, {
      deliveryId: delivery.id,
      amount: '40.00',
      paymentMethod: 'CASH',
      cashboxAccountId: cashbox.id,
      createdById: lebanon.id,
      clientMutationId: `${suffix}-col2`,
    })
    const paid = await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })
    expect(paid.paymentStatus).toBe('PAID')
    expect(await prisma.collection.count({ where: { deliveryId: delivery.id } })).toBe(2)

    const balanceFinal = await getAccountBalance(prisma, account.id)
    expect(money(balanceFinal.balance).toFixed(2)).toBe('0.00')
    const cashAfter = await getAccountBalance(prisma, cashbox.id)
    expect(money(cashAfter.balance.minus(cashBefore.balance)).toFixed(2)).toBe('100.00')

    // A $1 collection on a fully-paid delivery is refused unless confirmed as an advance (owner decision 25 Nov 2026);
    // confirmed, the driver holds it and the $1 becomes ADVANCE credit on the account.
    await expect(recordCollection(prisma, { deliveryId: delivery.id, amount: '1.00', paymentMethod: 'CASH', createdById: lebanon.id }))
      .rejects.toMatchObject({ code: 'DELIVERY_ALREADY_PAID' })
    await recordCollection(prisma, {
      deliveryId: delivery.id,
      amount: '1.00',
      paymentMethod: 'CASH',
      createdById: lebanon.id,
      confirmAdvance: true,
    })
    const stillPaid = await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })
    expect(stillPaid.paymentStatus).toBe('PAID')
    expect(money(stillPaid.amountCollected.toString()).toFixed(2)).toBe('100.00')
  })

  it('Phase 8 — goods charge separate from shipping collection', async () => {
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const suffix = `${TAG}-goods`
    const customer = await createCustomer(prisma, {
      name: `${suffix} Cust`,
      phone: '+96175556677',
      userId: finance.id,
      clientMutationId: `${suffix}-c`,
    })
    const account = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
    await recordCharge(prisma, {
      accountId: account.id,
      amount: '50.00',
      type: 'GOODS_CHARGE',
      description: 'Manual goods',
      createdById: finance.id,
      clientMutationId: `${suffix}-g`,
    })
    const bal = await getAccountBalance(prisma, account.id)
    expect(money(bal.balance).toFixed(2)).toBe('50.00')
  })

  it('Phases 9–10 — load expenses and driver settlement', async () => {
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const load = await prisma.load.findFirstOrThrow()
    const suffix = `${TAG}-fin`

    for (const [category, amount] of [
      ['INTERNATIONAL_FREIGHT', '100.00'],
      ['TURKEY_TRUCKING', '40.00'],
      ['CUSTOMS', '30.00'],
      ['PACKAGING', '10.00'],
      ['MISCELLANEOUS', '5.00'],
    ] as const) {
      await createExpense(prisma, {
        category,
        amount,
        currencyId: usd.id,
        expenseDate: new Date(),
        description: `${suffix} ${category}`,
        loadId: load.id,
        office: category === 'TURKEY_TRUCKING' ? 'TURKEY' : 'LEBANON',
        createdById: finance.id,
        clientMutationId: `${suffix}-${category}`,
      })
    }

    const driverAccount = await prisma.account.findFirstOrThrow({ where: { type: 'DRIVER' } })
    const balance = await getAccountBalance(prisma, driverAccount.id)
    const settlement = await createSettlement(prisma, {
      accountId: driverAccount.id,
      submittedAmount: balance.balance.toFixed(2),
      notes: `${suffix} direct cashbox settlement`,
      createdById: finance.id,
      clientMutationId: `${suffix}-set`,
    })
    expect(settlement.status).toBe('MATCHED')
    expect(settlement.settlementNumber).toMatch(/^SET-/)
  })
})
