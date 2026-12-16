import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { processLoadArrival } from '../services/operations/loadService.js'
import { recordCollection, getAccountBalance } from '../services/finance/ledger.js'
import { money } from '../utils/decimal.js'

const prisma = new PrismaClient()
const runIntegration = process.env.RUN_DB_INTEGRATION === '1'

describe.skipIf(!runIntegration)('full workflow (PostgreSQL)', () => {
  beforeAll(async () => {
    await prisma.$connect()
  })

  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('runs receiving → shipment → load → arrival → delivery → collection without duplicate delivery', async () => {
    const turkeyOps = await prisma.user.findUniqueOrThrow({ where: { email: 'turkey@dev.shiperp.local' } })
    const lebanonOps = await prisma.user.findUniqueOrThrow({ where: { email: 'lebanon@dev.shiperp.local' } })
    const driverUser = await prisma.user.findUniqueOrThrow({ where: { email: 'driver@dev.shiperp.local' } })
    const suffix = Date.now()
    const customer = await prisma.customer.create({
      data: {
        code: `C-WF-${suffix}`,
        name: `Workflow Customer ${suffix}`,
        phone: '+961 70000000',
        status: 'ACTIVE',
      },
    })
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    await prisma.account.create({ data: { type: 'CUSTOMER', customerId: customer.id, currencyId: usd.id } })
    const merchant = await prisma.merchant.findFirstOrThrow()
    const goodsType = await prisma.goodsType.findFirstOrThrow()

    const receiving = await prisma.receiving.create({
      data: {
        receivingNumber: `RCV-WF-${suffix}`,
        customerId: customer.id,
        merchantId: merchant.id,
        goodsTypeId: goodsType.id,
        description: 'Workflow integration receiving',
        parcels: 2,
        pieces: 4,
        weightKg: '10.500',
        goodsInvoiceValue: '250.00',
        goodsCurrencyId: usd.id,
        goodsPaymentStatus: 'UNPAID',
        receivedAt: new Date(),
        status: 'RECEIVED',
        createdById: turkeyOps.id,
        customerParcelSeq: 1,
      },
    })

    const shipment = await prisma.shipment.create({
      data: {
        shipmentNumber: `SHP-WF-${suffix}`,
        receivingId: receiving.id,
        customerId: customer.id,
        merchantId: merchant.id,
        method: 'AIR',
        goodsTypeId: goodsType.id,
        description: receiving.description,
        parcels: receiving.parcels,
        pieces: receiving.pieces,
        weightKg: receiving.weightKg,
        goodsValue: receiving.goodsInvoiceValue,
        goodsCurrencyId: usd.id,
        shippingRatePerKg: '4.50',
        baseShippingCharge: '47.25',
        finalShippingCharge: '47.25',
        shippingCurrencyId: usd.id,
        status: 'WAITING_FOR_LOAD',
        receivedAt: receiving.receivedAt,
        createdById: turkeyOps.id,
        customerNameSnapshot: customer.name,
        customerCodeSnapshot: customer.code,
      },
    })

    const load = await prisma.load.create({
      data: {
        loadNumber: `AIR-WF-${suffix}`,
        method: 'AIR',
        origin: 'Istanbul',
        destination: 'Beirut',
        status: 'ON_THE_WAY',
        createdById: turkeyOps.id,
      },
    })

    await prisma.shipment.update({
      where: { id: shipment.id },
      data: { loadId: load.id, status: 'ON_THE_WAY' },
    })

    await prisma.load.update({ where: { id: load.id }, data: { status: 'ARRIVED' } })

    const first = await processLoadArrival(prisma, load.id, lebanonOps.id, `wf-arrival-${suffix}`)
    expect(first.created.length).toBe(1)
    expect(first.idempotent).toBe(false)

    const second = await processLoadArrival(prisma, load.id, lebanonOps.id, `wf-arrival-${suffix}`)
    expect(second.idempotent).toBe(true)
    expect(second.created.length).toBe(0)

    const deliveryCount = await prisma.delivery.count({ where: { shipmentId: shipment.id } })
    expect(deliveryCount).toBe(1)

    const delivery = await prisma.delivery.findUniqueOrThrow({ where: { shipmentId: shipment.id } })
    await prisma.delivery.update({
      where: { id: delivery.id },
      data: {
        driverId: driverUser.driverId,
        deliveryStatus: 'OUT_FOR_DELIVERY',
        assignedAt: new Date(),
        outForDeliveryAt: new Date(),
      },
    })

    const due = money(delivery.amountDue.toString())
    const half = money(due.div(2))
    await recordCollection(prisma, {
      deliveryId: delivery.id,
      amount: half.toString(),
      paymentMethod: 'CASH',
      createdById: lebanonOps.id,
      clientMutationId: `wf-col-1-${suffix}`,
    })

    const partial = await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })
    expect(partial.paymentStatus).toBe('PARTIAL')

    const remaining = money(due.minus(partial.amountCollected.toString()))
    await recordCollection(prisma, {
      deliveryId: delivery.id,
      amount: remaining.toString(),
      paymentMethod: 'CASH',
      createdById: lebanonOps.id,
      clientMutationId: `wf-col-2-${suffix}`,
    })

    const paid = await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })
    expect(paid.paymentStatus).toBe('PAID')

    const account = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
    const balance = await getAccountBalance(prisma, account.id)
    expect(money(balance.balance).eq(0)).toBe(true)

    await prisma.collection.deleteMany({ where: { deliveryId: delivery.id } })
    // Money entries are permanent (database trigger); test clean-up switches the guard off for this one transaction.
    await prisma.$transaction([prisma.$executeRaw`SELECT set_config('ship_erp.maintenance', 'on', true)`, prisma.ledgerEntry.deleteMany({ where: { account: { customerId: customer.id } } })])
    await prisma.delivery.delete({ where: { id: delivery.id } })
    await prisma.shipment.delete({ where: { id: shipment.id } })
    await prisma.load.delete({ where: { id: load.id } })
    await prisma.receiving.delete({ where: { id: receiving.id } })
    await prisma.account.deleteMany({ where: { customerId: customer.id } })
    await prisma.customer.delete({ where: { id: customer.id } })
  })
})
