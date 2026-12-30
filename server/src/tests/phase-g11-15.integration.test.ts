import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildApp } from '../app.js'
import type { FastifyInstance } from 'fastify'
import {
  listAccounts,
  getAccountLedger,
  recordPayment,
  recordCharge,
  listExpenses,
  createExpense,
  listSettlements,
  createSettlement,
  recordAdvance,
  recordRepayment,
  createTransfer,
} from '../services/finance/financeService.js'
import { createEmployee } from '../services/master/employeeService.js'
import { createMerchant, listMerchants } from '../services/master/merchantService.js'
import { getAccountBalance } from '../services/finance/ledger.js'
import { money } from '../utils/decimal.js'
import { TEST_PASSWORD } from './testPassword.js'
import { fundAllCashboxes } from './testFunding.js'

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

describe.skipIf(!runIntegration)('phase G11-G15 (PostgreSQL)', () => {
  let app: FastifyInstance
  let financeToken: string
  let driverToken: string

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
    await prisma.$connect()

    await fundAllCashboxes(prisma)    // Login once per suite — Argon2 under parallel workers was causing 5s flakes.
    financeToken = (await login(app, 'finance@dev.shiperp.local')).token
    driverToken = (await login(app, 'driver@dev.shiperp.local')).token
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('lists accounts with summary by currency', async () => {
    const result = await listAccounts(prisma, { page: 1, pageSize: 5, skip: 0, take: 5 })
    expect(result.summary.accountCount).toBeGreaterThan(0)
    expect(Array.isArray(result.summary.outstandingByCurrency)).toBe(true)
    expect(result.data[0]?.balance).toBeDefined()
  })

  it('returns ledger with running balance', async () => {
    const account = await prisma.account.findFirstOrThrow({ where: { type: 'CUSTOMER' } })
    const ledger = await getAccountLedger(prisma, account.id, { page: 1, pageSize: 20, skip: 0, take: 20 })
    expect(ledger.data.length).toBeGreaterThan(0)
    expect(ledger.data[0]?.runningBalance).toBeDefined()
  })

  it('ledger balance matches sum(debit)-sum(credit)', async () => {
    const account = await prisma.account.findFirstOrThrow({ where: { type: 'CUSTOMER' } })
    const ledger = await getAccountLedger(prisma, account.id, { page: 1, pageSize: 500, skip: 0, take: 500 })
    const balance = await getAccountBalance(prisma, account.id)
    if (ledger.data.length > 0) {
      const latest = ledger.data[0]!
      expect(latest.runningBalance).toBe(balance.balance.toFixed(2))
    }
  })

  it('creates transfer with two ledger entries, rejects mismatch and same account, idempotent by clientMutationId', async () => {
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    // Seed only has USD/LBP/TRY — use TRY for currency-mismatch (never invent EUR).
    const tryCur = await prisma.currency.findUniqueOrThrow({ where: { code: 'TRY' } })
    const suffix = Date.now()

    const customerA = await prisma.customer.create({
      data: { code: `C-TRF-A-${suffix}`, name: `Transfer A ${suffix}`, phone: '+961 70000001', status: 'ACTIVE' },
    })
    const customerB = await prisma.customer.create({
      data: { code: `C-TRF-B-${suffix}`, name: `Transfer B ${suffix}`, phone: '+961 70000002', status: 'ACTIVE' },
    })
    const customerTry = await prisma.customer.create({
      data: { code: `C-TRF-T-${suffix}`, name: `Transfer TRY ${suffix}`, phone: '+961 70000003', status: 'ACTIVE' },
    })

    const fromAccount = await prisma.account.create({
      data: { type: 'CUSTOMER', customerId: customerA.id, currencyId: usd.id },
    })
    const toAccount = await prisma.account.create({
      data: { type: 'CUSTOMER', customerId: customerB.id, currencyId: usd.id },
    })
    const tryAccount = await prisma.account.create({
      data: { type: 'CUSTOMER', customerId: customerTry.id, currencyId: tryCur.id },
    })

    const mutationId = `transfer-${suffix}`
    const transfer = await createTransfer(prisma, {
      fromAccountId: fromAccount.id,
      toAccountId: toAccount.id,
      amount: '40.00',
      notes: `Transfer test ${suffix}`,
      createdById: finance.id,
      clientMutationId: mutationId,
    })

    const entries = await prisma.ledgerEntry.findMany({
      where: { referenceType: 'TRANSFER', referenceId: transfer.id },
      orderBy: { createdAt: 'asc' },
    })
    expect(entries).toHaveLength(2)
    expect(entries.some((e) => e.accountId === fromAccount.id && money(e.credit).eq(40))).toBe(true)
    expect(entries.some((e) => e.accountId === toAccount.id && money(e.debit).eq(40))).toBe(true)

    const again = await createTransfer(prisma, {
      fromAccountId: fromAccount.id,
      toAccountId: toAccount.id,
      amount: '40.00',
      createdById: finance.id,
      clientMutationId: mutationId,
    })
    expect(again.id).toBe(transfer.id)

    await expect(
      createTransfer(prisma, {
        fromAccountId: fromAccount.id,
        toAccountId: tryAccount.id,
        amount: '10.00',
        createdById: finance.id,
        clientMutationId: `transfer-mismatch-${suffix}`,
      }),
    ).rejects.toMatchObject({ code: 'TRANSFER_CURRENCY_MISMATCH', statusCode: 422 })

    await expect(
      createTransfer(prisma, {
        fromAccountId: fromAccount.id,
        toAccountId: fromAccount.id,
        amount: '10.00',
        createdById: finance.id,
        clientMutationId: `transfer-same-${suffix}`,
      }),
    ).rejects.toMatchObject({ code: 'TRANSFER_SAME_ACCOUNT', statusCode: 422 })
  })

  it('posts payment and charge to ledger', async () => {
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const account = await prisma.account.findFirstOrThrow({ where: { type: 'CUSTOMER' } })
    const before = await getAccountBalance(prisma, account.id)
    const suffix = Date.now()

    await recordCharge(prisma, {
      accountId: account.id,
      amount: '10.00',
      description: `Test charge ${suffix}`,
      createdById: finance.id,
      clientMutationId: `charge-${suffix}`,
    })

    await recordPayment(prisma, {
      accountId: account.id,
      amount: '5.00',
      paymentMethod: 'Bank Transfer',
      cashboxAccountId: (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: account.currencyId, label: { contains: account.type === 'MERCHANT' ? 'Turkey' : 'Lebanon' } } })).id,
      notes: `Test payment ${suffix}`,
      createdById: finance.id,
      clientMutationId: `payment-${suffix}`,
    })

    const after = await getAccountBalance(prisma, account.id)
    expect(money(after.balance).toFixed(2)).toBe(money(before.balance).plus(5).toFixed(2))
  })

  it('lists expenses with summary totals by currency', async () => {
    const result = await listExpenses(prisma, { page: 1, pageSize: 5, skip: 0, take: 5 })
    expect(result.summary.totalsByCurrency).toBeDefined()
    expect(result.summary.totalExpenses).toBeGreaterThanOrEqual(0)
  })

  it('creates load-linked expense visible in list', async () => {
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const load = await prisma.load.findFirstOrThrow()
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const suffix = Date.now()

    const expense = await createExpense(prisma, {
      category: 'CUSTOMS',
      amount: '25.00',
      currencyId: usd.id,
      expenseDate: new Date(),
      description: `Load expense test ${suffix}`,
      loadId: load.id,
      createdById: finance.id,
      clientMutationId: `exp-load-${suffix}`,
    })

    const listed = await listExpenses(prisma, { page: 1, pageSize: 5, skip: 0, take: 5, loadId: load.id, search: `Load expense test ${suffix}` })
    expect(listed.data.some((e) => e.id === expense.id)).toBe(true)
  })

  it('creates MATCHED settlement when amounts equal', async () => {
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const account = await prisma.account.findFirstOrThrow({ where: { type: 'DRIVER' } })
    const balance = await getAccountBalance(prisma, account.id)
    const suffix = Date.now()

    const settlement = await createSettlement(prisma, {
      accountId: account.id,
      submittedAmount: balance.balance.toFixed(2),
      notes: `Matched test ${suffix}`,
      createdById: finance.id,
      clientMutationId: `set-match-${suffix}`,
    })

    expect(settlement.status).toBe('MATCHED')
    expect(money(settlement.difference.toString()).eq(0)).toBe(true)
  })

  it('creates DIFFERENCE settlement when amounts differ', async () => {
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const account = await prisma.account.findFirstOrThrow({ where: { type: 'EMPLOYEE' } })
    const balance = await getAccountBalance(prisma, account.id)
    const submitted = money(balance.balance).minus(20)
    const suffix = Date.now()

    const settlement = await createSettlement(prisma, {
      accountId: account.id,
      submittedAmount: submitted.toFixed(2),
      createdById: finance.id,
      clientMutationId: `set-diff-${suffix}`,
    })

    expect(settlement.status).toBe('DIFFERENCE')
    expect(money(settlement.difference.toString()).eq(money(submitted.minus(balance.balance)))).toBe(true)
  })

  it('lists settlements with pagination', async () => {
    const result = await listSettlements(prisma, { page: 1, pageSize: 5, skip: 0, take: 5 })
    expect(result.summary.totalSettlements).toBeGreaterThan(0)
  })

  it('employee advance and repayment update outstanding', async () => {
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const suffix = Date.now()

    const employee = await createEmployee(prisma, {
      name: `Advance Test ${suffix}`,
      phone: '+961 71111111',
      roleTitle: 'Warehouse',
      userId: finance.id,
    })

    const account = await prisma.account.findUniqueOrThrow({ where: { employeeId: employee.id } })
    const turkeyCashbox = await prisma.account.findFirstOrThrow({
      where: { type: 'INTERNAL', currencyId: account.currencyId },
    })

    await recordAdvance(prisma, {
      employeeAccountId: account.id,
      amount: '500.00',
      description: 'Test advance',
      createdById: finance.id,
      clientMutationId: `adv-${suffix}`,
      cashboxAccountId: turkeyCashbox.id,
    })

    let balance = await getAccountBalance(prisma, account.id)
    expect(balance.balance.toFixed(2)).toBe('500.00')

    await recordRepayment(prisma, {
      employeeAccountId: account.id,
      amount: '200.00',
      description: 'Partial repayment',
      createdById: finance.id,
      clientMutationId: `rep-partial-${suffix}`,
      cashboxAccountId: turkeyCashbox.id,
    })

    balance = await getAccountBalance(prisma, account.id)
    expect(balance.balance.toFixed(2)).toBe('300.00')

    await recordRepayment(prisma, {
      employeeAccountId: account.id,
      amount: '300.00',
      description: 'Full repayment',
      createdById: finance.id,
      clientMutationId: `rep-full-${suffix}`,
      cashboxAccountId: turkeyCashbox.id,
    })

    balance = await getAccountBalance(prisma, account.id)
    expect(balance.balance.toFixed(2)).toBe('0.00')

    const entryCount = await prisma.ledgerEntry.count({ where: { accountId: account.id } })
    expect(entryCount).toBe(3)
  })

  it('rejects repayment exceeding outstanding', async () => {
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })
    const employee = await prisma.employee.findFirstOrThrow({ include: { account: true } })
    if (!employee.account) return
    const cashbox = await prisma.account.findFirstOrThrow({
      where: { type: 'INTERNAL', currencyId: employee.account.currencyId },
    })

    await expect(
      recordRepayment(prisma, {
        employeeAccountId: employee.account.id,
        amount: '999999.00',
        description: 'Over repayment',
        createdById: finance.id,
        cashboxAccountId: cashbox.id,
      }),
    ).rejects.toMatchObject({ code: 'REPAYMENT_EXCEEDS_OUTSTANDING' })
  })

  it('creates merchant with generated code and account', async () => {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })
    const suffix = Date.now()
    const merchant = await createMerchant(prisma, {
      name: `Test Merchant ${suffix}`,
      phone: '+90 5555555555',
      userId: admin.id,
    })
    expect(merchant.code).toMatch(/^M-/)
    const account = await prisma.account.findUnique({ where: { merchantId: merchant.id } })
    expect(account).toBeTruthy()
  })

  it('merchant list includes shipment counts', async () => {
    const result = await listMerchants(prisma, { page: 1, pageSize: 5, skip: 0, take: 5 })
    expect(result.data[0]?.shipmentCount).toBeGreaterThanOrEqual(0)
  })

  it('FINANCE can access accounts API', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/accounts?page=1&pageSize=5',
      headers: { authorization: `Bearer ${financeToken}` },
    })
    expect(res.statusCode).toBe(200)
  })

  it('DRIVER forbidden from accounts', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/accounts',
      headers: { authorization: `Bearer ${driverToken}` },
    })
    expect(res.statusCode).toBe(403)
  })

  it('DRIVER forbidden from expenses', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/expenses',
      headers: { authorization: `Bearer ${driverToken}` },
    })
    expect(res.statusCode).toBe(403)
  })
})
