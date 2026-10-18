import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildApp } from '../app.js'
import type { FastifyInstance } from 'fastify'
import { parseCsvBuffer } from '../services/import/parser/parseCsv.js'
import { parseDateValue } from '../services/import/normalizers/dates.js'
import { parseMoneyValue, parseCurrencyCode } from '../services/import/normalizers/money.js'
import { customerOpeningBalanceEntry } from '../services/import/finance/openingBalanceSign.js'
import { parseSequenceSuffix, bumpSequenceIfHigher } from '../services/import/reconciliation/numberSequenceReconcile.js'
import { sha256File } from '../services/import/parser/fileSafety.js'
import ExcelJS from 'exceljs'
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
  return res.json() as { token: string }
}

function multipartCsv(filename: string, csv: string): { payload: string; headers: Record<string, string> } {
  const boundary = '----VitestImportBoundary'
  const payload =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
    `Content-Type: text/csv\r\n\r\n` +
    `${csv}\r\n` +
    `--${boundary}--\r\n`
  return {
    payload,
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  }
}

async function buildCustomerXlsxBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  const sheet = wb.addWorksheet('Customers')
  sheet.addRow(['Customer Name', 'Telephone', 'Customer Code'])
  sheet.addRow([`Import Test ${Date.now()}`, '96171112233', ''])
  const buf = await wb.xlsx.writeBuffer()
  return Buffer.from(buf)
}

describe('Phase I import unit helpers', () => {
  it('parses CSV with headers', () => {
    const sheet = parseCsvBuffer(Buffer.from('Name,Phone\nAli,96170000001\n'))
    expect(sheet.headers).toEqual(['Name', 'Phone'])
    expect(sheet.rows).toHaveLength(1)
  })

  it('rejects ambiguous slash dates', () => {
    const r = parseDateValue('03/04/2024')
    expect(r.ok).toBe(false)
    expect(r.ambiguous).toBe(true)
  })

  it('parses Excel serial dates', () => {
    const r = parseDateValue('45323')
    expect(r.ok).toBe(true)
  })

  it('parses money without parseFloat corruption', () => {
    expect(parseMoneyValue('1,250.50')?.toFixed(2)).toBe('1250.50')
    expect(parseMoneyValue('$1,250')?.toFixed(2)).toBe('1250.00')
  })

  it('validates currency codes', () => {
    expect(parseCurrencyCode('USD')).toBe('USD')
    expect(parseCurrencyCode('TRY')).toBe('TRY')
    expect(parseCurrencyCode('EUR')).toBeNull()
  })

  it('customer opening balance debit orientation', () => {
    const o = customerOpeningBalanceEntry('CUSTOMER', '500', 'USD')
    expect(o.debit).toBe('500.00')
    expect(o.credit).toBe('0.00')
  })

  it('merchant opening balance credit orientation', () => {
    const o = customerOpeningBalanceEntry('MERCHANT', '500', 'USD')
    expect(o.credit).toBe('500.00')
  })

  it('sha256 is stable', () => {
    const h = sha256File(Buffer.from('test'))
    expect(h).toHaveLength(64)
  })

  it('parseSequenceSuffix for C- codes', () => {
    expect(parseSequenceSuffix('C-042', 'C-')).toBe(42)
  })
})

describe.skipIf(!runIntegration)('Phase I import API (PostgreSQL)', () => {
  let app: FastifyInstance
  let ownerToken: string
  let driverToken: string

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
    ownerToken = (await login(app, 'owner@dev.shiperp.local')).token
    driverToken = (await login(app, 'driver@dev.shiperp.local')).token
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('forbids DRIVER from import upload', async () => {
    const { payload, headers } = multipartCsv('x.csv', 'Name,Phone\nA,96170000002\n')
    const res = await app.inject({
      method: 'POST',
      url: '/api/imports/upload?entityType=CUSTOMERS',
      headers: { ...headers, authorization: `Bearer ${driverToken}` },
      payload,
    })
    expect(res.statusCode).toBe(403)
  })

  it('preview validate does not insert customers', async () => {
    const before = await prisma.customer.count()
    const unique = `ImportRow ${Date.now()}`
    const { payload, headers } = multipartCsv(
      'customers.csv',
      `Customer Name,Telephone\n${unique},96173334455\n`,
    )
    const up = await app.inject({
      method: 'POST',
      url: '/api/imports/upload?entityType=CUSTOMERS',
      headers: { ...headers, authorization: `Bearer ${ownerToken}` },
      payload,
    })
    expect(up.statusCode).toBe(201)
    const job = up.json() as { id: string }
    const val = await app.inject({
      method: 'POST',
      url: `/api/imports/${job.id}/validate`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {},
    })
    expect(val.statusCode).toBe(200)
    const after = await prisma.customer.count()
    expect(after).toBe(before)
    const body = val.json() as { status: string; commitToken: string }
    expect(body.status).toBe('PREVIEW_READY')
    expect(body.commitToken).toBeTruthy()
  })

  it('commit creates customer and is idempotent on retry', async () => {
    const unique = `Committed ${Date.now()}`
    const phone = `9617${String(Date.now()).slice(-7)}`
    const { payload, headers } = multipartCsv(
      'commit.csv',
      `Customer Name,Telephone\n${unique},${phone}\n`,
    )
    const up = await app.inject({
      method: 'POST',
      url: '/api/imports/upload?entityType=CUSTOMERS',
      headers: { ...headers, authorization: `Bearer ${ownerToken}` },
      payload,
    })
    const jobId = (up.json() as { id: string }).id
    const val = await app.inject({
      method: 'POST',
      url: `/api/imports/${jobId}/validate`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {},
    })
    const { commitToken } = val.json() as { commitToken: string }
    const commit = await app.inject({
      method: 'POST',
      url: `/api/imports/${jobId}/commit`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { commitToken, skipPossibleDuplicates: true },
    })
    expect(commit.statusCode).toBe(200)
    const found = await prisma.customer.findFirst({ where: { name: unique } })
    expect(found).toBeTruthy()

    const retry = await app.inject({
      method: 'POST',
      url: `/api/imports/${jobId}/commit`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { commitToken, skipPossibleDuplicates: true },
    })
    expect(retry.statusCode).toBe(400)
  })

  it('blocks duplicate file hash without allowDuplicateFile', async () => {
    const csv = `Customer Name,Telephone\nDupTest ${Date.now()},96178889900\n`
    const { payload, headers } = multipartCsv('dup.csv', csv)
    const first = await app.inject({
      method: 'POST',
      url: '/api/imports/upload?entityType=CUSTOMERS',
      headers: { ...headers, authorization: `Bearer ${ownerToken}` },
      payload,
    })
    expect(first.statusCode).toBe(201)
    const second = await app.inject({
      method: 'POST',
      url: '/api/imports/upload?entityType=CUSTOMERS',
      headers: { ...headers, authorization: `Bearer ${ownerToken}` },
      payload,
    })
    expect(second.statusCode).toBe(409)
  })

  it('parses xlsx upload', async () => {
    const buffer = await buildCustomerXlsxBuffer()
    const boundary = '----XlsxBoundary'
    const prefix = Buffer.from(
      `--${boundary}\r\n` +
        'Content-Disposition: form-data; name="file"; filename="customers.xlsx"\r\n' +
        'Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n',
    )
    const suffix = Buffer.from(`\r\n--${boundary}--\r\n`)
    const payload = Buffer.concat([prefix, buffer, suffix])
    const res = await app.inject({
      method: 'POST',
      url: '/api/imports/upload?entityType=CUSTOMERS',
      headers: {
        authorization: `Bearer ${ownerToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload,
    })
    expect(res.statusCode).toBe(201)
  })

  it('reconciles number sequence upward', async () => {
    await prisma.$transaction(async (tx) => {
      const v = await bumpSequenceIfHigher(tx, 'customer', ['C-999'])
      expect(v).toBeGreaterThanOrEqual(999)
    })
  })

  it('exports validation issues', async () => {
    const { payload, headers } = multipartCsv(
      `bad-${Date.now()}.csv`,
      `Customer Name,Telephone\nBadRow ${Date.now()},96170000000\n`,
    )
    const up = await app.inject({
      method: 'POST',
      url: '/api/imports/upload?entityType=CUSTOMERS',
      headers: { ...headers, authorization: `Bearer ${ownerToken}` },
      payload,
    })
    const jobId = (up.json() as { id: string }).id
    await app.inject({
      method: 'POST',
      url: `/api/imports/${jobId}/validate`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {},
    })
    const issues = await app.inject({
      method: 'GET',
      url: `/api/imports/${jobId}/issues?format=csv`,
      headers: { authorization: `Bearer ${ownerToken}` },
    })
    expect(issues.statusCode).toBe(200)
    expect(issues.headers['content-type']).toContain('text/csv')
  })
})
