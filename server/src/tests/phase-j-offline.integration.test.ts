import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildApp } from '../app.js'
import type { FastifyInstance } from 'fastify'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()

async function login(app: FastifyInstance, email = 'owner@dev.shiperp.local') {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password: TEST_PASSWORD },
  })
  expect(res.statusCode).toBe(200)
  return res.json() as { token: string }
}

describe.skipIf(!runIntegration)('Phase J offline idempotency (PostgreSQL)', () => {
  let app: FastifyInstance
  let token: string

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
    token = (await login(app)).token
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('create customer with clientMutationId is idempotent (exactly one row)', async () => {
    const mutationId = `offline-test-${Date.now()}`
    const phone = `9617${String(Date.now()).slice(-7)}`
    const payload = {
      name: `Offline Idem ${Date.now()}`,
      phone,
      clientMutationId: mutationId,
    }
    const first = await app.inject({
      method: 'POST',
      url: '/api/customers',
      headers: { authorization: `Bearer ${token}` },
      payload,
    })
    expect(first.statusCode).toBe(200)
    const second = await app.inject({
      method: 'POST',
      url: '/api/customers',
      headers: { authorization: `Bearer ${token}` },
      payload,
    })
    expect(second.statusCode).toBe(200)
    const a = first.json() as { id: string; code: string }
    const b = second.json() as { id: string; code: string }
    expect(a.id).toBe(b.id)
    expect(a.code).toBe(b.code)

    const count = await prisma.customer.count({ where: { clientMutationId: mutationId } })
    expect(count).toBe(1)

    // Unique constraint is the final DB protection
    await expect(
      prisma.customer.create({
        data: {
          code: `C-X${Date.now().toString().slice(-5)}`,
          name: 'Dup constraint',
          phone: `9618${String(Date.now()).slice(-7)}`,
          clientMutationId: mutationId,
        },
      }),
    ).rejects.toThrow()
  })

  it('uncertain-response retry with same clientMutationId does not duplicate', async () => {
    const mutationId = `offline-retry-${Date.now()}`
    const phone = `9617${String(Date.now() + 1).slice(-7)}`
    const payload = {
      name: `Retry Idem ${Date.now()}`,
      phone,
      clientMutationId: mutationId,
    }
    const results = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/customers',
        headers: { authorization: `Bearer ${token}` },
        payload,
      }),
      app.inject({
        method: 'POST',
        url: '/api/customers',
        headers: { authorization: `Bearer ${token}` },
        payload,
      }),
      app.inject({
        method: 'POST',
        url: '/api/customers',
        headers: { authorization: `Bearer ${token}` },
        payload,
      }),
    ])
    for (const r of results) expect(r.statusCode).toBe(200)
    const ids = new Set(results.map((r) => (r.json() as { id: string }).id))
    expect(ids.size).toBe(1)
    expect(await prisma.customer.count({ where: { clientMutationId: mutationId } })).toBe(1)
  })

  it('repeated receiving clientMutationId returns same row', async () => {
    const customer = await prisma.customer.findFirstOrThrow({ where: { deletedAt: null } })
    const merchant = await prisma.merchant.findFirstOrThrow()
    const goodsType = await prisma.goodsType.findFirstOrThrow()
    const currency = await prisma.currency.findFirstOrThrow({ where: { code: 'USD' } })
    const mutationId = `rcv-offline-${Date.now()}`
    const payload = {
      customerId: customer.id,
      merchantId: merchant.id,
      goodsTypeId: goodsType.id,
      description: 'Offline idempotency test',
      parcels: 1,
      pieces: 1,
      weightKg: '1.0',
      goodsInvoiceValue: '10.00',
      goodsCurrencyId: currency.id,
      clientMutationId: mutationId,
    }
    const first = await app.inject({
      method: 'POST',
      url: '/api/receivings',
      headers: { authorization: `Bearer ${token}` },
      payload,
    })
    expect(first.statusCode).toBe(200)
    const second = await app.inject({
      method: 'POST',
      url: '/api/receivings',
      payload,
      headers: { authorization: `Bearer ${token}` },
    })
    expect(second.statusCode).toBe(200)
    expect((first.json() as { id: string }).id).toBe((second.json() as { id: string }).id)
  })

  it('driver cannot create customer (permission recheck)', async () => {
    const driverToken = (await login(app, 'driver@dev.shiperp.local')).token
    const res = await app.inject({
      method: 'POST',
      url: '/api/customers',
      headers: { authorization: `Bearer ${driverToken}` },
      payload: {
        name: 'Should Fail',
        phone: '96171110000',
        clientMutationId: `forbidden-${Date.now()}`,
      },
    })
    expect(res.statusCode).toBe(403)
  })
})
