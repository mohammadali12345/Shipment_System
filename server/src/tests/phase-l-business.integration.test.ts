import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildApp } from '../app.js'
import type { FastifyInstance } from 'fastify'
import { getAccountBalance } from '../services/finance/ledger.js'
import { createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { recordCollection } from '../services/finance/ledger.js'
import { createExpense } from '../services/finance/financeService.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()

describe.skipIf(!runIntegration)('phase L business requirements (PostgreSQL)', () => {
  let app: FastifyInstance
  let ownerToken: string

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
    await prisma.$connect()
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'owner@dev.shiperp.local', password: TEST_PASSWORD },
    })
    ownerToken = (login.json() as { token: string }).token
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('uses customer-specific shipping rate on shipment create', async () => {
    const suffix = Date.now()
    const turkey = await prisma.user.findUniqueOrThrow({ where: { email: 'turkey@dev.shiperp.local' } })
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const merchant = await prisma.merchant.findFirstOrThrow()
    const goodsType = await prisma.goodsType.findFirstOrThrow()

    const customer = await prisma.customer.create({
      data: {
        code: `C-L-${suffix}`,
        name: `L Rate ${suffix}`,
        phone: `+9617${String(suffix).slice(-7)}`,
        seaShippingRatePerKg: '6.50',
      },
    })
    await prisma.account.create({ data: { type: 'CUSTOMER', customerId: customer.id, currencyId: usd.id } })

    const receiving = await createReceiving(prisma, {
      customerId: customer.id,
      merchantId: merchant.id,
      goodsTypeId: goodsType.id,
      description: 'L test goods',
      parcels: 1,
      pieces: 1,
      weightKg: '10',
      goodsInvoiceValue: '100',
      goodsCurrencyId: usd.id,
      goodsPaymentArrangement: 'DEPOSIT_PARTIAL',
      goodsAmountPaid: '40',
      externalDocumentNumber: `DOC-${suffix}`,
      createdById: turkey.id,
    })

    const shipment = await createShipmentFromReceiving(prisma, receiving.id, {
      method: 'SEA',
      shippingCurrencyId: usd.id,
      createdById: turkey.id,
    })

    expect(Number(shipment.shippingRatePerKg)).toBe(6.5)
    expect(shipment.shippingRateSource).toBe('CUSTOMER')
    expect(receiving.externalDocumentNumber).toBe(`DOC-${suffix}`)
  })

  it('posts driver holding balance on collection separate from customer credit', async () => {
    const delivery = await prisma.delivery.findFirstOrThrow({
      where: { driverId: { not: null }, paymentStatus: { in: ['UNPAID', 'PARTIAL'] } },
      include: { driver: true },
    })
    const driverAccount = await prisma.account.findFirstOrThrow({ where: { driverId: delivery.driverId! } })
    const before = await getAccountBalance(prisma, driverAccount.id)
    const lebanon = await prisma.user.findUniqueOrThrow({ where: { email: 'lebanon@dev.shiperp.local' } })
    const remaining = Number(delivery.amountDue) - Number(delivery.amountCollected)
    const amount = remaining > 1 ? '1.00' : remaining.toFixed(2)
    if (Number(amount) <= 0) return

    await recordCollection(prisma, {
      deliveryId: delivery.id,
      amount,
      paymentMethod: 'CASH',
      createdById: lebanon.id,
      clientMutationId: `l-col-${Date.now()}`,
    })

    const after = await getAccountBalance(prisma, driverAccount.id)
    expect(after.balance.minus(before.balance).toFixed(2)).toBe(amount)
  })

  it('GET /api/debts returns open balances', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/debts?page=1&pageSize=10',
      headers: { authorization: `Bearer ${ownerToken}` },
    })
    expect(res.statusCode).toBe(200)
    const body = res.json() as { data: unknown[] }
    expect(Array.isArray(body.data)).toBe(true)
  })

  it('records Turkey and Lebanon office expenses', async () => {
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const suffix = Date.now()

    const tr = await createExpense(prisma, {
      category: 'WAREHOUSE',
      office: 'TURKEY',
      amount: '11.00',
      currencyId: usd.id,
      expenseDate: new Date(),
      description: `Turkey exp ${suffix}`,
      createdById: finance.id,
      clientMutationId: `l-tr-${suffix}`,
    })
    const lb = await createExpense(prisma, {
      category: 'CUSTOMS',
      office: 'LEBANON',
      amount: '12.00',
      currencyId: usd.id,
      expenseDate: new Date(),
      description: `Lebanon exp ${suffix}`,
      createdById: finance.id,
      clientMutationId: `l-lb-${suffix}`,
    })
    expect(tr.office).toBe('TURKEY')
    expect(lb.office).toBe('LEBANON')
  })
})
