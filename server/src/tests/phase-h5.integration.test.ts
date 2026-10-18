import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildApp } from '../app.js'
import type { FastifyInstance } from 'fastify'
import { createPdfDocument, pdfToBuffer } from '../services/documents/pdfBuilder.js'
import { pickFont } from '../services/documents/pdfFonts.js'
import { updateLoadMetadata } from '../services/operations/loadService.js'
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

describe.skipIf(!runIntegration)('phase H.5 QA (PostgreSQL)', () => {
  let app: FastifyInstance
  let ownerToken: string
  let turkeyToken: string

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
    await prisma.$connect()
    ownerToken = (await login(app, 'owner@dev.shiperp.local')).token
    turkeyToken = (await login(app, 'turkey@dev.shiperp.local')).token
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('health and owner login work', async () => {
    const health = await app.inject({ method: 'GET', url: '/health' })
    expect(health.statusCode).toBe(200)
    expect(health.json().ok).toBe(true)

    const dash = await app.inject({
      method: 'GET',
      url: '/api/dashboard',
      headers: { authorization: `Bearer ${ownerToken}` },
    })
    expect(dash.statusCode).toBe(200)
  })

  it('document exports return valid binary payloads', async () => {
    const checks: Array<{ url: string; expectPdf?: boolean; expectXlsx?: boolean }> = [
      { url: '/api/exports/customers?format=xlsx', expectXlsx: true },
      { url: '/api/exports/shipments?format=xlsx', expectXlsx: true },
      { url: '/api/exports/collections?format=xlsx', expectXlsx: true },
      { url: '/api/exports/reports/expenses?format=xlsx', expectXlsx: true },
    ]

    for (const check of checks) {
      const res = await app.inject({
        method: 'GET',
        url: check.url,
        headers: { authorization: `Bearer ${ownerToken}` },
      })
      expect(res.statusCode, check.url).toBe(200)
      expect(res.headers['content-disposition']).toMatch(/filename="/)
      if (check.expectXlsx) {
        expect(res.rawPayload.subarray(0, 2).toString()).toBe('PK')
      }
    }

    const account = await prisma.account.findFirst({ where: { type: 'CUSTOMER' } })
    expect(account).toBeTruthy()
    const ledger = await app.inject({
      method: 'GET',
      url: `/api/exports/accounts/${account!.id}/ledger?format=csv`,
      headers: { authorization: `Bearer ${ownerToken}` },
    })
    expect(ledger.statusCode).toBe(200)
    expect(String(ledger.payload)).toContain('Party Code')

    const customer = await prisma.customer.findFirst({ where: { deletedAt: null } })
    const load = await prisma.load.findFirst()
    const collection = await prisma.collection.findFirst()
    const receiving = await prisma.receiving.findFirst()
    const driver = await prisma.driver.findFirst()

    const pdfs = [
      customer && `/api/documents/customers/${customer.id}/statement`,
      account && `/api/documents/accounts/${account.id}/statement`,
      collection && `/api/documents/collections/${collection.id}/receipt`,
      receiving && `/api/documents/receivings/${receiving.id}/packing-list`,
      load && `/api/documents/loads/${load.id}/manifest`,
      driver && `/api/documents/drivers/${driver.id}/delivery-sheet`,
      '/api/documents/reports/collections',
      '/api/documents/reports/expenses/pdf',
      '/api/documents/reports/load-profit/pdf',
    ].filter(Boolean) as string[]

    for (const url of pdfs) {
      const res = await app.inject({
        method: 'GET',
        url,
        headers: { authorization: `Bearer ${ownerToken}` },
      })
      expect(res.statusCode, url).toBe(200)
      expect(res.headers['content-type']).toBe('application/pdf')
      expect(res.rawPayload.length).toBeGreaterThan(500)
      expect(res.rawPayload.subarray(0, 4).toString()).toBe('%PDF')
    }
  })

  it('Arabic text uses Noto Arabic font in PDF generation', async () => {
    expect(pickFont('محمد')).toBe('NotoArabic')
    expect(pickFont('Customer ABC')).toBe('Helvetica')
    const doc = createPdfDocument()
    doc.fontSize(12).font(pickFont('عميل: محمد الحلبي')).text('عميل: محمد الحلبي — Beirut')
    const buffer = await pdfToBuffer(doc)
    expect(buffer.length).toBeGreaterThan(800)
    expect(buffer.subarray(0, 4).toString()).toBe('%PDF')
  })

  it('allows load metadata edit in PREPARING and forbids after arrival processed', async () => {
    const owner = await prisma.user.findFirstOrThrow({ where: { email: 'owner@dev.shiperp.local' } })
    const { createLoad } = await import('../services/operations/shipmentLoadService.js')
    let load = await prisma.load.findFirst({
      where: { arrivalProcessedAt: null, status: { in: ['PREPARING', 'LOADING'] } },
    })
    if (!load) {
      load = await createLoad(prisma, {
        method: 'AIR',
        origin: 'Istanbul',
        destination: 'Beirut',
        createdById: owner.id,
        notes: 'H.5 editable load',
      })
    }

    const updated = await updateLoadMetadata(
      prisma,
      load.id,
      { notes: `QA note ${Date.now()}`, origin: 'Istanbul' },
      owner.id,
    )
    expect(updated.origin).toBe('Istanbul')

    const processed = await prisma.load.findFirst({ where: { arrivalProcessedAt: { not: null } } })
    if (processed) {
      await expect(
        updateLoadMetadata(prisma, processed.id, { notes: 'blocked' }, owner.id),
      ).rejects.toMatchObject({ code: 'LOAD_LOCKED' })
    }

    const closed = await prisma.load.findFirst({ where: { status: 'CLOSED' } })
    if (closed) {
      await expect(
        updateLoadMetadata(prisma, closed.id, { notes: 'blocked' }, owner.id),
      ).rejects.toMatchObject({ code: 'LOAD_CLOSED' })
    }
  })

  it('driver settlement uses existing settlements API with currency-safe account', async () => {
    const driverAccount = await prisma.account.findFirst({
      where: { type: 'DRIVER' },
      include: { currency: true, driver: true },
    })
    expect(driverAccount?.driver).toBeTruthy()

    const res = await app.inject({
      method: 'POST',
      url: '/api/settlements',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        accountId: driverAccount!.id,
        submittedAmount: '0.00',
        notes: 'H.5 driver settlement test',
      },
    })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.currencyId).toBe(driverAccount!.currencyId)
    expect(body.currency?.code).toBe(driverAccount!.currency.code)
    expect(body.settlementNumber).toMatch(/^SET-/)
  })

  it('turkey role cannot export account ledger', async () => {
    const account = await prisma.account.findFirst({ where: { type: 'CUSTOMER' } })
    const res = await app.inject({
      method: 'GET',
      url: `/api/exports/accounts/${account!.id}/ledger?format=csv`,
      headers: { authorization: `Bearer ${turkeyToken}` },
    })
    expect(res.statusCode).toBe(403)
  })
})
