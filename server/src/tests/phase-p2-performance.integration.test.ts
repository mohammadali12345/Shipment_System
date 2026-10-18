/**
 * Phase 6: speed with a big list. 5,000 extra customers are added to the ISOLATED test database, then the main list and
 * search screens must still answer quickly (a search must never load everything). The extra customers are removed after.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'

const prisma = new PrismaClient()
const TAG = `PERF-${Date.now()}`
const BUDGET_MS = 1500

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('List speed with 5,000 extra customers (isolated database)', () => {
  let app: FastifyInstance
  let token = ''

  const timed = async (url: string) => {
    const start = performance.now()
    const res = await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } })
    return { ms: performance.now() - start, res }
  }

  beforeAll(async () => {
    const name = new URL(process.env.DATABASE_URL ?? 'postgresql://x/none').pathname
    if (!/_test$/.test(name)) throw new Error('Refused: this test only runs on the isolated test database (name ends _test).')
    await prisma.$connect()
    await prisma.customer.createMany({
      data: Array.from({ length: 5000 }, (_, i) => ({
        code: `${TAG}-${i}`,
        name: `${TAG} Customer ${i}`,
        phone: `9611${String(i).padStart(6, '0')}`,
      })),
    })
    app = await buildApp()
    await app.ready()
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'owner@dev.shiperp.local', password: TEST_PASSWORD } })
    token = (res.json() as { token: string }).token
  }, 120_000)

  afterAll(async () => {
    await prisma.customer.deleteMany({ where: { code: { startsWith: TAG } } })
    await app.close()
    await prisma.$disconnect()
  })

  it('the customer list, a search and the first page of other lists answer within the time limit', async () => {
    const urls = [
      '/api/customers?page=1&pageSize=20',
      `/api/customers?search=${encodeURIComponent(`${TAG} Customer 4321`)}&pageSize=20`,
      `/api/customers?search=${encodeURIComponent('96110043')}&pageSize=20`,
      '/api/customers?page=250&pageSize=20',
      '/api/shipments?page=1&pageSize=20',
      '/api/receivings?page=1&pageSize=20',
    ]
    const slow: string[] = []
    for (const url of urls) {
      await timed(url) // warm-up so the first call does not include connection set-up
      const { ms, res } = await timed(url)
      expect(res.statusCode, url).toBe(200)
      if (ms > BUDGET_MS) slow.push(`${url}: ${Math.round(ms)} ms`)
    }
    expect(slow, `slower than ${BUDGET_MS} ms:\n${slow.join('\n')}`).toEqual([])
  })

  it('a search returns at most one page of results, not all 5,000', async () => {
    const { res } = await timed(`/api/customers?search=${encodeURIComponent(TAG)}&pageSize=20`)
    const body = res.json() as { data: unknown[]; total?: number; pagination?: { total: number } }
    expect(body.data.length).toBeLessThanOrEqual(20)
    expect(body.total ?? body.pagination?.total ?? 5000).toBeGreaterThanOrEqual(5000)
  })
})
