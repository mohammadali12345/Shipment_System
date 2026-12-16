import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { d, money, weight } from '../utils/decimal.js'

const prisma = new PrismaClient()
const runIntegration = process.env.RUN_DB_INTEGRATION === '1'

describe.skipIf(!runIntegration)('decimal persistence (PostgreSQL)', () => {
  beforeAll(async () => {
    await prisma.$connect()
  })

  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('persists money and weight without float corruption', async () => {
    const [usd, lbp, tryCur] = await Promise.all([
      prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } }),
      prisma.currency.findUniqueOrThrow({ where: { code: 'LBP' } }),
      prisma.currency.findUniqueOrThrow({ where: { code: 'TRY' } }),
    ])

    const turkeyOps = await prisma.user.findUniqueOrThrow({ where: { email: 'turkey@dev.shiperp.local' } })
    const customer = await prisma.customer.findFirstOrThrow()
    const merchant = await prisma.merchant.findFirstOrThrow()
    const goodsType = await prisma.goodsType.findFirstOrThrow()

    const receivingNumber = `RCV-DEC-${Date.now()}`
    const weightKg = weight('12.345')
    const usdAmount = money('123.45')
    const lbpAmount = money('999999.99')
    const tryAmount = money('4567.89')

    const existingCount = await prisma.receiving.count({ where: { customerId: customer.id } })
    const receiving = await prisma.receiving.create({
      data: {
        receivingNumber,
        customerId: customer.id,
        merchantId: merchant.id,
        goodsTypeId: goodsType.id,
        description: 'Decimal integration test receiving',
        parcels: 1,
        pieces: 1,
        weightKg: weightKg.toString(),
        goodsInvoiceValue: usdAmount.toString(),
        goodsCurrencyId: usd.id,
        goodsPaymentStatus: 'UNPAID',
        receivedAt: new Date(),
        status: 'RECEIVED',
        createdById: turkeyOps.id,
        customerParcelSeq: existingCount + 1,
      },
    })

    const stored = await prisma.receiving.findUniqueOrThrow({ where: { id: receiving.id } })
    expect(stored.weightKg.toString()).toBe('12.345')
    expect(stored.goodsInvoiceValue.toString()).toBe('123.45')

    const accounts = await Promise.all([
      prisma.account.create({ data: { type: 'INTERNAL', currencyId: usd.id } }),
      prisma.account.create({ data: { type: 'INTERNAL', currencyId: lbp.id } }),
      prisma.account.create({ data: { type: 'INTERNAL', currencyId: tryCur.id } }),
    ])

    const financeUser = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const amounts = [usdAmount, lbpAmount, tryAmount]
    for (let i = 0; i < accounts.length; i++) {
      await prisma.ledgerEntry.create({
        data: {
          accountId: accounts[i].id,
          entryNumber: `LED-DEC-${Date.now()}-${i}`,
          type: 'ADJUSTMENT',
          referenceType: 'MANUAL',
          description: 'Decimal test entry',
          debit: amounts[i].toString(),
          credit: '0',
          currencyId: accounts[i].currencyId,
          occurredAt: new Date(),
          createdById: financeUser.id,
        },
      })
    }

    const ledger = await prisma.ledgerEntry.findMany({
      where: { accountId: { in: accounts.map((a) => a.id) } },
      orderBy: { createdAt: 'asc' },
    })

    expect(ledger[0].debit.toString()).toBe('123.45')
    expect(ledger[1].debit.toString()).toBe('999999.99')
    expect(ledger[2].debit.toString()).toBe('4567.89')

    expect(ledger[0].currencyId).not.toBe(ledger[1].currencyId)
    expect(ledger[1].currencyId).not.toBe(ledger[2].currencyId)

    const jsFloatTrap = 0.1 + 0.2
    expect(money(jsFloatTrap).toFixed(2)).toBe('0.30')
    expect(d(stored.goodsInvoiceValue.toString()).eq(usdAmount)).toBe(true)

    // Money entries are permanent (database trigger); test clean-up switches the guard off for this one transaction.
    await prisma.$transaction([prisma.$executeRaw`SELECT set_config('ship_erp.maintenance', 'on', true)`, prisma.ledgerEntry.deleteMany({ where: { accountId: { in: accounts.map((a) => a.id) } } })])
    await prisma.account.deleteMany({ where: { id: { in: accounts.map((a) => a.id) } } })
    await prisma.receiving.delete({ where: { id: receiving.id } })
  })
})
