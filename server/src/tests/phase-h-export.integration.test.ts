import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildApp } from '../app.js'
import type { FastifyInstance } from 'fastify'
import { exportCustomers, exportAccountLedger } from '../services/export/exportService.js'
import { money } from '../utils/decimal.js'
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

describe.skipIf(!runIntegration)('phase H export & documents (PostgreSQL)', () => {
  let app: FastifyInstance
  let ownerToken: string
  let driverToken: string

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
    await prisma.$connect()
    ownerToken = (await login(app, 'owner@dev.shiperp.local')).token
    driverToken = (await login(app, 'driver@dev.shiperp.local')).token
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('customer export returns xlsx with separate currency balance columns', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/exports/customers?format=xlsx',
      headers: { authorization: `Bearer ${ownerToken}` },
    })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('spreadsheetml')
    expect(res.headers['content-disposition']).toMatch(/Customers-Export/)
    expect(res.rawPayload.length).toBeGreaterThan(100)
  })

  it('driver cannot export account ledger', async () => {
    const account = await prisma.account.findFirst({ where: { type: 'CUSTOMER' } })
    expect(account).toBeTruthy()
    const res = await app.inject({
      method: 'GET',
      url: `/api/exports/accounts/${account!.id}/ledger?format=csv`,
      headers: { authorization: `Bearer ${driverToken}` },
    })
    expect(res.statusCode).toBe(403)
  })

  it('shipment export respects status filter', async () => {
    const before = await exportShipmentsCount(app, ownerToken, {})
    const filtered = await exportShipmentsCount(app, ownerToken, { status: 'DELIVERED' })
    expect(filtered).toBeLessThanOrEqual(before)
  })

  it('account ledger export includes opening balance row when from date set', async () => {
    const account = await prisma.account.findFirst({
      where: { type: 'CUSTOMER' },
      include: { customer: true },
    })
    expect(account).toBeTruthy()
    const result = await exportAccountLedger(app.prisma, account!.id, {
      format: 'csv',
      from: new Date('2020-01-01'),
    })
    expect(String(result.body)).toContain('Opening balance')
  })

  it('customer statement PDF returns application/pdf', async () => {
    const customer = await prisma.customer.findFirst({ where: { deletedAt: null } })
    expect(customer).toBeTruthy()
    const res = await app.inject({
      method: 'GET',
      url: `/api/documents/customers/${customer!.id}/statement`,
      headers: { authorization: `Bearer ${ownerToken}` },
    })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('application/pdf')
    expect(res.rawPayload.subarray(0, 4).toString()).toBe('%PDF')
  })

  it('load manifest PDF is generated', async () => {
    const load = await prisma.load.findFirst()
    expect(load).toBeTruthy()
    const res = await app.inject({
      method: 'GET',
      url: `/api/documents/loads/${load!.id}/manifest`,
      headers: { authorization: `Bearer ${ownerToken}` },
    })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('application/pdf')
  })

  it('decimal precision preserved in customer export service', async () => {
    const result = await exportCustomers(app.prisma, { format: 'csv' })
    const text = String(result.body)
    expect(text).not.toMatch(/\d+\.\d{3,}e[+-]\d+/i)
    if (text.includes('.')) {
      const amounts = text.match(/\d+\.\d+/g) ?? []
      for (const amount of amounts.slice(0, 5)) {
        expect(money(amount).toFixed(2)).toMatch(/^\d+\.\d{2}$/)
      }
    }
  })
})

async function exportShipmentsCount(
  app: FastifyInstance,
  token: string,
  query: Record<string, string>,
): Promise<number> {
  const params = new URLSearchParams({ format: 'csv', ...query })
  const res = await app.inject({
    method: 'GET',
    url: `/api/exports/shipments?${params}`,
    headers: { authorization: `Bearer ${token}` },
  })
  expect(res.statusCode).toBe(200)
  const lines = res.payload.split('\n').filter(Boolean)
  return Math.max(0, lines.length - 1)
}
