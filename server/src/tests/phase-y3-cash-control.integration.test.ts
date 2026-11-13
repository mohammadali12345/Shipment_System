/**
 * Phase 3 (D-3): cashbox opening balances, owner and company injections, withdrawals, cash counting with an approval
 * workflow for differences, history, duplicate protection. None of it is income or expense. Isolated database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { createExpense } from '../services/finance/financeService.js'
import { runDataChecks } from '../services/finance/dataChecks.js'
import { TEST_PASSWORD } from './testPassword.js'
import { makeWorld } from './fixtures.js'
import { fundAllCashboxes } from './testFunding.js'

const prisma = new PrismaClient()
const TAG = `PHASE-Y3-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Cash control (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  let grants: Record<string, string[]> = {}

  const call = (role: string, method: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } })
  const emptyBox = () => prisma.account.create({ data: { type: 'INTERNAL', currencyId: w.usd, label: uid('Test cashbox') } })
  const move = (role: string, accountId: string, kind: string, amount: string, extra: object = {}) =>
    call(role, 'POST', '/api/cash/movements', { kind, accountId, amount, reason: 'Money from the owner', ...extra })

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    await fundAllCashboxes(prisma)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin', 'finance', 'turkey', 'lebanon']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
    grants = { owner: (await prisma.user.findUniqueOrThrow({ where: { id: w.owner } })).permissionGrants, finance: (await prisma.user.findUniqueOrThrow({ where: { id: w.finance } })).permissionGrants }
  })
  afterAll(async () => {
    await prisma.user.update({ where: { id: w.owner }, data: { permissionGrants: grants.owner } })
    await prisma.user.update({ where: { id: w.finance }, data: { permissionGrants: grants.finance } })
    await app.close()
    await prisma.$disconnect()
  })

  it('who may fund, withdraw and count: funding and withdrawals need the cash right (Admin by default); counting is open to Owner and Finance', async () => {
    const box = await emptyBox()
    for (const role of ['owner', 'finance', 'turkey', 'lebanon']) {
      expect((await move(role, box.id, 'OWNER_INJECTION', '10.00')).statusCode, role).toBe(403)
    }
    expect((await move('admin', box.id, 'OWNER_INJECTION', '10.00')).statusCode).toBe(200)
    for (const role of ['turkey', 'lebanon']) {
      expect((await call(role, 'POST', '/api/cash/counts', { accountId: box.id, countedAmount: '10.00' })).statusCode, role).toBe(403)
    }
    for (const role of ['owner', 'finance', 'admin']) {
      expect((await call(role, 'POST', '/api/cash/counts', { accountId: box.id, countedAmount: '10.00' })).statusCode, role).toBe(200)
    }
  })

  it('opening balance, injections and withdrawals change the cashbox and are history, never income or expense', async () => {
    const box = await emptyBox()
    const profitBefore = (await call('admin', 'GET', '/api/reports/company-profit')).json() as { data: Array<Record<string, string>> }
    const open = await move('admin', box.id, 'OPENING_BALANCE', '1,000.00', { reason: 'Cash in the safe on day one', occurredAt: '2026-10-01' })
    expect(open.statusCode).toBe(200)
    expect(open.json().movementNumber).toMatch(/^CSH-/)
    expect((await move('admin', box.id, 'COMPANY_INJECTION', '500.00', { person: 'Company account' })).statusCode).toBe(200)
    expect((await move('admin', box.id, 'OWNER_INJECTION', '250.50', { person: 'Owner', reason: 'Owner added cash' })).statusCode).toBe(200)
    expect((await move('admin', box.id, 'OWNER_WITHDRAWAL', '300.00', { person: 'Owner', reason: 'Owner took money out' })).statusCode).toBe(200)
    expect(await w.bal(box.id)).toBe('1450.50')

    // history: every movement is a ledger entry of its own type, in the cashbox ledger
    const ledger = (await call('admin', 'GET', `/api/accounts/${box.id}/ledger`)).json() as { data: Array<{ type: string; description: string }> }
    expect(ledger.data.map((e) => e.type).sort()).toEqual(['CAPITAL_IN', 'CAPITAL_IN', 'CAPITAL_OUT', 'OPENING_BALANCE'])
    const list = (await call('finance', 'GET', `/api/cash/movements?accountId=${box.id}`)).json() as { data: unknown[] }
    expect(list.data).toHaveLength(4)

    // not income, not an expense: no expense row; the cashbox ledger has only capital-movement types
    expect(await prisma.expense.count({ where: { description: { contains: 'Owner took' } } })).toBe(0)
    // Verify the global profit has at least one row (sanity check the report runs at all).
    expect(profitBefore.data.length).toBeGreaterThan(0)
    // Cash movements must not add shippingCollected or goodsCollected income to any existing currency row.
    const profitAfter = (await call('admin', 'GET', '/api/reports/company-profit')).json() as { data: Array<Record<string, string>> }
    for (const beforeRow of profitBefore.data) {
      const afterRow = profitAfter.data.find((r) => r.currency === beforeRow.currency)
      if (!afterRow) continue
      expect(afterRow.shippingCollected, `shippingCollected for ${beforeRow.currency}`).toBe(beforeRow.shippingCollected)
      expect(afterRow.goodsCollected, `goodsCollected for ${beforeRow.currency}`).toBe(beforeRow.goodsCollected)
    }
  })

  it('a cashbox has one opening balance; a withdrawal cannot take more than the box holds; the withdrawal stays above zero', async () => {
    const box = await emptyBox()
    expect((await move('admin', box.id, 'OPENING_BALANCE', '100.00')).statusCode).toBe(200)
    const second = await move('admin', box.id, 'OPENING_BALANCE', '50.00')
    expect(second.statusCode).toBe(409)
    expect(second.json().error.code).toBe('OPENING_BALANCE_EXISTS')
    const over = await move('admin', box.id, 'OWNER_WITHDRAWAL', '100.01')
    expect(over.statusCode).toBe(422)
    expect(over.json().error.code).toBe('INSUFFICIENT_CASH')
    expect((await move('admin', box.id, 'OWNER_WITHDRAWAL', '100.00')).statusCode).toBe(200)
    expect(await w.bal(box.id)).toBe('0.00')
  })

  it('duplicate protection: the same request key is recorded once; a quick identical entry needs confirmation', async () => {
    const box = await emptyBox()
    const key = uid('key')
    const [a, b] = await Promise.all([
      move('admin', box.id, 'OWNER_INJECTION', '70.00', { clientMutationId: key }),
      move('admin', box.id, 'OWNER_INJECTION', '70.00', { clientMutationId: key }),
    ])
    expect(a.statusCode).toBe(200)
    expect(b.statusCode).toBe(200)
    expect(a.json().id).toBe(b.json().id)
    expect(await w.bal(box.id)).toBe('70.00')

    const first = await move('admin', box.id, 'OWNER_INJECTION', '33.00')
    expect(first.statusCode).toBe(200)
    const repeat = await move('admin', box.id, 'OWNER_INJECTION', '33.00')
    expect(repeat.statusCode).toBe(409)
    expect(repeat.json().error.code).toBe('POSSIBLE_DUPLICATE')
    expect((await move('admin', box.id, 'OWNER_INJECTION', '33.00', { confirmDuplicate: true })).statusCode).toBe(200)
    expect(await w.bal(box.id)).toBe('136.00')
  })

  it('bad input is refused: no reason, zero, negative, many decimals, future date, a customer account', async () => {
    const box = await emptyBox()
    expect((await move('admin', box.id, 'OWNER_INJECTION', '10.00', { reason: '' })).statusCode).toBe(422)
    for (const amount of ['0', '-1', '1.005', 'abc']) expect([400, 422], amount).toContain((await move('admin', box.id, 'OWNER_INJECTION', amount)).statusCode)
    expect((await move('admin', box.id, 'OWNER_INJECTION', '10.00', { occurredAt: '2099-01-01' })).statusCode).toBe(422)
    const customerAccount = await prisma.account.findFirstOrThrow({ where: { type: 'CUSTOMER' } })
    expect((await move('admin', customerAccount.id, 'OWNER_INJECTION', '10.00')).statusCode).toBe(422)
    expect(await w.bal(box.id)).toBe('0.00')
  })

  it('cash count: a matching count posts nothing; a difference needs an explanation and waits for approval; nothing changes before approval', async () => {
    const box = await emptyBox()
    await move('admin', box.id, 'OPENING_BALANCE', '200.00')
    const ledgerBefore = await prisma.ledgerEntry.count({ where: { accountId: box.id } })
    const matched = await call('finance', 'POST', '/api/cash/counts', { accountId: box.id, countedAmount: '200.00' })
    expect(matched.statusCode).toBe(200)
    expect(matched.json().status).toBe('MATCHED')
    expect(matched.json().difference).toBe('0')

    const noWhy = await call('finance', 'POST', '/api/cash/counts', { accountId: box.id, countedAmount: '190.00' })
    expect(noWhy.statusCode).toBe(422)
    const short = await call('finance', 'POST', '/api/cash/counts', { accountId: box.id, countedAmount: '190.00', explanation: 'Ten missing after the Friday rush' })
    expect(short.statusCode).toBe(200)
    expect(short.json().status).toBe('PENDING_APPROVAL')
    expect(Number(short.json().difference)).toBe(-10)
    expect(Number(short.json().systemBalance)).toBe(200)
    expect(await prisma.ledgerEntry.count({ where: { accountId: box.id } })).toBe(ledgerBefore)
    expect(await w.bal(box.id)).toBe('200.00')

    // who may decide: not the counter (unless Admin), not people without the approve right
    const id = short.json().id as string
    expect((await call('turkey', 'POST', `/api/cash/counts/${id}/decision`, { decision: 'APPROVE' })).statusCode).toBe(403)
    expect((await call('owner', 'POST', `/api/cash/counts/${id}/decision`, { decision: 'APPROVE' })).statusCode).toBe(403)
    await prisma.user.update({ where: { id: w.finance }, data: { permissionGrants: [...grants.finance, 'finance:approve'] } })
    const self = await call('finance', 'POST', `/api/cash/counts/${id}/decision`, { decision: 'APPROVE' })
    expect(self.statusCode).toBe(403)
    expect(self.json().error.code).toBe('SELF_APPROVAL')
    await prisma.user.update({ where: { id: w.finance }, data: { permissionGrants: grants.finance } })

    // the Admin approves: one adjustment entry, the box now matches the count; it is not an expense
    const approved = await call('admin', 'POST', `/api/cash/counts/${id}/decision`, { decision: 'APPROVE', note: 'Checked the till roll' })
    expect(approved.statusCode).toBe(200)
    expect(approved.json().status).toBe('APPROVED')
    expect(await w.bal(box.id)).toBe('190.00')
    const adj = await prisma.ledgerEntry.findMany({ where: { accountId: box.id, referenceType: 'CASH_COUNT' } })
    expect(adj).toHaveLength(1)
    expect(adj[0].type).toBe('ADJUSTMENT')
    expect(adj[0].credit.toFixed(2)).toBe('10.00')
    // a decision is made once
    expect((await call('admin', 'POST', `/api/cash/counts/${id}/decision`, { decision: 'REJECT', note: 'second thoughts' })).statusCode).toBe(409)
    expect(await w.bal(box.id)).toBe('190.00')
  })

  it('a rejected difference is recorded and posts nothing; extra cash found is added only after approval; rejecting needs a reason', async () => {
    const box = await emptyBox()
    await move('admin', box.id, 'OPENING_BALANCE', '100.00')
    const over = await call('owner', 'POST', '/api/cash/counts', { accountId: box.id, countedAmount: '120.00', explanation: 'Twenty more than the system' })
    const overId = over.json().id as string
    expect((await call('admin', 'POST', `/api/cash/counts/${overId}/decision`, { decision: 'REJECT' })).statusCode).toBe(422)
    const rejected = await call('admin', 'POST', `/api/cash/counts/${overId}/decision`, { decision: 'REJECT', note: 'Recount tomorrow, a payment was not entered yet' })
    expect(rejected.json().status).toBe('REJECTED')
    expect(await w.bal(box.id)).toBe('100.00')

    const more = await call('owner', 'POST', '/api/cash/counts', { accountId: box.id, countedAmount: '120.00', explanation: 'Still twenty more after recount' })
    expect((await call('admin', 'POST', `/api/cash/counts/${more.json().id}/decision`, { decision: 'APPROVE' })).statusCode).toBe(200)
    expect(await w.bal(box.id)).toBe('120.00')
    const all = (await call('finance', 'GET', `/api/cash/counts?accountId=${box.id}`)).json() as { data: Array<{ status: string }> }
    expect(all.data.map((c) => c.status).sort()).toEqual(['APPROVED', 'REJECTED'])
  })

  it('an approved loss cannot take the cashbox below zero if the money was spent after the count', async () => {
    const box = await emptyBox()
    await move('admin', box.id, 'OPENING_BALANCE', '100.00')
    const count = await call('owner', 'POST', '/api/cash/counts', { accountId: box.id, countedAmount: '40.00', explanation: 'Sixty missing' })
    await createExpense(prisma, { category: 'OTHER', amount: '70.00', currencyId: w.usd, expenseDate: new Date(), description: 'spent after the count', createdById: w.finance, cashboxAccountId: box.id })
    const res = await call('admin', 'POST', `/api/cash/counts/${count.json().id}/decision`, { decision: 'APPROVE' })
    expect(res.statusCode).toBe(422)
    expect(res.json().error.code).toBe('INSUFFICIENT_CASH')
    expect((await prisma.cashCount.findUniqueOrThrow({ where: { id: count.json().id } })).status).toBe('PENDING_APPROVAL')
  })

  it('cashbox summary and data checks report waiting differences and negative cash', async () => {
    const box = await emptyBox()
    await move('admin', box.id, 'OPENING_BALANCE', '50.00')
    await call('owner', 'POST', '/api/cash/counts', { accountId: box.id, countedAmount: '45.00', explanation: 'Five short' })
    const summary = (await call('finance', 'GET', '/api/cash/summary')).json() as { data: Array<{ id: string; balance: string; pendingCounts: number; hasOpeningBalance: boolean }> }
    const row = summary.data.find((b) => b.id === box.id)!
    expect(row.balance).toBe('50.00')
    expect(row.pendingCounts).toBe(1)
    expect(row.hasOpeningBalance).toBe(true)

    // a negative box (made directly in the database, as legacy data could be) is reported, not hidden
    const bad = await emptyBox()
    await prisma.ledgerEntry.create({ data: { accountId: bad.id, entryNumber: uid('LED'), type: 'ADJUSTMENT', referenceType: 'MANUAL', description: 'legacy', debit: '0', credit: '9.00', currencyId: w.usd, occurredAt: new Date(), createdById: w.owner } })
    const checks = await runDataChecks(prisma)
    expect(checks.checks.find((c) => c.id === 'cashbox-negative')!.count).toBeGreaterThanOrEqual(1)
    expect(checks.checks.find((c) => c.id === 'cash-count-waiting')!.count).toBeGreaterThanOrEqual(1)
    expect((await call('turkey', 'GET', '/api/finance/data-checks')).statusCode).toBe(403)
    expect((await call('finance', 'GET', '/api/finance/data-checks')).statusCode).toBe(200)
  })
})
