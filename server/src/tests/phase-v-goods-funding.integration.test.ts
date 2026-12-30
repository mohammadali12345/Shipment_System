/**
 * Goods funding and commission. Isolated database only.
 * Worked example: goods 2,000; customer pays the merchant 1,000 directly; we fund 1,000; commission 1%.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { ALL_PERMISSIONS } from '../auth/permissions.js'
import { createCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { createReceiving } from '../services/operations/receivingService.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
import { getAccountBalance } from '../services/finance/ledger.js'
import { recordPayment } from '../services/finance/financeService.js'
import { getReport } from '../services/analytics/reportService.js'
import { money } from '../utils/decimal.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `PHASE-V-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(!runIntegration)('Goods funding and commission (isolated database)', () => {
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  let ownerId = ''
  let turkeyId = ''
  let usdId = ''
  let goodsTypeId = ''
  let cashboxId = ''
  let turkeyBoxId = ''
  let originalDefault: unknown = undefined

  const bal = async (id: string) => (await getAccountBalance(prisma, id)).balance.toFixed(2)
  const call = (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } })

  async function setup(goodsValue: string) {
    const customer = await createCustomer(prisma, {
      name: uid('cust'), phone: '+96170000000', userId: ownerId, clientMutationId: uid('c'),
    })
    const merchant = await createMerchant(prisma, { name: uid('merch'), userId: ownerId })
    const receiving = await createReceiving(prisma, {
      customerId: customer.id, merchantId: merchant.id, goodsTypeId, description: uid('goods'), parcels: 1, pieces: 1,
      weightKg: '10.000', goodsInvoiceValue: goodsValue, goodsCurrencyId: usdId, createdById: turkeyId, clientMutationId: uid('rcv'),
    })
    const customerAccount = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
    const merchantAccount = await prisma.account.findFirstOrThrow({ where: { merchantId: merchant.id } })
    return { customer, merchant, receiving, customerAccount, merchantAccount }
  }

  async function profit() {
    const report = await getReport(prisma, 'company-profit', {}, ALL_PERMISSIONS, { page: 1, pageSize: 100, skip: 0, take: 100 })
    const row = (report.data as Array<Record<string, string>>).find((r) => r.currency === 'USD')
    return {
      shippingCollected: money(row?.shippingCollected ?? '0'),
      commissionEarned: money(row?.commissionEarned ?? '0'),
      goodsCollected: money(row?.goodsCollected ?? '0'),
      profit: money(row?.profit ?? '0'),
    }
  }

  beforeAll(async () => {
    await prisma.$connect()
    const [{ current_database: db }] = await prisma.$queryRaw<Array<{ current_database: string }>>`SELECT current_database()`
    if (db === 'ship_erp') throw new Error('Refusing to run against the business database.')
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin', 'turkey']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
    ownerId = (await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })).id
    turkeyId = (await prisma.user.findUniqueOrThrow({ where: { email: 'turkey@dev.shiperp.local' } })).id
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    usdId = usd.id
    goodsTypeId = (await prisma.goodsType.findFirstOrThrow()).id
    turkeyBoxId = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd.id, label: { contains: 'Turkey', mode: 'insensitive' } } })).id
    cashboxId = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd.id, label: { contains: 'Lebanon', mode: 'insensitive' } } })).id
    originalDefault = (await prisma.appSetting.findUnique({ where: { key: 'goodsCommissionPercent' } }))?.value
  })

  afterAll(async () => {
    if (originalDefault === undefined) await prisma.appSetting.deleteMany({ where: { key: 'goodsCommissionPercent' } })
    else await prisma.appSetting.update({ where: { key: 'goodsCommissionPercent' }, data: { value: originalDefault as object } })
    await app.close()
    await prisma.$disconnect()
  })

  it('the worked example: goods 2,000, customer paid 1,000 direct, we fund 1,000, 1% commission', async () => {
    const { receiving, customerAccount, merchantAccount } = await setup('2000.00')
    await confirmGoodsPayment(prisma, receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '1000.00', commissionPercent: '1', createdById: ownerId })
    // Customer owes the funded 1,000 plus 10 commission. The 1,000 the customer paid the merchant is never posted.
    expect(await bal(customerAccount.id)).toBe('1010.00')
    // We owe the merchant only what we funded.
    expect(await bal(merchantAccount.id)).toBe('1000.00')
    const row = await prisma.receiving.findUniqueOrThrow({ where: { id: receiving.id } })
    expect(money(row.goodsFundedAmount!.toString()).toFixed(2)).toBe('1000.00')
    expect(row.goodsCommissionAmount!.toString()).toBe('10')
    // Exactly one commission line, one goods charge on the customer, one on the merchant.
    expect(await prisma.ledgerEntry.count({ where: { accountId: customerAccount.id, type: 'COMMISSION' } })).toBe(1)
    expect(await prisma.ledgerEntry.count({ where: { accountId: customerAccount.id, type: 'GOODS_CHARGE' } })).toBe(1)
    expect(await prisma.ledgerEntry.count({ where: { accountId: merchantAccount.id } })).toBe(1)
    // The commission entry on this account is exactly $10.
    const commissionEntry = await prisma.ledgerEntry.findFirstOrThrow({ where: { accountId: customerAccount.id, type: 'COMMISSION' } })
    expect(money(commissionEntry.debit.toString()).toFixed(2)).toBe('10.00')
    // Cannot be posted twice.
    await expect(confirmGoodsPayment(prisma, receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '1000.00', commissionPercent: '1', createdById: ownerId }))
      .rejects.toMatchObject({ code: 'GOODS_ALREADY_POSTED' })
    expect(await bal(customerAccount.id)).toBe('1010.00')
  })

  it('paying the merchant moves cash and reduces what we owe; the customer paying us later does not count as income or change the commission', async () => {
    const { receiving, customerAccount, merchantAccount } = await setup('2000.00')
    const cashBefore = await bal(turkeyBoxId)
    await confirmGoodsPayment(prisma, receiving.id, {
      responsibility: 'COMPANY_ADVANCES', fundedAmount: '1000.00', commissionPercent: '1', companyPaidNow: '300.00', cashboxAccountId: turkeyBoxId, createdById: ownerId,
    })
    expect(await bal(merchantAccount.id)).toBe('700.00')
    expect(money(cashBefore).minus(await bal(turkeyBoxId)).toFixed(2)).toBe('300.00')
    expect((await prisma.receiving.findUniqueOrThrow({ where: { id: receiving.id } })).goodsPaymentStatus).toBe('PARTIAL')

    const before = await profit()
    const commissionCountBefore = await prisma.ledgerEntry.count({ where: { accountId: customerAccount.id, type: 'COMMISSION' } })
    await recordPayment(prisma, {
      accountId: customerAccount.id, amount: '1010.00', paymentMethod: 'CASH', cashboxAccountId: cashboxId, appliesTo: 'GOODS', createdById: ownerId, clientMutationId: uid('pay'),
    })
    expect(await bal(customerAccount.id)).toBe('0.00')
    // Cash received for goods is pass-through: no new commission entries on this customer account.
    expect(await prisma.ledgerEntry.count({ where: { accountId: customerAccount.id, type: 'COMMISSION' } })).toBe(commissionCountBefore)
    const after = await profit()
    // goodsCollected increases by the full payment amount.
    expect(after.goodsCollected.minus(before.goodsCollected).toFixed(2)).toBe('1010.00')
  })

  it('commission is only on the funded part, 0% is allowed, and a fully funded invoice works as before', async () => {
    const zero = await setup('500.00')
    await confirmGoodsPayment(prisma, zero.receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '200.00', commissionPercent: '0', createdById: ownerId })
    expect(await bal(zero.customerAccount.id)).toBe('200.00')
    expect(await prisma.ledgerEntry.count({ where: { accountId: zero.customerAccount.id, type: 'COMMISSION' } })).toBe(0)

    const rounding = await setup('1000.00')
    await confirmGoodsPayment(prisma, rounding.receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '333.33', commissionPercent: '2.5', createdById: ownerId })
    // 333.33 x 2.5% = 8.33325 -> 8.33
    expect(await bal(rounding.customerAccount.id)).toBe('341.66')

    const legacy = await setup('1000.00')
    await confirmGoodsPayment(prisma, legacy.receiving.id, { responsibility: 'COMPANY_ADVANCES', createdById: ownerId })
    expect(await bal(legacy.customerAccount.id)).toBe('1000.00')
    expect(await bal(legacy.merchantAccount.id)).toBe('1000.00')
    expect(await prisma.ledgerEntry.count({ where: { accountId: legacy.customerAccount.id, type: 'COMMISSION' } })).toBe(0)
  })

  it('bad amounts are refused and nothing is posted', async () => {
    const { receiving, customerAccount } = await setup('100.00')
    const base = { responsibility: 'COMPANY_ADVANCES' as const, createdById: ownerId }
    await expect(confirmGoodsPayment(prisma, receiving.id, { ...base, fundedAmount: '100.01' })).rejects.toMatchObject({ code: 'FUNDING_EXCEEDS_INVOICE' })
    await expect(confirmGoodsPayment(prisma, receiving.id, { ...base, fundedAmount: '0' })).rejects.toMatchObject({ code: 'INVALID_AMOUNT' })
    await expect(confirmGoodsPayment(prisma, receiving.id, { ...base, fundedAmount: '50', commissionPercent: '101' })).rejects.toMatchObject({ code: 'INVALID_COMMISSION' })
    await expect(confirmGoodsPayment(prisma, receiving.id, { ...base, fundedAmount: '50', companyPaidNow: '60', cashboxAccountId: cashboxId })).rejects.toMatchObject({ code: 'PAYMENT_EXCEEDS_INVOICE' })
    await expect(confirmGoodsPayment(prisma, receiving.id, { responsibility: 'CUSTOMER_DIRECT', fundedAmount: '10', createdById: ownerId })).rejects.toMatchObject({ code: 'FUNDING_NOT_ALLOWED' })
    expect(await bal(customerAccount.id)).toBe('0.00')
    expect((await prisma.receiving.findUniqueOrThrow({ where: { id: receiving.id } })).goodsPostedAt).toBeNull()
  })

  it('the Admin sets the standard commission (0 to 100); staff cannot use another percentage', async () => {
    expect((await call('turkey', 'PATCH', '/api/settings/general/goodsCommissionPercent', { value: 3 })).statusCode).toBe(403)
    expect((await call('admin', 'PATCH', '/api/settings/general/goodsCommissionPercent', { value: 150 })).statusCode).toBe(422)
    expect((await call('admin', 'PATCH', '/api/settings/general/goodsCommissionPercent', { value: 'abc' })).statusCode).toBe(422)
    expect((await call('admin', 'PATCH', '/api/settings/general/goodsCommissionPercent', { value: 2 })).statusCode).toBe(200)
    expect((await call('turkey', 'GET', '/api/goods-commission')).json()).toEqual({ percent: 2 })

    const a = await setup('400.00')
    const own = await call('turkey', 'POST', `/api/receivings/${a.receiving.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '100.00', commissionPercent: 0 })
    expect(own.statusCode).toBe(403)
    expect((await prisma.receiving.findUniqueOrThrow({ where: { id: a.receiving.id } })).goodsPostedAt).toBeNull()
    const standard = await call('turkey', 'POST', `/api/receivings/${a.receiving.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '100.00', commissionPercent: 2 })
    expect(standard.statusCode, JSON.stringify(standard.json())).toBe(200)
    expect(await bal(a.customerAccount.id)).toBe('102.00')

    const b = await setup('400.00')
    const adminZero = await call('admin', 'POST', `/api/receivings/${b.receiving.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '100.00', commissionPercent: 0 })
    expect(adminZero.statusCode).toBe(200)
    expect(await bal(b.customerAccount.id)).toBe('100.00')
    // Set the standard back to 1% for the other tests.
    await call('admin', 'PATCH', '/api/settings/general/goodsCommissionPercent', { value: 1 })
  })
})
