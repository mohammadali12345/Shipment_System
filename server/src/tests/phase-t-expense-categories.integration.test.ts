/**
 * Admin-managed expense categories. Isolated database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `PHASE-T-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(!runIntegration)('Expense categories (isolated database)', () => {
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  let usdId = ''
  let ownerId = ''
  let customsOriginalName = ''

  const call = (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } })
  const expense = (role: string, extra: Record<string, unknown>) =>
    call(role, 'POST', '/api/expenses', { amount: '4.00', currencyId: usdId, expenseDate: '2026-10-16', ...extra })

  beforeAll(async () => {
    await prisma.$connect()
    const [{ current_database: db }] = await prisma.$queryRaw<Array<{ current_database: string }>>`SELECT current_database()`
    if (db === 'ship_erp') throw new Error('Refusing to run against the business database.')
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin', 'turkey', 'finance']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
    usdId = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
    ownerId = (await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })).id
    // Trim and fall back to the canonical seed value so a prior run that left CUSTOMS with an
    // empty name via afterAll doesn't produce a leading-space string in the rename template below.
    customsOriginalName = ((await prisma.expenseCategoryDef.findUniqueOrThrow({ where: { key: 'CUSTOMS' } })).name.trim()) || 'Customs'
  })

  afterAll(async () => {
    await prisma.expenseCategoryDef.update({ where: { key: 'CUSTOMS' }, data: { name: customsOriginalName, active: true } })
    await app.close()
    await prisma.$disconnect()
  })

  it('the 12 built-in categories exist and everyone who records expenses can read the list', async () => {
    const res = await call('turkey', 'GET', '/api/expense-categories')
    expect(res.statusCode).toBe(200)
    const rows = res.json() as Array<{ key: string | null; name: string }>
    expect(rows.filter((r) => r.key).length).toBe(12)
    expect(rows.some((r) => r.key === 'DRIVER_COST')).toBe(true)
  })

  it('Admin and Owner can add, rename and switch off categories; Turkey cannot', async () => {
    expect((await call('turkey', 'POST', '/api/settings/expense-categories', { name: uid('x') })).statusCode).toBe(403)
    const name = uid('Broker fees')
    const created = await call('admin', 'POST', '/api/settings/expense-categories', { name })
    expect(created.statusCode).toBe(200)
    const id = created.json().id as string
    expect(created.json().key).toBeNull()
    // Same name again, in other capitals, is refused.
    expect((await call('owner', 'POST', '/api/settings/expense-categories', { name: name.toUpperCase() })).statusCode).toBe(409)
    expect((await call('owner', 'PATCH', `/api/settings/expense-categories/${id}`, { name: `${name} (customs)` })).statusCode).toBe(200)
    expect(await prisma.auditLog.count({ where: { entityType: 'ExpenseCategory', entityId: id } })).toBeGreaterThanOrEqual(2)
  })

  it('an expense can use a custom category; it is listed under that name and counted as OTHER in reports', async () => {
    const name = uid('Port fees')
    const id = (await call('admin', 'POST', '/api/settings/expense-categories', { name })).json().id as string
    const res = await expense('finance', { categoryId: id, description: 'Port invoice' })
    expect(res.statusCode).toBe(200)
    expect(res.json().category).toBe('OTHER')
    expect(res.json().categoryId).toBe(id)
    const list = (await call('finance', 'GET', `/api/expenses?search=${encodeURIComponent('Port invoice')}&pageSize=50`)).json() as { data: Array<{ categoryLabel: string; id: string }> }
    expect(list.data.find((e) => e.id === res.json().id)?.categoryLabel).toBe(name)
  })

  it('switching a category off blocks new expenses but keeps old ones', async () => {
    const name = uid('Temp category')
    const id = (await call('admin', 'POST', '/api/settings/expense-categories', { name })).json().id as string
    const first = await expense('finance', { categoryId: id, description: 'Before off' })
    expect(first.statusCode).toBe(200)
    expect((await call('admin', 'PATCH', `/api/settings/expense-categories/${id}`, { active: false })).statusCode).toBe(200)
    const blocked = await expense('finance', { categoryId: id, description: 'After off' })
    expect(blocked.statusCode).toBe(422)
    expect(blocked.json().error.code).toBe('CATEGORY_INACTIVE')
    expect(await prisma.expense.count({ where: { id: first.json().id } })).toBe(1)
  })

  it('old expenses (built-in key only) follow a renamed built-in category and nothing historical changes', async () => {
    const old = await prisma.expense.create({
      data: {
        expenseNumber: uid('EXP'), category: 'CUSTOMS', amount: '9.00', currencyId: usdId,
        expenseDate: new Date('2026-10-01'), description: 'Old customs', createdById: ownerId,
      },
    })
    const renamed = `${customsOriginalName} and clearing ${seq}`
    expect((await call('admin', 'PATCH', `/api/settings/expense-categories/${(await prisma.expenseCategoryDef.findUniqueOrThrow({ where: { key: 'CUSTOMS' } })).id}`, { name: renamed })).statusCode).toBe(200)
    const list = (await call('finance', 'GET', `/api/expenses?search=${encodeURIComponent('Old customs')}&pageSize=50`)).json() as { data: Array<{ id: string; categoryLabel: string; amount: string; category: string }> }
    const row = list.data.find((e) => e.id === old.id)!
    expect(row.categoryLabel).toBe(renamed)
    expect(row.category).toBe('CUSTOMS')
    expect(Number(row.amount)).toBe(9)
  })

  it('the old way of sending only the built-in key still works and is linked to its built-in category', async () => {
    const res = await expense('turkey', { category: 'HANDLING', description: 'Legacy call' })
    expect(res.statusCode).toBe(200)
    const builtin = await prisma.expenseCategoryDef.findUniqueOrThrow({ where: { key: 'HANDLING' } })
    expect(res.json().categoryId).toBe(builtin.id)
    expect((await expense('turkey', { description: 'No category' })).statusCode).toBe(422)
  })
})
