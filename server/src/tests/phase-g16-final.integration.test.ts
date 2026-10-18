import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildApp } from '../app.js'
import type { FastifyInstance } from 'fastify'
import { getDashboard } from '../services/analytics/dashboardService.js'
import { getReport } from '../services/analytics/reportService.js'
import { getSettingsBundle } from '../services/master/settingsService.js'
import { listAccounts } from '../services/finance/financeService.js'
import { createMerchant, updateMerchant } from '../services/master/merchantService.js'
import { money } from '../utils/decimal.js'
import { ROLE_PERMISSIONS } from '../auth/permissions.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()

async function login(app: FastifyInstance, email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password: TEST_PASSWORD },
  })
  expect(res.statusCode).toBe(200)
  return res.json() as { token: string }
}

describe.skipIf(!runIntegration)('phase G16 final (PostgreSQL)', () => {
  let app: FastifyInstance
  let ownerToken: string
  let financeToken: string

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
    await prisma.$connect()
    ownerToken = (await login(app, 'owner@dev.shiperp.local')).token
    financeToken = (await login(app, 'finance@dev.shiperp.local')).token
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('merchant type field persists via API', async () => {
    const owner = await prisma.user.findFirstOrThrow({ where: { email: 'owner@dev.shiperp.local' } })
    const suffix = Date.now()
    const created = await createMerchant(prisma, {
      name: `Type Test ${suffix}`,
      merchantType: 'SUPPLIER',
      userId: owner.id,
    })
    expect(created.merchantType).toBe('SUPPLIER')

    const updated = await updateMerchant(prisma, created.id, { merchantType: 'TRADER', userId: owner.id })
    expect(updated.merchantType).toBe('TRADER')

    const res = await app.inject({
      method: 'GET',
      url: `/api/merchants/${created.id}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().merchant.merchantType).toBe('TRADER')
  })

  it('dashboard returns finance block for OWNER and hides it for DRIVER', async () => {
    const ownerDash = await getDashboard(prisma, 'OWNER', null, ROLE_PERMISSIONS.OWNER)
    expect(ownerDash.finance).not.toBeNull()
    expect(Array.isArray(ownerDash.finance?.shippingRevenueByCurrency)).toBe(true)
    expect(ownerDash.activeLoads.length).toBeLessThanOrEqual(8)

    const driver = await prisma.user.findFirstOrThrow({ where: { role: 'DRIVER' } })
    const driverDash = await getDashboard(prisma, 'DRIVER', driver.driverId, ROLE_PERMISSIONS.DRIVER)
    expect(driverDash.finance).toBeNull()
    expect(driverDash.summary.totalCustomers).toBe(0)
  })

  it('GET /api/dashboard responds for authenticated user', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/dashboard',
      headers: { authorization: `Bearer ${ownerToken}` },
    })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.operations).toBeDefined()
    expect(body.recentCollections).toBeDefined()
  })

  it('finance reports require finance role', async () => {
    const turkey = await login(app, 'turkey@dev.shiperp.local')
    const res = await app.inject({
      method: 'GET',
      url: '/api/reports/load-profit',
      headers: { authorization: `Bearer ${turkey.token}` },
    })
    expect(res.statusCode).toBe(403)
  })

  it('all eight report keys return data', async () => {
    const keys = [
      'load-profit',
      'customer-balances',
      'driver-collections',
      'expenses',
      'air-vs-sea',
      'monthly-shipping',
      'outstanding',
      'merchant-activity',
    ]
    const { resolveEffectivePermissions } = await import('../auth/resolvePermissions.js')
    const financePerms = resolveEffectivePermissions('FINANCE', [], [])
    for (const reportKey of keys) {
      const result = await getReport(
        prisma,
        reportKey,
        {},
        financePerms,
        { page: 1, pageSize: 50, skip: 0, take: 50 },
      )
      expect(Array.isArray(result.data)).toBe(true)
    }

    const res = await app.inject({
      method: 'GET',
      url: '/api/reports/air-vs-sea',
      headers: { authorization: `Bearer ${financeToken}` },
    })
    expect(res.statusCode).toBe(200)
  })

  it('settings bundle includes master data', async () => {
    const bundle = await getSettingsBundle(prisma)
    expect(Array.isArray(bundle.areas)).toBe(true)
    expect(Array.isArray(bundle.pricingRules)).toBe(true)
    expect(Array.isArray(bundle.numberSequences)).toBe(true)

    const res = await app.inject({
      method: 'GET',
      url: '/api/settings',
      headers: { authorization: `Bearer ${ownerToken}` },
    })
    expect(res.statusCode).toBe(200)
  })

  it('account outstanding filter uses server pagination', async () => {
    const outstanding = await listAccounts(prisma, {
      page: 1,
      pageSize: 5,
      skip: 0,
      take: 5,
      outstanding: true,
    })
    expect(outstanding.pagination.pageSize).toBe(5)
    for (const row of outstanding.data) {
      expect(money(row.balance).gt(0)).toBe(true)
    }
  })

  it('database invariants: merchant types valid', async () => {
    const invalid = await prisma.merchant.findMany({
      where: { merchantType: { notIn: ['MERCHANT', 'SUPPLIER', 'TRADER'] } },
    })
    expect(invalid.length).toBe(0)
  })

  it('database invariants: no mixed-currency ledger per account', async () => {
    const accounts = await prisma.account.findMany({ select: { id: true, currencyId: true } })
    for (const account of accounts.slice(0, 20)) {
      const entries = await prisma.ledgerEntry.findMany({
        where: { accountId: account.id },
        select: { currencyId: true },
        distinct: ['currencyId'],
      })
      expect(entries.every((e) => e.currencyId === account.currencyId)).toBe(true)
    }
  })

  it('database invariants: collection total <= amount due per delivery', async () => {
    const deliveries = await prisma.delivery.findMany({
      include: { collections: true },
      take: 30,
    })
    for (const delivery of deliveries) {
      // reversed collections no longer count
      const collected = delivery.collections.filter((c) => !c.reversedAt).reduce(
        (sum, c) => sum.plus(c.amount.toString()),
        money(0),
      )
      expect(collected.lte(delivery.amountDue.toString())).toBe(true)
    }
  })
})
