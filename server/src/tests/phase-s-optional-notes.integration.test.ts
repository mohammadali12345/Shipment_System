/**
 * Notes and descriptions are optional: leaving them empty must save, with a sensible automatic text.
 * Isolated database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `PHASE-S-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`
const phone = () => `+9617${String(Date.now() + ++seq).slice(-7)}`

describe.skipIf(!runIntegration)('Optional descriptions (isolated database)', () => {
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  const call = (role: string, method: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } })

  beforeAll(async () => {
    await prisma.$connect()
    const [{ current_database: db }] = await prisma.$queryRaw<Array<{ current_database: string }>>`SELECT current_database()`
    if (db === 'ship_erp') throw new Error('Refusing to run against the business database.')
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'finance', 'lebanon']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('an expense saves without a description and gets one from its category', async () => {
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const res = await call('finance', 'POST', '/api/expenses', {
      category: 'INTERNATIONAL_FREIGHT',
      amount: '12.00',
      currencyId: usd.id,
      expenseDate: '2026-10-15',
      description: '   ',
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().description).toBe('International freight')
    const custom = await call('finance', 'POST', '/api/expenses', {
      category: 'OTHER', amount: '3.00', currencyId: usd.id, expenseDate: '2026-10-15', description: 'Office tape',
    })
    expect(custom.json().description).toBe('Office tape')
  })

  it('an extra charge and an employee advance save without a description', async () => {
    const customer = await call('owner', 'POST', '/api/customers', { name: uid('cust'), phone: phone() })
    const account = await prisma.account.findFirstOrThrow({ where: { customerId: customer.json().id } })
    const charge = await call('finance', 'POST', '/api/charges', { accountId: account.id, amount: '5.00' })
    expect(charge.statusCode).toBe(200)
    expect(charge.json().description).toBe('Additional charge')

    const emp = await call('finance', 'POST', '/api/employees', { name: uid('emp'), phone: phone(), roleTitle: 'Clerk' })
    const empAccount = await prisma.account.findFirstOrThrow({ where: { employeeId: emp.json().id } })
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const cashbox = await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd.id, label: { contains: 'Lebanon', mode: 'insensitive' } } })
    const advance = await call('finance', 'POST', '/api/advances', { employeeAccountId: empAccount.id, amount: '10.00', cashboxAccountId: cashbox.id })
    expect(advance.statusCode).toBe(200)
    expect(advance.json().description).toBe('Advance')
  })

  it('reasons that protect money or access are still required', async () => {
    const customer = await call('owner', 'POST', '/api/customers', { name: uid('cust'), phone: phone() })
    const blocked = await call('owner', 'PATCH', `/api/customers/${customer.json().id}`, { status: 'BLOCKED' })
    expect(blocked.statusCode).toBeGreaterThanOrEqual(400)
  })
})
