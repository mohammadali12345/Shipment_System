import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { listCustomers, getCustomerDetail } from '../services/master/customerService.js'
import { listReceivings, createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { listShipments, getLoadDetail, listLoads } from '../services/operations/shipmentLoadService.js'
import { recordCharge } from '../services/finance/financeService.js'
import { money } from '../utils/decimal.js'

const prisma = new PrismaClient()
const runIntegration = process.env.RUN_DB_INTEGRATION === '1'

describe.skipIf(!runIntegration)('phase G API enhancements (PostgreSQL)', () => {
  beforeAll(async () => {
    await prisma.$connect()
  })

  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('filters customers by outstanding balance server-side (multi-currency ledger)', async () => {
    const suffix = Date.now()
    const userId = (await prisma.user.findFirstOrThrow()).id

    const outstandingCustomer = await prisma.customer.create({
      data: { code: `C-OUT-${suffix}`, name: `Outstanding ${suffix}`, phone: '+961 71111111', status: 'ACTIVE' },
    })
    const clearCustomer = await prisma.customer.create({
      data: { code: `C-CLR-${suffix}`, name: `Clear ${suffix}`, phone: '+961 72222222', status: 'ACTIVE' },
    })

    const outAccount = await prisma.account.create({
      data: {
        type: 'CUSTOMER',
        customerId: outstandingCustomer.id,
        currencyId: (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id,
      },
    })
    await prisma.account.create({
      data: {
        type: 'CUSTOMER',
        customerId: clearCustomer.id,
        currencyId: (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id,
      },
    })

    await recordCharge(prisma, {
      accountId: outAccount.id,
      amount: '50.00',
      description: 'Test charge USD',
      createdById: userId,
    })

    const outstanding = await listCustomers(prisma, {
      page: 1,
      pageSize: 100,
      skip: 0,
      take: 100,
      balanceFilter: 'outstanding',
    })
    expect(outstanding.data.some((c) => c.id === outstandingCustomer.id)).toBe(true)
    expect(outstanding.data.some((c) => c.id === clearCustomer.id)).toBe(false)

    const clear = await listCustomers(prisma, {
      page: 1,
      pageSize: 100,
      skip: 0,
      take: 100,
      balanceFilter: 'clear',
    })
    expect(clear.data.some((c) => c.id === clearCustomer.id)).toBe(true)
    expect(clear.data.some((c) => c.id === outstandingCustomer.id)).toBe(false)
  })

  it('returns customer detail with per-currency summary and ledger running balance', async () => {
    const suffix = Date.now()
    const userId = (await prisma.user.findFirstOrThrow()).id
    const customer = await prisma.customer.create({
      data: { code: `C-DTL-${suffix}`, name: `Detail ${suffix}`, phone: '+961 73333333', status: 'ACTIVE' },
    })
    const account = await prisma.account.create({
      data: {
        type: 'CUSTOMER',
        customerId: customer.id,
        currencyId: (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id,
      },
    })

    await recordCharge(prisma, {
      accountId: account.id,
      amount: '25.00',
      description: 'Charge',
      createdById: userId,
    })
    const { recordPayment } = await import('../services/finance/financeService.js')
    await recordPayment(prisma, {
      accountId: account.id,
      amount: '10.00',
      paymentMethod: 'Bank Transfer',
      cashboxAccountId: (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currency: { code: 'USD' }, label: { contains: 'Lebanon', mode: 'insensitive' } }, orderBy: { createdAt: 'asc' } })).id,
      createdById: userId,
    })

    const detail = await getCustomerDetail(prisma, customer.id)
    expect(detail.summary.balancesByCurrency.length).toBeGreaterThan(0)
    expect(detail.ledgerEntries[0]?.runningBalance).toBeDefined()
    expect(money(detail.ledgerEntries[0]!.runningBalance).toFixed(2)).toBe('15.00')
  })

  it('returns receiving list summary respecting filters', async () => {
    const result = await listReceivings(prisma, {
      page: 1,
      pageSize: 10,
      skip: 0,
      take: 10,
    })
    expect(result.summary).toMatchObject({
      receivedToday: expect.any(Number),
      waitingForShipment: expect.any(Number),
      totalParcels: expect.any(Number),
      totalWeightKg: expect.any(String),
    })
  })

  it('returns shipment list summary and load profit by currency', async () => {
    const shipmentList = await listShipments(prisma, { page: 1, pageSize: 5, skip: 0, take: 5 })
    expect(shipmentList.summary.total).toBeGreaterThanOrEqual(0)

    const loads = await listLoads(prisma, { page: 1, pageSize: 1, skip: 0, take: 1 })
    if (loads.data[0]) {
      const detail = await getLoadDetail(prisma, loads.data[0].id)
      expect(detail.derived.profitByCurrency).toBeDefined()
      expect(Array.isArray(detail.derived.revenueByCurrency)).toBe(true)
    }
  })

  it('createShipmentFromReceiving rejects duplicate conversion', async () => {
    const suffix = Date.now()
    const turkeyOps = await prisma.user.findUniqueOrThrow({ where: { email: 'turkey@dev.shiperp.local' } })
    const customer = await prisma.customer.create({
      data: { code: `C-SHP-${suffix}`, name: `Ship ${suffix}`, phone: '+961 74444444', status: 'ACTIVE' },
    })
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const merchant = await prisma.merchant.findFirstOrThrow()
    const goodsType = await prisma.goodsType.findFirstOrThrow()

    const receiving = await createReceiving(prisma, {
      customerId: customer.id,
      merchantId: merchant.id,
      goodsTypeId: goodsType.id,
      description: 'Phase G receiving',
      parcels: 1,
      pieces: 1,
      weightKg: '5.000',
      goodsInvoiceValue: '100.00',
      goodsCurrencyId: usd.id,
      createdById: turkeyOps.id,
    })

    const shipment = await createShipmentFromReceiving(prisma, receiving.id, {
      method: 'AIR',
      shippingCurrencyId: usd.id,
      createdById: turkeyOps.id,
      clientMutationId: `pg-shp-${suffix}`,
    })
    expect(shipment.shipmentNumber).toBeTruthy()

    await expect(
      createShipmentFromReceiving(prisma, receiving.id, {
        method: 'AIR',
        shippingCurrencyId: usd.id,
        createdById: turkeyOps.id,
      }),
    ).rejects.toMatchObject({ code: 'SHIPMENT_ALREADY_EXISTS' })
  })
})
