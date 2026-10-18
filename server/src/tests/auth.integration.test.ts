import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildApp } from '../app.js'
import type { FastifyInstance } from 'fastify'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()

async function login(app: FastifyInstance, email: string, password = TEST_PASSWORD) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password },
  })
  expect(res.statusCode).toBe(200)
  return res.json() as { token: string; user: { role: string } }
}

describe.skipIf(!runIntegration)('auth and authorization (PostgreSQL)', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('login reads user from PostgreSQL', async () => {
    const userCount = await prisma.user.count({ where: { email: 'owner@dev.shiperp.local' } })
    expect(userCount).toBe(1)
    const result = await login(app, 'owner@dev.shiperp.local')
    expect(result.user.role).toBe('OWNER')
  })

  it('forbids DRIVER from expenses', async () => {
    const { token } = await login(app, 'driver@dev.shiperp.local')
    const res = await app.inject({
      method: 'GET',
      url: '/api/expenses',
      headers: { authorization: `Bearer ${token}` },
    })
    expect(res.statusCode).toBe(403)
  })

  it('forbids FINANCE from load status changes', async () => {
    const load = await prisma.load.findFirstOrThrow()
    const { token } = await login(app, 'finance@dev.shiperp.local')
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/loads/${load.id}/status`,
      headers: { authorization: `Bearer ${token}` },
      payload: { status: 'ON_THE_WAY' },
    })
    expect(res.statusCode).toBe(403)
  })

  it('allows TURKEY_OPERATIONS receivings but not finance accounts', async () => {
    const { token } = await login(app, 'turkey@dev.shiperp.local')
    const receivings = await app.inject({
      method: 'GET',
      url: '/api/receivings?page=1&pageSize=5',
      headers: { authorization: `Bearer ${token}` },
    })
    expect(receivings.statusCode).toBe(200)

    const accounts = await app.inject({
      method: 'GET',
      url: '/api/accounts',
      headers: { authorization: `Bearer ${token}` },
    })
    expect(accounts.statusCode).toBe(403)
  })
})
