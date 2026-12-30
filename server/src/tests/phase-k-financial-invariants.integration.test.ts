import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildApp } from '../app.js'
import type { FastifyInstance } from 'fastify'
import {
  createTransfer,
  recordCharge,
  recordPayment,
} from '../services/finance/financeService.js'
import { recordCollection, getAccountBalance } from '../services/finance/ledger.js'
import { getReport } from '../services/analytics/reportService.js'
import { processLoadArrival } from '../services/operations/loadService.js'
import { money } from '../utils/decimal.js'
import { TEST_PASSWORD } from './testPassword.js'
import { fundAllCashboxes } from './testFunding.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()

async function login(app: FastifyInstance, email = 'owner@dev.shiperp.local') {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password: TEST_PASSWORD },
  })
  expect(res.statusCode).toBe(200)
  return res.json() as { token: string }
}

describe.skipIf(!runIntegration)('phase K18 financial invariants (PostgreSQL)', () => {
  let app: FastifyInstance
  let ownerToken: string

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
    await prisma.$connect()
    await fundAllCashboxes(prisma)
    ownerToken = (await login(app)).token
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('same-currency transfer creates exactly two paired ledger entries; cross-currency rejected', async () => {
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const tryCurrency = await prisma.currency.findUniqueOrThrow({ where: { code: 'TRY' } })
    const suffix = Date.now()

    const customerA = await prisma.customer.create({
      data: { code: `C-K18-A-${suffix}`, name: `K18 A ${suffix}`, phone: '+961 70010001', status: 'ACTIVE' },
    })
    const customerB = await prisma.customer.create({
      data: { code: `C-K18-B-${suffix}`, name: `K18 B ${suffix}`, phone: '+961 70010002', status: 'ACTIVE' },
    })
    const customerTry = await prisma.customer.create({
      data: { code: `C-K18-T-${suffix}`, name: `K18 TRY ${suffix}`, phone: '+961 70010003', status: 'ACTIVE' },
    })

    const fromAccount = await prisma.account.create({
      data: { type: 'CUSTOMER', customerId: customerA.id, currencyId: usd.id },
    })
    const toAccount = await prisma.account.create({
      data: { type: 'CUSTOMER', customerId: customerB.id, currencyId: usd.id },
    })
    const tryAccount = await prisma.account.create({
      data: { type: 'CUSTOMER', customerId: customerTry.id, currencyId: tryCurrency.id },
    })

    const transfer = await createTransfer(prisma, {
      fromAccountId: fromAccount.id,
      toAccountId: toAccount.id,
      amount: '25.00',
      createdById: finance.id,
      clientMutationId: `k18-trf-${suffix}`,
    })

    const entries = await prisma.ledgerEntry.findMany({
      where: { referenceType: 'TRANSFER', referenceId: transfer.id },
    })
    expect(entries).toHaveLength(2)
    expect(entries.some((e) => e.accountId === fromAccount.id && money(e.credit).eq(25))).toBe(true)
    expect(entries.some((e) => e.accountId === toAccount.id && money(e.debit).eq(25))).toBe(true)

    await expect(
      createTransfer(prisma, {
        fromAccountId: fromAccount.id,
        toAccountId: tryAccount.id,
        amount: '5.00',
        createdById: finance.id,
        clientMutationId: `k18-trf-x-${suffix}`,
      }),
    ).rejects.toMatchObject({ code: 'TRANSFER_CURRENCY_MISMATCH', statusCode: 422 })
  })

  it('ledger has no public update/delete; corrections add new charge/payment entries', async () => {
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const account = await prisma.account.findFirstOrThrow({ where: { type: 'CUSTOMER' } })
    const suffix = Date.now()

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/accounts/${account.id}/ledger/fake-entry-id`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { debit: '0' },
    })
    expect([404, 405]).toContain(patchRes.statusCode)

    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/accounts/${account.id}/ledger/fake-entry-id`,
      headers: { authorization: `Bearer ${ownerToken}` },
    })
    expect([404, 405]).toContain(deleteRes.statusCode)

    const beforeCount = await prisma.ledgerEntry.count({ where: { accountId: account.id } })

    await recordCharge(prisma, {
      accountId: account.id,
      amount: '3.00',
      description: `K18 correction charge ${suffix}`,
      createdById: finance.id,
      clientMutationId: `k18-chg-${suffix}`,
    })
    await recordPayment(prisma, {
      accountId: account.id,
      amount: '1.00',
      paymentMethod: 'Bank Transfer',
      cashboxAccountId: (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: account.currencyId, label: { contains: account.type === 'MERCHANT' ? 'Turkey' : 'Lebanon' } } })).id,
      notes: `K18 correction payment ${suffix}`,
      createdById: finance.id,
      clientMutationId: `k18-pay-${suffix}`,
    })

    const afterCount = await prisma.ledgerEntry.count({ where: { accountId: account.id } })
    expect(afterCount).toBe(beforeCount + 2)
  })

  it('collection with same clientMutationId does not duplicate', async () => {
    const lebanon = await prisma.user.findUniqueOrThrow({ where: { email: 'lebanon@dev.shiperp.local' } })
    const suffix = Date.now()
    const customer = await prisma.customer.create({
      data: { code: `C-K18-COL-${suffix}`, name: `K18 Col ${suffix}`, phone: '+961 70011000', status: 'ACTIVE' },
    })
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const merchant = await prisma.merchant.findFirstOrThrow()
    const goodsType = await prisma.goodsType.findFirstOrThrow()
    const shipment = await prisma.shipment.create({
      data: {
        shipmentNumber: `SHP-K18-COL-${suffix}`,
        customerId: customer.id,
        merchantId: merchant.id,
        method: 'AIR',
        goodsTypeId: goodsType.id,
        description: 'K18 collection idempotency',
        parcels: 1,
        pieces: 1,
        weightKg: '2.000',
        goodsValue: '10.00',
        goodsCurrencyId: usd.id,
        shippingRatePerKg: '4.50',
        baseShippingCharge: '9.00',
        finalShippingCharge: '9.00',
        shippingCurrencyId: usd.id,
        status: 'READY_FOR_DELIVERY',
        receivedAt: new Date(),
        createdById: lebanon.id,
        customerNameSnapshot: customer.name,
        customerCodeSnapshot: customer.code,
      },
    })
    const delivery = await prisma.delivery.create({
      data: {
        deliveryNumber: `DEL-K18-COL-${suffix}`,
        shipmentId: shipment.id,
        customerId: customer.id,
        amountDue: '9.00',
        amountCollected: '0',
        currencyId: usd.id,
        deliveryStatus: 'READY',
        paymentStatus: 'UNPAID',
      },
    })

    const mutationId = `k18-col-${suffix}`
    const first = await recordCollection(prisma, {
      deliveryId: delivery.id,
      amount: '5.00',
      paymentMethod: 'Bank Transfer',
      createdById: lebanon.id,
      clientMutationId: mutationId,
      cashboxAccountId: (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd.id, label: { contains: 'Lebanon', mode: 'insensitive' } } })).id,
    })
    const second = await recordCollection(prisma, {
      deliveryId: delivery.id,
      amount: '5.00',
      paymentMethod: 'Bank Transfer',
      createdById: lebanon.id,
      clientMutationId: mutationId,
      cashboxAccountId: (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd.id, label: { contains: 'Lebanon', mode: 'insensitive' } } })).id,
    })
    expect(second.id).toBe(first.id)
    expect(await prisma.collection.count({ where: { clientMutationId: mutationId } })).toBe(1)
  })

  it('customer create with same clientMutationId does not duplicate', async () => {
    const mutationId = `k18-cust-${Date.now()}`
    const phone = `9617${String(Date.now()).slice(-7)}`
    const payload = {
      name: `K18 Customer ${Date.now()}`,
      phone,
      clientMutationId: mutationId,
    }
    const first = await app.inject({
      method: 'POST',
      url: '/api/customers',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload,
    })
    const second = await app.inject({
      method: 'POST',
      url: '/api/customers',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload,
    })
    expect(first.statusCode).toBe(200)
    expect(second.statusCode).toBe(200)
    expect((first.json() as { id: string }).id).toBe((second.json() as { id: string }).id)
    expect(await prisma.customer.count({ where: { clientMutationId: mutationId } })).toBe(1)
  })

  it('settlement stores balances in the settled account currency (no cross-currency settlement field)', async () => {
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const account = await prisma.account.findFirstOrThrow({ where: { type: 'DRIVER' } })
    const balance = await getAccountBalance(prisma, account.id)
    const suffix = Date.now()

    const res = await app.inject({
      method: 'POST',
      url: '/api/settlements',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        accountId: account.id,
        submittedAmount: balance.balance.toFixed(2),
        notes: `K18 settlement ${suffix}`,
        clientMutationId: `k18-set-${suffix}`,
      },
    })
    expect(res.statusCode).toBe(200)
    const body = res.json() as { currencyId: string; systemBalance: string }
    expect(body.currencyId).toBe(account.currencyId)
    expect(money(body.systemBalance).toFixed(2)).toBe(balance.balance.toFixed(2))

    await expect(
      createTransfer(prisma, {
        fromAccountId: account.id,
        toAccountId: (
          await prisma.account.findFirstOrThrow({
            where: { currencyId: { not: account.currencyId }, type: 'CUSTOMER' },
          })
        ).id,
        amount: '1.00',
        createdById: finance.id,
        clientMutationId: `k18-set-xfer-${suffix}`,
      }),
    ).rejects.toMatchObject({ code: 'TRANSFER_CURRENCY_MISMATCH' })
  })

  it('load profit rows derive profit from revenue minus expenses', async () => {
    const apiRes = await app.inject({
      method: 'GET',
      url: '/api/reports/load-profit',
      headers: { authorization: `Bearer ${ownerToken}` },
    })
    expect(apiRes.statusCode).toBe(200)

    const { resolveEffectivePermissions } = await import('../auth/resolvePermissions.js')
    const report = await getReport(prisma, 'load-profit', {}, resolveEffectivePermissions('OWNER', [], []), {
      page: 1,
      pageSize: 100,
      skip: 0,
      take: 100,
    })
    expect(report.data.length).toBeGreaterThan(0)
    for (const row of report.data as Array<{ revenue: string; expenses: string; profit: string }>) {
      expect(row.profit).toBe(money(row.revenue).minus(row.expenses).toFixed(2))
    }
  })

  it('delivery collection credits shipping receivable only, not goods charge ledger', async () => {
    const turkey = await prisma.user.findUniqueOrThrow({ where: { email: 'turkey@dev.shiperp.local' } })
    const lebanon = await prisma.user.findUniqueOrThrow({ where: { email: 'lebanon@dev.shiperp.local' } })
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const suffix = Date.now()
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })

    const customer = await prisma.customer.create({
      data: {
        code: `C-K18-GS-${suffix}`,
        name: `K18 Goods/Ship ${suffix}`,
        phone: '+961 70020000',
        status: 'ACTIVE',
      },
    })
    const goodsAccount = await prisma.account.create({
      data: { type: 'CUSTOMER', customerId: customer.id, currencyId: usd.id },
    })

    await recordCharge(prisma, {
      accountId: goodsAccount.id,
      amount: '80.00',
      type: 'GOODS_CHARGE',
      description: `Goods invoice ${suffix}`,
      createdById: finance.id,
      clientMutationId: `k18-goods-${suffix}`,
    })

    const merchant = await prisma.merchant.findFirstOrThrow()
    const goodsType = await prisma.goodsType.findFirstOrThrow()
    const shipment = await prisma.shipment.create({
      data: {
        shipmentNumber: `SHP-K18-${suffix}`,
        customerId: customer.id,
        merchantId: merchant.id,
        method: 'AIR',
        goodsTypeId: goodsType.id,
        description: 'K18 separation test',
        parcels: 1,
        pieces: 1,
        weightKg: '5.000',
        goodsValue: '80.00',
        goodsCurrencyId: usd.id,
        shippingRatePerKg: '4.50',
        baseShippingCharge: '22.50',
        finalShippingCharge: '22.50',
        shippingCurrencyId: usd.id,
        status: 'ON_THE_WAY',
        receivedAt: new Date(),
        createdById: turkey.id,
        customerNameSnapshot: customer.name,
        customerCodeSnapshot: customer.code,
      },
    })
    const load = await prisma.load.create({
      data: {
        loadNumber: `LD-K18-${suffix}`,
        method: 'AIR',
        origin: 'Istanbul',
        destination: 'Beirut',
        status: 'ARRIVED',
        createdById: turkey.id,
      },
    })
    await prisma.shipment.update({ where: { id: shipment.id }, data: { loadId: load.id } })

    await processLoadArrival(prisma, load.id, lebanon.id, `k18-arrival-${suffix}`)

    const delivery = await prisma.delivery.findUniqueOrThrow({ where: { shipmentId: shipment.id } })
    expect(money(delivery.amountDue.toString()).toFixed(2)).toBe('22.50')

    const goodsBefore = await getAccountBalance(prisma, goodsAccount.id)
    expect(money(goodsBefore.balance).toFixed(2)).toBe('102.50')

    const shippingEntriesBefore = await prisma.ledgerEntry.count({
      where: { accountId: goodsAccount.id, type: 'SHIPPING_CHARGE', referenceId: shipment.id },
    })
    expect(shippingEntriesBefore).toBe(1)

    await recordCollection(prisma, {
      deliveryId: delivery.id,
      amount: '22.50',
      paymentMethod: 'Bank Transfer',
      createdById: lebanon.id,
      clientMutationId: `k18-ship-col-${suffix}`,
      cashboxAccountId: (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd.id, label: { contains: 'Lebanon', mode: 'insensitive' } } })).id,
    })

    const goodsAfter = await getAccountBalance(prisma, goodsAccount.id)
    expect(money(goodsAfter.balance).toFixed(2)).toBe('80.00')

    const goodsChargeCount = await prisma.ledgerEntry.count({
      where: { accountId: goodsAccount.id, type: 'GOODS_CHARGE' },
    })
    const collectionCount = await prisma.ledgerEntry.count({
      where: { accountId: goodsAccount.id, type: 'COLLECTION' },
    })
    expect(goodsChargeCount).toBe(1)
    expect(collectionCount).toBe(1)
    expect(
      await prisma.ledgerEntry.count({
        where: { accountId: goodsAccount.id, type: 'SHIPPING_CHARGE', referenceId: shipment.id },
      }),
    ).toBe(1)
  })
})
