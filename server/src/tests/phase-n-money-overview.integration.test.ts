/**
 * Money Overview (read-only snapshot) and Today panel. Isolated database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { createCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { createDriver } from '../services/master/driverService.js'
import { recordCharge, recordPayment } from '../services/finance/financeService.js'
import { TEST_PASSWORD } from './testPassword.js'
import { fundAllCashboxes } from './testFunding.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `PHASE-N-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

type Overview = {
  customersOwe: { totals: Array<{ code: string; amount: string }>; top: Array<{ id: string; name: string; amount: string; overLimit: boolean }> }
  merchantsOwed: { top: Array<{ id: string; name: string; amount: string }> }
  drivers: { holding: Array<{ code: string; amount: string }> }
  thisMonth: { moneyIn: Array<{ code: string; amount: string }>; goodsMoneyReceived: Array<{ code: string; amount: string }> }
  customerCredit: { totals: Array<{ code: string; amount: string }>; count: number }
  cash: Array<{ id: string; balance: string }>
  alerts: Array<{ id: string; text: string }>
}

describe.skipIf(!runIntegration)('Money overview (isolated database)', () => {
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  let ownerId: string
  let cashboxId: string

  const get = (role: string, url: string) => app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${tokens[role]}` } })
  const usd = (list: Array<{ code: string; amount: string }>) => Number(list.find((l) => l.code === 'USD')?.amount ?? 0)

  beforeAll(async () => {
    await prisma.$connect()
    const [{ current_database: db }] = await prisma.$queryRaw<Array<{ current_database: string }>>`SELECT current_database()`
    if (db === 'ship_erp') throw new Error('Refusing to run against the business database.')
    await fundAllCashboxes(prisma)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'finance', 'turkey', 'lebanon', 'driver']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
    ownerId = (await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })).id
    const usdCur = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    cashboxId = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usdCur.id, label: { contains: 'Lebanon', mode: 'insensitive' } } })).id
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('only people who may see sensitive balances can open it', async () => {
    expect((await get('owner', '/api/money/overview')).statusCode).toBe(200)
    expect((await get('finance', '/api/money/overview')).statusCode).toBe(200)
    for (const role of ['turkey', 'lebanon', 'driver']) expect((await get(role, '/api/money/overview')).statusCode).toBe(403)
  })

  it('shows what customers owe and what we owe merchants, kept apart', async () => {
    // Amounts grow with the clock so this run always ranks above leftovers from earlier runs in the "top 8" lists.
    const big = Math.floor(Date.now() / 1000)
    const bigStr = `${big}.00`
    const merchStr = `${big - 1}.00`
    const before = (await get('owner', '/api/money/overview')).json() as Overview
    const customer = await createCustomer(prisma, { name: uid('owes'), phone: '+96170000009', canManageRules: true, creditLimit: '50', userId: ownerId, clientMutationId: uid('c') })
    const custAccount = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
    await recordCharge(prisma, { accountId: custAccount.id, amount: bigStr, description: 'test', createdById: ownerId })
    const merchant = await createMerchant(prisma, { name: uid('merch'), userId: ownerId })
    const merchAccount = await prisma.account.findFirstOrThrow({ where: { merchantId: merchant.id } })
    await recordCharge(prisma, { accountId: merchAccount.id, amount: merchStr, description: 'goods', type: 'GOODS_CHARGE', createdById: ownerId })

    const after = (await get('owner', '/api/money/overview')).json() as Overview
    expect(usd(after.customersOwe.totals) - usd(before.customersOwe.totals)).toBeCloseTo(big, 2)
    const row = after.customersOwe.top.find((c) => c.id === customer.id)
    expect(row).toMatchObject({ amount: bigStr, overLimit: true })
    expect(after.merchantsOwed.top.find((m) => m.id === merchant.id)).toMatchObject({ amount: merchStr })
    expect(after.alerts.some((a) => a.id === 'over-limit')).toBe(true)
  })

  it('money in counts shipping only; goods money is shown apart; the cashbox moves the right way', async () => {
    const customer = await createCustomer(prisma, { name: uid('pays'), phone: '+96170000010', userId: ownerId, clientMutationId: uid('c') })
    const account = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
    await recordCharge(prisma, { accountId: account.id, amount: '300.00', description: 'test', createdById: ownerId })
    const before = (await get('owner', '/api/money/overview')).json() as Overview
    const cashBefore = Number(before.cash.find((c) => c.id === cashboxId)?.balance ?? 0)

    await recordPayment(prisma, { accountId: account.id, amount: '40.00', paymentMethod: 'Cash', cashboxAccountId: cashboxId, appliesTo: 'SHIPPING', createdById: ownerId })
    await recordPayment(prisma, { accountId: account.id, amount: '25.00', paymentMethod: 'Cash', cashboxAccountId: cashboxId, appliesTo: 'GOODS', createdById: ownerId })

    const after = (await get('owner', '/api/money/overview')).json() as Overview
    expect(usd(after.thisMonth.moneyIn) - usd(before.thisMonth.moneyIn)).toBe(40)
    expect(usd(after.thisMonth.goodsMoneyReceived) - usd(before.thisMonth.goodsMoneyReceived)).toBe(25)
    expect(Number(after.cash.find((c) => c.id === cashboxId)?.balance) - cashBefore).toBe(65)
  })

  it('a customer who paid more than they owed shows as customer credit, not as money owed to us', async () => {
    const before = (await get('owner', '/api/money/overview')).json() as Overview
    const customer = await createCustomer(prisma, { name: uid('credit'), phone: '+96170000011', userId: ownerId, clientMutationId: uid('c') })
    const account = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
    await recordPayment(prisma, { accountId: account.id, amount: '70.00', paymentMethod: 'Bank Transfer', cashboxAccountId: cashboxId, appliesTo: 'SHIPPING', allowCredit: true, createdById: ownerId })
    const after = (await get('owner', '/api/money/overview')).json() as Overview
    expect(usd(after.customerCredit.totals) - usd(before.customerCredit.totals)).toBe(70)
    expect(after.customerCredit.count - before.customerCredit.count).toBe(1)
    expect(after.customersOwe.top.find((c) => c.id === customer.id)).toBeUndefined()
  })

  it('a driver holding cash shows up; the Today panel is limited by role', async () => {
    const area = await prisma.area.findFirstOrThrow()
    const driver = await createDriver(prisma, { name: uid('drv'), phone: '+96173000009', areaIds: [area.id], userId: ownerId })
    const account = await prisma.account.findFirstOrThrow({ where: { driverId: driver.id, purpose: 'MAIN' } })
    const usdCur = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const before = (await get('owner', '/api/money/overview')).json() as Overview
    await prisma.ledgerEntry.create({
      data: { accountId: account.id, entryNumber: uid('LED'), type: 'COLLECTION', referenceType: 'MANUAL', description: 'test cash held', debit: '55.00', credit: '0', currencyId: usdCur.id, occurredAt: new Date(), createdById: ownerId },
    })
    const after = (await get('owner', '/api/money/overview')).json() as Overview
    expect(usd(after.drivers.holding) - usd(before.drivers.holding)).toBe(55)

    const lebanon = (await get('lebanon', '/api/dashboard/today')).json() as { turkey: unknown; lebanon: unknown; money: unknown; drivers: unknown }
    expect(lebanon.turkey).toBeNull()
    expect(lebanon.lebanon).not.toBeNull()
    expect(lebanon.money).toBeNull()
    expect(lebanon.drivers).not.toBeNull()
    const turkey = (await get('turkey', '/api/dashboard/today')).json() as { turkey: unknown; lebanon: unknown; drivers: unknown }
    expect(turkey.turkey).not.toBeNull()
    expect(turkey.lebanon).toBeNull()
    expect(turkey.drivers).toBeNull()
    const driverToday = (await get('driver', '/api/dashboard/today')).json() as { turkey: unknown; lebanon: unknown; money: unknown }
    expect([driverToday.turkey, driverToday.lebanon, driverToday.money]).toEqual([null, null, null])
  })

  describe('search and alerts', () => {
    type SearchResult = { groups: Array<{ type: string; items: Array<{ id: string; title: string; to: string }> }> }
    const types = (r: SearchResult) => r.groups.map((g) => g.type)

    it('searches only what the person may open', async () => {
      const merchant = await createMerchant(prisma, { name: uid('zebra-merchant'), userId: ownerId })
      const customer = await createCustomer(prisma, { name: uid('zebra-customer'), phone: '+96170000012', userId: ownerId, clientMutationId: uid('c') })
      const find = async (role: string, q: string) => (await get(role, `/api/search?q=${encodeURIComponent(q)}`)).json() as SearchResult

      const owner = await find('owner', `${TAG}-zebra`)
      expect(types(owner)).toEqual(expect.arrayContaining(['customers', 'merchants']))
      expect(owner.groups.find((g) => g.type === 'customers')!.items.some((i) => i.id === customer.id && i.to === `/customers/${customer.id}`)).toBe(true)
      expect(owner.groups.find((g) => g.type === 'merchants')!.items.some((i) => i.id === merchant.id)).toBe(true)

      // Lebanon Operations may open customers but not merchants.
      const lebanon = await find('lebanon', `${TAG}-zebra`)
      expect(types(lebanon)).toContain('customers')
      expect(types(lebanon)).not.toContain('merchants')
      // Finance may look up merchants and customers; a driver finds nothing at all.
      expect(types(await find('finance', `${TAG}-zebra`))).toEqual(expect.arrayContaining(['customers', 'merchants']))
      expect((await find('driver', `${TAG}-zebra`)).groups).toEqual([])
      // Too short a search returns nothing instead of listing everything.
      expect((await find('owner', 'z')).groups).toEqual([])
    })

    it('alerts are real and limited by role', async () => {
      const customer = await createCustomer(prisma, { name: uid('alert-over'), phone: '+96170000013', canManageRules: true, creditLimit: '10', userId: ownerId, clientMutationId: uid('c') })
      const account = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
      await recordCharge(prisma, { accountId: account.id, amount: '500.00', description: 'test', createdById: ownerId })

      const ids = async (role: string) => ((await get(role, '/api/dashboard/alerts')).json() as { data: Array<{ id: string }> }).data.map((a) => a.id)
      expect(await ids('owner')).toContain('over-limit')
      expect(await ids('finance')).toContain('over-limit')
      // Staff who cannot see money are not shown money alerts. A driver gets none.
      expect(await ids('turkey')).not.toContain('over-limit')
      expect(await ids('lebanon')).not.toContain('over-limit')
      expect(await ids('driver')).toEqual([])
    })
  })

  describe('dashboard trend and done today', () => {
    type Today = {
      money: { trend: { currency: string; days: Array<{ date: string; moneyIn: string; costs: string }> } } | null
      turkey: { doneToday: { goodsReceived: number } } | null
      lebanon: { doneToday: { paymentsReceived: Array<{ code: string; amount: string }> } } | null
    }
    const today = async (role: string) => (await get(role, '/api/dashboard/today')).json() as Today

    it('shows 7 days, money in counts shipping only, and costs appear on their day', async () => {
      const before = await today('owner')
      expect(before.money!.trend.days).toHaveLength(7)
      const todayBefore = before.money!.trend.days[6]!
      const customer = await createCustomer(prisma, { name: uid('trend'), phone: '+96170000014', userId: ownerId, clientMutationId: uid('c') })
      const account = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
      await recordCharge(prisma, { accountId: account.id, amount: '500.00', description: 'test', createdById: ownerId })
      await recordPayment(prisma, { accountId: account.id, amount: '60.00', paymentMethod: 'Cash', cashboxAccountId: cashboxId, appliesTo: 'SHIPPING', createdById: ownerId })
      await recordPayment(prisma, { accountId: account.id, amount: '33.00', paymentMethod: 'Cash', cashboxAccountId: cashboxId, appliesTo: 'GOODS', createdById: ownerId })
      const usdCur = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
      await prisma.expense.create({ data: { expenseNumber: uid('EXP'), category: 'OTHER', office: 'LEBANON', amount: '15.00', currencyId: usdCur.id, expenseDate: new Date(`${todayBefore.date}T12:00:00.000Z`), description: 'trend test', createdById: ownerId } })

      const after = (await today('owner')).money!.trend
      const todayAfter = after.days[6]!
      expect(after.currency).toBe('USD')
      expect(Number(todayAfter.moneyIn) - Number(todayBefore.moneyIn)).toBe(60)
      expect(Number(todayAfter.costs) - Number(todayBefore.costs)).toBe(15)
    })

    it('done-today blocks follow the role, and money blocks stay hidden from operations staff', async () => {
      const lebanon = await today('lebanon')
      expect(lebanon.lebanon!.doneToday).toBeDefined()
      expect(lebanon.money).toBeNull()
      const turkey = await today('turkey')
      expect(turkey.turkey!.doneToday.goodsReceived).toBeGreaterThanOrEqual(0)
      expect(turkey.money).toBeNull()
      expect((await today('finance')).money!.trend.days).toHaveLength(7)
    })
  })
})
