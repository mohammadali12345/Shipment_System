import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildApp } from '../app.js'
import type { FastifyInstance } from 'fastify'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()

const ROLE_EMAILS = {
  OWNER: 'owner@dev.shiperp.local',
  ADMIN: 'admin@dev.shiperp.local',
  TURKEY_OPERATIONS: 'turkey@dev.shiperp.local',
  LEBANON_OPERATIONS: 'lebanon@dev.shiperp.local',
  FINANCE: 'finance@dev.shiperp.local',
  DRIVER: 'driver@dev.shiperp.local',
} as const

type RoleKey = keyof typeof ROLE_EMAILS

async function login(app: FastifyInstance, email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password: TEST_PASSWORD },
  })
  expect(res.statusCode).toBe(200)
  return res.json() as { token: string }
}

describe.skipIf(!runIntegration)('phase K17 permissions (PostgreSQL)', () => {
  let app: FastifyInstance
  const tokens: Partial<Record<RoleKey, string>> = {}
  let sampleAccountId: string
  let sampleCurrencyId: string

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
    await prisma.$connect()

    for (const [role, email] of Object.entries(ROLE_EMAILS) as [RoleKey, string][]) {
      tokens[role] = (await login(app, email)).token
    }

    const account = await prisma.account.findFirstOrThrow({ where: { type: 'CUSTOMER' } })
    sampleAccountId = account.id
    sampleCurrencyId = account.currencyId
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  const accountsCases: Array<{ role: RoleKey; status: number }> = [
    { role: 'OWNER', status: 200 },
    { role: 'ADMIN', status: 200 },
    { role: 'FINANCE', status: 200 },
    { role: 'TURKEY_OPERATIONS', status: 403 },
    { role: 'LEBANON_OPERATIONS', status: 403 },
    { role: 'DRIVER', status: 403 },
  ]

  it.each(accountsCases)('GET /api/accounts as $role → $status', async ({ role, status }) => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/accounts?page=1&pageSize=5',
      headers: { authorization: `Bearer ${tokens[role]}` },
    })
    expect(res.statusCode).toBe(status)
  })

  const financeWriteCases: Array<{ role: RoleKey; forbidden: boolean }> = [
    { role: 'OWNER', forbidden: false },
    { role: 'ADMIN', forbidden: false },
    { role: 'FINANCE', forbidden: false },
    { role: 'TURKEY_OPERATIONS', forbidden: false },
    { role: 'LEBANON_OPERATIONS', forbidden: false },
    { role: 'DRIVER', forbidden: true },
  ]

  const transferWriteCases: Array<{ role: RoleKey; forbidden: boolean }> = [
    { role: 'OWNER', forbidden: false },
    { role: 'ADMIN', forbidden: false },
    { role: 'FINANCE', forbidden: false },
    { role: 'TURKEY_OPERATIONS', forbidden: true },
    { role: 'LEBANON_OPERATIONS', forbidden: true },
    { role: 'DRIVER', forbidden: true },
  ]

  it.each(transferWriteCases)('POST /api/transfers as $role → forbidden=$forbidden', async ({ role, forbidden }) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/transfers',
      headers: { authorization: `Bearer ${tokens[role]}` },
      payload: {
        fromAccountId: sampleAccountId,
        toAccountId: sampleAccountId,
        amount: '1.00',
        clientMutationId: `k17-trf-${role}-${Date.now()}`,
      },
    })
    if (forbidden) {
      expect(res.statusCode).toBe(403)
    } else {
      expect(res.statusCode).not.toBe(403)
    }
  })

  it.each(financeWriteCases)('POST /api/expenses as $role → forbidden=$forbidden', async ({ role, forbidden }) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/expenses',
      headers: { authorization: `Bearer ${tokens[role]}` },
      payload: {
        category: 'OTHER',
        amount: '1.00',
        currencyId: sampleCurrencyId,
        expenseDate: new Date().toISOString(),
        description: `K17 permission probe ${role}`,
        clientMutationId: `k17-exp-${role}-${Date.now()}`,
      },
    })
    if (forbidden) {
      expect(res.statusCode).toBe(403)
    } else {
      expect(res.statusCode).not.toBe(403)
    }
  })

  const receivingsCases: Array<{ role: RoleKey; status: number }> = [
    { role: 'OWNER', status: 200 },
    { role: 'ADMIN', status: 200 },
    { role: 'TURKEY_OPERATIONS', status: 200 },
    { role: 'LEBANON_OPERATIONS', status: 403 },
    { role: 'FINANCE', status: 403 },
    { role: 'DRIVER', status: 403 },
  ]

  it.each(receivingsCases)('GET /api/receivings as $role → $status', async ({ role, status }) => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/receivings?page=1&pageSize=5',
      headers: { authorization: `Bearer ${tokens[role]}` },
    })
    expect(res.statusCode).toBe(status)
  })
})
