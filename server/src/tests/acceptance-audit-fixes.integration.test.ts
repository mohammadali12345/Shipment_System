/**
 * Regression tests for the defects found by the acceptance audit (docs/acceptance-audit). Isolated test database only.
 *  D1 goods of one merchant cannot fill another merchant's order
 *  D2 a multi-customer receiving cannot drop the header customer silently
 *  D4 retrying a successful create-shipment returns the same shipment
 *  D5 retrying a successful payment returns the same payment (no 422, no second entry)
 *  D7 a shipment cannot be priced in a currency the customer cannot be charged in (it blocked the whole load check-in)
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `AUD-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(!runIntegration)('Acceptance audit fixes (isolated database)', () => {
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  const call = async (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) => {
    const res = await app.inject({ method, url: `/api${url}`, payload: payload as never, headers: { authorization: `Bearer ${tok[role]}` } })
    let body: Record<string, any> = {} // eslint-disable-line @typescript-eslint/no-explicit-any
    try { body = JSON.parse(res.body) } catch { /* not json */ }
    return { status: res.statusCode, body, code: body?.error?.code as string | undefined }
  }
  const ok = async (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) => {
    const r = await call(role, method, url, payload)
    if (r.status >= 300) throw new Error(`${role} ${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`)
    return r.body
  }

  let usd = ''; let lbp = ''; let goodsType = ''; let cashbox = ''
  let c1 = ''; let c2 = ''; let m1 = ''; let m2 = ''; let mo1 = ''

  beforeAll(async () => {
    app = await buildApp()
    for (const role of ['owner', 'turkey', 'finance']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (JSON.parse(res.body) as { token: string }).token
    }
    usd = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
    lbp = (await prisma.currency.findUniqueOrThrow({ where: { code: 'LBP' } })).id
    goodsType = (await prisma.goodsType.findFirstOrThrow({ where: { active: true } })).id
    cashbox = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd, label: { contains: 'Lebanon', mode: 'insensitive' } }, orderBy: { createdAt: 'asc' } })).id
    c1 = (await ok('turkey', 'POST', '/customers', { name: uid('c1'), phone: '+96170111222', seaShippingRatePerKg: '5.00' })).id
    c2 = (await ok('turkey', 'POST', '/customers', { name: uid('c2'), phone: '+96170111333', seaShippingRatePerKg: '5.00' })).id
    m1 = (await prisma.merchant.create({ data: { code: uid('M').slice(-20), name: uid('m1') } })).id
    m2 = (await prisma.merchant.create({ data: { code: uid('M').slice(-20), name: uid('m2') } })).id
    const order = (await ok('turkey', 'POST', '/customer-orders', { customerId: c1, description: 'audit', goodsCurrencyId: usd })).id
    mo1 = (await ok('turkey', 'POST', '/customer-orders/merchant-orders', { customerOrderId: order, merchantId: m1, goodsCurrencyId: usd })).id
  }, 120_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  const base = () => ({ goodsTypeId: goodsType, goodsCurrencyId: usd, parcels: 1, pieces: 1, weightKg: '2', goodsInvoiceValue: '10.00' })

  it('D1: goods from merchant m2 cannot be linked to a merchant order of m1', async () => {
    const r = await call('turkey', 'POST', '/receivings', { ...base(), customerId: c1, merchantId: m2, merchantOrderId: mo1 })
    expect(r.status).toBe(422)
    expect(r.code).toBe('MERCHANT_ORDER_MISMATCH')
    const good = await call('turkey', 'POST', '/receivings', { ...base(), customerId: c1, merchantId: m1, merchantOrderId: mo1 })
    expect(good.status).toBe(200)
  }, 60_000)

  it('D2: a multi-customer receiving must include a line for its header customer', async () => {
    const lines = [{ customerId: c2, goodsTypeId: goodsType, pieces: 1, weightKg: '1', goodsInvoiceValue: '5.00', goodsCurrencyId: usd }]
    const r = await call('turkey', 'POST', '/receivings', { ...base(), customerId: c1, merchantId: m1, lines })
    expect(r.status).toBe(422)
    expect(r.code).toBe('HEADER_CUSTOMER_NOT_IN_LINES')
    const both = await ok('turkey', 'POST', '/receivings', { ...base(), customerId: c1, merchantId: m1, lines: [{ ...lines[0], customerId: c1 }, lines[0]] })
    expect(new Set((await prisma.receivingLine.findMany({ where: { receivingId: both.id } })).map((l) => l.customerId))).toEqual(new Set([c1, c2]))
  }, 60_000)

  it('D4: retrying a successful create-shipment returns the same shipment', async () => {
    const r = (await ok('turkey', 'POST', '/receivings', { ...base(), customerId: c1, merchantId: m1 })).id
    const key = uid('ship')
    const first = await ok('turkey', 'POST', `/receivings/${r}/create-shipment`, { method: 'SEA', shippingCurrencyId: usd, clientMutationId: key })
    const again = await call('turkey', 'POST', `/receivings/${r}/create-shipment`, { method: 'SEA', shippingCurrencyId: usd, clientMutationId: key })
    expect(again.status).toBe(200)
    expect(again.body.id).toBe(first.id)
    // A different request for the same goods is still refused.
    expect((await call('turkey', 'POST', `/receivings/${r}/create-shipment`, { method: 'SEA', shippingCurrencyId: usd, clientMutationId: uid('ship') })).code).toBe('SHIPMENT_ALREADY_EXISTS')
  }, 60_000)

  it('D5: retrying a payment that settled the balance returns the same payment, recorded once', async () => {
    const account = await prisma.account.findFirstOrThrow({ where: { customerId: c2 } })
    await ok('finance', 'POST', '/charges', { accountId: account.id, amount: '20.00', type: 'ADDITIONAL_FEE', description: 'audit fee', clientMutationId: uid('chg') })
    const key = uid('pay')
    const body = { accountId: account.id, amount: '20.00', paymentMethod: 'Cash', cashboxAccountId: cashbox, appliesTo: 'SHIPPING', clientMutationId: key }
    const first = await ok('finance', 'POST', '/payments', body)
    const again = await call('finance', 'POST', '/payments', body)
    expect(again.status).toBe(200)
    expect(again.body.id).toBe(first.id)
    expect(await prisma.ledgerEntry.count({ where: { accountId: account.id, type: 'PAYMENT' } })).toBe(1)
    expect(await prisma.ledgerEntry.count({ where: { clientMutationId: `${key}-cashbox` } })).toBe(1)
    // The same id on another account is a conflict, not a silent success.
    const other = await prisma.account.findFirstOrThrow({ where: { customerId: c1 } })
    expect((await call('finance', 'POST', '/payments', { ...body, accountId: other.id })).code).toBe('DUPLICATE_REQUEST_ID')
  }, 60_000)

  it('D11: the customer statement closing balance is the balance after the newest entry', async () => {
    const { getCustomerStatementData } = await import('../services/export/exportService.js')
    const account = await prisma.account.findFirstOrThrow({ where: { customerId: c1 } })
    await ok('finance', 'POST', '/charges', { accountId: account.id, amount: '80.00', type: 'ADDITIONAL_FEE', description: 'statement test fee', clientMutationId: uid('st1') })
    await ok('finance', 'POST', '/payments', { accountId: account.id, amount: '30.00', paymentMethod: 'Cash', cashboxAccountId: cashbox, appliesTo: 'SHIPPING', clientMutationId: uid('st2') })
    const ledger = (await prisma.ledgerEntry.findMany({ where: { accountId: account.id } })).reduce((t, e) => t + Number(e.debit) - Number(e.credit), 0)
    const { sections } = await getCustomerStatementData(prisma, c1, {})
    expect(sections[0].closingBalance).toBe(ledger.toFixed(2))
    expect((sections[0].entries[0] as { runningBalance: string }).runningBalance).toBe(ledger.toFixed(2)) // newest first
  }, 60_000)

  it('D7: a shipment cannot be priced in a currency the customer account cannot hold', async () => {
    const r = (await ok('turkey', 'POST', '/receivings', { ...base(), customerId: c2, merchantId: m1 })).id
    const res = await call('turkey', 'POST', `/receivings/${r}/create-shipment`, { method: 'SEA', shippingCurrencyId: lbp })
    expect(res.status).toBe(422)
    expect(res.code).toBe('SHIPPING_CURRENCY_NOT_SUPPORTED')
    const direct = await call('turkey', 'POST', '/shipments', { customerId: c2, merchantId: m1, method: 'SEA', shippingCurrencyId: lbp, goodsCurrencyId: usd, goodsTypeId: goodsType, weightKg: '1', parcels: 1, pieces: 1, goodsValue: '5.00' })
    expect(direct.code).toBe('SHIPPING_CURRENCY_NOT_SUPPORTED')
    // The account currency is still accepted.
    expect((await call('turkey', 'POST', '/shipments', { customerId: c2, merchantId: m1, method: 'SEA', shippingCurrencyId: usd, goodsCurrencyId: usd, goodsTypeId: goodsType, weightKg: '1', parcels: 1, pieces: 1, goodsValue: '5.00' })).status).toBe(200)
  }, 60_000)
})
