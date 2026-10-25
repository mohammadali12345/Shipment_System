import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildApp } from '../app.js'
import type { FastifyInstance } from 'fastify'
import { listCollections } from '../services/finance/financeService.js'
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

describe.skipIf(!runIntegration)('collections list (PostgreSQL)', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('lists collections with pagination and relations', async () => {
    const result = await listCollections(prisma, { page: 1, pageSize: 10, skip: 0, take: 10 })
    expect(result.data.length).toBeGreaterThan(0)
    expect(result.pagination.total).toBeGreaterThan(0)
    const first = result.data[0]
    expect(first.currency).toBeTruthy()
    expect(first.customer).toBeTruthy()
    expect(first.delivery).toBeTruthy()
    expect(first.shipment).toBeTruthy()
  })

  it('filters by deliveryId', async () => {
    const collection = await prisma.collection.findFirstOrThrow()
    const result = await listCollections(prisma, {
      page: 1,
      pageSize: 10,
      skip: 0,
      take: 10,
      deliveryId: collection.deliveryId,
    })
    expect(result.data.every((c) => c.deliveryId === collection.deliveryId)).toBe(true)
  })

  it('GET /api/collections requires auth and collections:read permission', async () => {
    const unauth = await app.inject({ method: 'GET', url: '/api/collections' })
    expect(unauth.statusCode).toBe(401)

    // Turkey Ops does not have collections:read; Finance was granted it in a5e3539.
    const { token: turkeyToken } = await login(app, 'turkey@dev.shiperp.local')
    const forbidden = await app.inject({
      method: 'GET',
      url: '/api/collections',
      headers: { authorization: `Bearer ${turkeyToken}` },
    })
    expect(forbidden.statusCode).toBe(403)

    const { token } = await login(app, 'lebanon@dev.shiperp.local')
    const res = await app.inject({
      method: 'GET',
      url: '/api/collections?page=1&pageSize=5',
      headers: { authorization: `Bearer ${token}` },
    })
    expect(res.statusCode).toBe(200)
    const body = res.json() as { data: unknown[]; pagination: { total: number } }
    expect(Array.isArray(body.data)).toBe(true)
    expect(body.pagination.total).toBeGreaterThanOrEqual(0)
  })

  it('DRIVER role only sees own collections', async () => {
    const driverUser = await prisma.user.findUniqueOrThrow({ where: { email: 'driver@dev.shiperp.local' } })
    if (!driverUser.driverId) return

    const { token } = await login(app, 'driver@dev.shiperp.local')
    const res = await app.inject({
      method: 'GET',
      url: '/api/collections?page=1&pageSize=50',
      headers: { authorization: `Bearer ${token}` },
    })
    expect(res.statusCode).toBe(200)
    const body = res.json() as { data: Array<{ driverId: string | null }> }
    for (const row of body.data) {
      expect(row.driverId).toBe(driverUser.driverId)
    }
  })
})
