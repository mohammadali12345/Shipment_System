/**
 * Phase 3 (D-2): hard limits on money. Cashboxes never go negative, a merchant is never paid more than we owe,
 * a customer pays more than they owe only as clearly recorded credit, malformed amounts are refused, and the
 * Admin-set approval limit works without ever bypassing the cash check. Isolated database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { createTransfer, createExpense, recordAdvance, recordPayment } from '../services/finance/financeService.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
import { recordCashMovement } from '../services/finance/cashControlService.js'
import { createEmployee } from '../services/master/employeeService.js'
import { parseMoneyInput } from '../utils/moneyString.js'
import { TEST_PASSWORD } from './testPassword.js'
import { makeWorld } from './fixtures.js'
import { fundAllCashboxes } from './testFunding.js'

const prisma = new PrismaClient()
const TAG = `PHASE-Y1-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe('amount parsing (no database)', () => {
  it('accepts clean amounts and refuses everything ambiguous, with no rounding or guessing', () => {
    expect(parseMoneyInput('200')).toBe('200.00')
    expect(parseMoneyInput('50.5')).toBe('50.50')
    expect(parseMoneyInput('1,250.75')).toBe('1250.75')
    expect(parseMoneyInput('0.00', { allowZero: true })).toBe('0.00')
    for (const bad of ['', ' ', '0', '0.00', '-5', '+5', '1,5', '12 000', '1.234', '1e3', 'abc', '5.', '.5', '1,25,000', '1000000000.01', '99999999999999']) {
      expect(() => parseMoneyInput(bad), `"${bad}" must be refused`).toThrow()
    }
  })
})

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Money limits (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  const tokens: Record<string, string> = {}

  const call = (role: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } })

  /** A brand-new empty cashbox so balances are exact. */
  const emptyBox = () => prisma.account.create({ data: { type: 'INTERNAL', currencyId: w.usd, label: uid('Test cashbox') } })
  const fund = (accountId: string, amount: string) =>
    recordCashMovement(prisma, { kind: 'OWNER_INJECTION', accountId, amount, reason: 'test money in', createdById: w.admin, confirmDuplicate: true })

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    await fundAllCashboxes(prisma)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin', 'finance', 'turkey']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
  })
  afterAll(async () => {
    await prisma.appSetting.deleteMany({ where: { key: 'approval_thresholds' } })
    await app.close()
    await prisma.$disconnect()
  })

  // Pays a merchant what we owe: goods funded by the company, nothing paid yet.
  async function merchantWeOwe(goods = '300.00') {
    const s = await w.newShipment(goods)
    await confirmGoodsPayment(prisma, s.receiving.id, { responsibility: 'COMPANY_ADVANCES', createdById: w.finance })
    const account = await prisma.account.findFirstOrThrow({ where: { merchantId: s.merchant.id } })
    return { ...s, account }
  }

  it('a cashbox can never be paid below zero: every way of paying cash out is refused when the money is not there', async () => {
    const box = await emptyBox()
    await fund(box.id, '100.00')
    const m = await merchantWeOwe('300.00')
    const pay = (amount: string) => recordPayment(prisma, { accountId: m.account.id, amount, paymentMethod: 'Cash', cashboxAccountId: box.id, createdById: w.finance })
    await expect(pay('150.00')).rejects.toMatchObject({ code: 'INSUFFICIENT_CASH' })
    expect(await w.bal(box.id)).toBe('100.00')
    await expect(createExpense(prisma, { category: 'OTHER', amount: '100.01', currencyId: w.usd, expenseDate: new Date(), description: 'x', createdById: w.finance, cashboxAccountId: box.id }))
      .rejects.toMatchObject({ code: 'INSUFFICIENT_CASH' })
    const other = await emptyBox()
    await expect(createTransfer(prisma, { fromAccountId: box.id, toAccountId: other.id, amount: '100.01', createdById: w.finance })).rejects.toMatchObject({ code: 'INSUFFICIENT_CASH' })
    const emp = await createEmployee(prisma, { name: uid('emp'), phone: '+96171000001', roleTitle: 'Clerk', userId: w.owner })
    const empAccount = await prisma.account.findFirstOrThrow({ where: { employeeId: emp.id } })
    await expect(recordAdvance(prisma, { employeeAccountId: empAccount.id, amount: '100.01', description: 'a', cashboxAccountId: box.id, createdById: w.finance }))
      .rejects.toMatchObject({ code: 'INSUFFICIENT_CASH' })
    // exactly what is there is fine, and it leaves the box at zero (never below)
    await pay('100.00')
    expect(await w.bal(box.id)).toBe('0.00')
    await expect(pay('0.01')).rejects.toMatchObject({ code: 'INSUFFICIENT_CASH' })
  })

  it('two payments at the same moment cannot both spend the same cash', async () => {
    const box = await emptyBox()
    await fund(box.id, '100.00')
    const m1 = await merchantWeOwe('300.00')
    const m2 = await merchantWeOwe('300.00')
    const results = await Promise.allSettled([
      recordPayment(prisma, { accountId: m1.account.id, amount: '80.00', paymentMethod: 'Cash', cashboxAccountId: box.id, createdById: w.finance }),
      recordPayment(prisma, { accountId: m2.account.id, amount: '80.00', paymentMethod: 'Cash', cashboxAccountId: box.id, createdById: w.finance }),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(await w.bal(box.id)).toBe('20.00')
  })

  it('the Admin and the Owner cannot bypass the cash check', async () => {
    const box = await emptyBox()
    const m = await merchantWeOwe('50.00')
    for (const role of ['admin', 'owner']) {
      const res = await call(role, 'POST', '/api/payments', { accountId: m.account.id, amount: '10.00', paymentMethod: 'Cash', cashboxAccountId: box.id })
      expect(res.statusCode, role).toBe(422)
      expect(res.json().error.code).toBe('INSUFFICIENT_CASH')
    }
  })

  it('a merchant is never paid more than we owe (no silent clamping, no advance until a process is approved)', async () => {
    const box = await emptyBox()
    await fund(box.id, '1000.00')
    const m = await merchantWeOwe('300.00')
    await expect(recordPayment(prisma, { accountId: m.account.id, amount: '300.01', paymentMethod: 'Cash', cashboxAccountId: box.id, createdById: w.finance }))
      .rejects.toMatchObject({ code: 'MERCHANT_OVERPAYMENT' })
    await recordPayment(prisma, { accountId: m.account.id, amount: '300.00', paymentMethod: 'Cash', cashboxAccountId: box.id, createdById: w.finance })
    expect(await w.bal(m.account.id)).toBe('0.00')
    await expect(recordPayment(prisma, { accountId: m.account.id, amount: '1.00', paymentMethod: 'Cash', cashboxAccountId: box.id, createdById: w.finance }))
      .rejects.toMatchObject({ code: 'MERCHANT_OVERPAYMENT' })
    expect(await w.bal(box.id)).toBe('700.00')
  })

  it('a customer pays more than they owe only when the extra is confirmed as credit; the credit is written on the entry', async () => {
    const box = await emptyBox()
    const d = await w.readyDelivery() // customer owes 100.00
    const pay = (amount: string, extra: object = {}) => recordPayment(prisma, { accountId: d.account.id, amount, paymentMethod: 'Cash', cashboxAccountId: box.id, appliesTo: 'SHIPPING', createdById: w.finance, ...extra })
    await expect(pay('130.00')).rejects.toMatchObject({ code: 'CUSTOMER_OVERPAYMENT' })
    expect(await w.bal(d.account.id)).toBe('100.00')
    const entry = await pay('130.00', { allowCredit: true })
    expect(entry.description).toContain('30.00 kept as customer credit')
    expect(await w.bal(d.account.id)).toBe('-30.00')
    await expect(pay('1.00')).rejects.toMatchObject({ code: 'CUSTOMER_OVERPAYMENT' })
    // exact payment of what is owed needs no confirmation
    const d2 = await w.readyDelivery()
    await recordPayment(prisma, { accountId: d2.account.id, amount: '100.00', paymentMethod: 'Cash', cashboxAccountId: box.id, appliesTo: 'SHIPPING', createdById: w.finance })
    expect(await w.bal(d2.account.id)).toBe('0.00')
  })

  it('bad amounts through the API are refused with a clear message, never changed', async () => {
    const box = await emptyBox()
    await fund(box.id, '100.00')
    const m = await merchantWeOwe('300.00')
    for (const amount of ['0', '-5', '1.234', '1,5', '12 000', 'abc', '99999999999', '']) {
      const res = await call('finance', 'POST', '/api/payments', { accountId: m.account.id, amount, paymentMethod: 'Cash', cashboxAccountId: box.id })
      expect([400, 422], `"${amount}"`).toContain(res.statusCode)
    }
    expect(await w.bal(box.id)).toBe('100.00')
    expect(await w.bal(m.account.id)).toBe('300.00')
  })

  it('approval limit: nothing is enforced until the Admin sets one; then only an approver can go above it; the cash check still applies', async () => {
    const box = await emptyBox()
    await fund(box.id, '500.00')
    const m1 = await merchantWeOwe('400.00')
    // no limit set: finance can pay 200 freely
    expect((await call('finance', 'POST', '/api/payments', { accountId: m1.account.id, amount: '200.00', paymentMethod: 'Cash', cashboxAccountId: box.id })).statusCode).toBe(200)

    // only the Admin can set limits
    expect((await call('owner', 'PUT', '/api/finance/approval-limits', { limits: { USD: '100.00' } })).statusCode).toBe(403)
    expect((await call('finance', 'PUT', '/api/finance/approval-limits', { limits: { USD: '100.00' } })).statusCode).toBe(403)
    expect((await call('admin', 'PUT', '/api/finance/approval-limits', { limits: { USD: '100.00' } })).statusCode).toBe(200)
    // the general settings route cannot be used to slip around it
    expect((await call('owner', 'PATCH', '/api/settings/general/approval_thresholds', { value: {} })).statusCode).toBe(403)

    // finance (no approve right) is stopped above 100; at or below is fine
    const above = await call('finance', 'POST', '/api/payments', { accountId: m1.account.id, amount: '100.01', paymentMethod: 'Cash', cashboxAccountId: box.id })
    expect(above.statusCode).toBe(403)
    expect(above.json().error.code).toBe('APPROVAL_REQUIRED')
    expect((await call('finance', 'POST', '/api/payments', { accountId: m1.account.id, amount: '100.00', paymentMethod: 'Cash', cashboxAccountId: box.id })).statusCode).toBe(200)
    expect(await w.bal(box.id)).toBe('200.00')

    // the Admin can approve above the limit and the approval is audited ...
    const m2 = await merchantWeOwe('900.00')
    const ok = await call('admin', 'POST', '/api/payments', { accountId: m2.account.id, amount: '150.00', paymentMethod: 'Cash', cashboxAccountId: box.id })
    expect(ok.statusCode).toBe(200)
    expect(await prisma.auditLog.count({ where: { action: 'APPROVAL', entityType: 'Account', entityId: m2.account.id } })).toBe(1)
    // ... but approval never bypasses the cash check
    const tooMuch = await call('admin', 'POST', '/api/payments', { accountId: m2.account.id, amount: '500.00', paymentMethod: 'Cash', cashboxAccountId: box.id })
    expect(tooMuch.statusCode).toBe(422)
    expect(tooMuch.json().error.code).toBe('INSUFFICIENT_CASH')

    // the change of the limit itself is in the audit log, and clearing it works
    expect(await prisma.auditLog.count({ where: { action: 'SETTING_CHANGE', entityType: 'AppSetting' } })).toBeGreaterThanOrEqual(1)
    expect((await call('admin', 'PUT', '/api/finance/approval-limits', { limits: { USD: null } })).statusCode).toBe(200)
    expect((await call('finance', 'GET', '/api/finance/approval-limits')).json().limits).toEqual({})
  })
})
