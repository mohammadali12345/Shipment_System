/**
 * Owner decisions of 30 Dec 2026: goods start with a customer order; the customer pays a money-transfer fee (percent set
 * by the Admin); customers always pay into the Lebanon cashbox, merchants are always paid from the Turkey cashbox.
 * Expected values are written by hand. Isolated test database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'

const prisma = new PrismaClient()
const TAG = `TFC-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Order-first goods, transfer fee, fixed cashboxes (isolated database)', () => {
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  const raw = (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) =>
    app.inject({ method, url: `/api${url}`, payload: payload as never, headers: { authorization: `Bearer ${tok[role]}` } })
  const call = async (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) => {
    const res = await raw(role, method, url, payload)
    const body = JSON.parse(res.body) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    return { status: res.statusCode, body, code: body?.error?.code as string | undefined }
  }
  const ok = async (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) => {
    const r = await call(role, method, url, payload)
    if (r.status >= 300) throw new Error(`${role} ${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`)
    return r.body
  }
  const sum = async (where: object) => (await prisma.ledgerEntry.findMany({ where })).reduce((t, e) => t + Number(e.debit) - Number(e.credit), 0)
  const owes = async (customerId: string) => (await sum({ account: { customerId } })).toFixed(2)
  const boxChange = async (id: string, work: () => Promise<unknown>) => { const b = await sum({ accountId: id }); await work(); return ((await sum({ accountId: id })) - b).toFixed(2) }

  let usd = ''; let goodsType = ''; let turkeyBox = ''; let lebanonBox = ''; let merchant = ''
  const customer = async () => (await ok('turkey', 'POST', '/customers', { name: uid('c'), phone: '+96170200001', seaShippingRatePerKg: '5.00' })).id as string
  const accountOf = async (customerId: string) => (await prisma.account.findFirstOrThrow({ where: { customerId, currencyId: usd } })).id
  const goods = (customerId: string, value: string, over: object = {}) => ({
    customerId, merchantId: merchant, goodsTypeId: goodsType, description: '10 Jackets, 5 Trousers', parcels: 1, pieces: 15, weightKg: '8.000',
    goodsInvoiceValue: value, goodsCurrencyId: usd, clientMutationId: uid('r'), ...over,
  })
  const setFee = (value: unknown, role = 'admin') => call(role, 'PATCH', '/settings/general/transferFeePercent', { value })

  beforeAll(async () => {
    app = await buildApp()
    for (const role of ['owner', 'turkey', 'lebanon', 'finance', 'admin']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (JSON.parse(res.body) as { token: string }).token
    }
    usd = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
    goodsType = (await prisma.goodsType.findFirstOrThrow({ where: { active: true } })).id
    const box = async (office: string) => (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd, label: { contains: office } }, orderBy: { createdAt: 'asc' } })).id
    turkeyBox = await box('Turkey'); lebanonBox = await box('Lebanon')
    await ok('admin', 'POST', '/cash/movements', { kind: 'COMPANY_INJECTION', accountId: turkeyBox, amount: '500.00', reason: 'Transfer fee test float', clientMutationId: uid('float') })
    merchant = (await prisma.merchant.create({ data: { code: uid('M').slice(-20), name: uid('merchant') } })).id
  }, 120_000)
  afterAll(async () => { await prisma.appSetting.deleteMany({ where: { key: 'transferFeePercent' } }); await app?.close(); await prisma.$disconnect() })

  it('goods without an order get a new one, once, holding all the pieces under one weight', async () => {
    const A = await customer()
    const body = goods(A, '100.00')
    const first = await ok('turkey', 'POST', '/receivings', body)
    expect(first.orders).toHaveLength(1)
    expect(first.orders[0]).toMatchObject({ customerId: A, description: '10 Jackets, 5 Trousers' })
    const again = await ok('turkey', 'POST', '/receivings', body)
    expect(again.id).toBe(first.id)
    expect(await prisma.customerOrder.count({ where: { customerId: A } })).toBe(1)
    const saved = await prisma.receiving.findUniqueOrThrow({ where: { id: first.id } })
    expect([saved.customerOrderId, saved.pieces, saved.weightKg?.toString()]).toEqual([first.orders[0].id, 15, '8'])
    // The next carton can go into the same order; nothing new is made.
    const next = await ok('turkey', 'POST', '/receivings', goods(A, '20.00', { customerOrderId: first.orders[0].id }))
    expect(next.orders.map((o: { id: string }) => o.id)).toEqual([first.orders[0].id])
    expect(await prisma.customerOrder.count({ where: { customerId: A } })).toBe(1)
  }, 60_000)

  it('a shared carton gives each customer their own new order', async () => {
    const [A, B] = [await customer(), await customer()]
    const ln = (customerId: string, v: string) => ({ customerId, goodsTypeId: goodsType, description: 'shirts', pieces: 1, weightKg: '1', goodsInvoiceValue: v, goodsCurrencyId: usd })
    const r = await ok('turkey', 'POST', '/receivings', goods(A, '0', { lines: [ln(A, '10.00'), ln(B, '20.00')], pieces: 2, weightKg: '2' }))
    expect(r.orders.map((o: { customerId: string }) => o.customerId).sort()).toEqual([A, B].sort())
  }, 60_000)

  it('the Admin sets the standard fee; others can use it but not change it', async () => {
    expect((await setFee(2, 'finance')).status).toBe(403)
    expect((await setFee(101)).status).toBeGreaterThanOrEqual(400)
    expect((await setFee(2)).status).toBe(200)
    expect(await ok('turkey', 'GET', '/transfer-fee')).toEqual({ percent: 2 })
    const A = await customer()
    const r = (await ok('turkey', 'POST', '/receivings', goods(A, '100.00'))).id
    const refused = await call('turkey', 'POST', `/receivings/${r}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: '1', transferFeePercent: 5 })
    expect(refused.status).toBe(403)
    expect(await owes(A)).toBe('0.00')
  }, 60_000)

  it('goods we fund: the fee is charged once, shown on its own, and goes away with the reversal', async () => {
    const A = await customer()
    const r = await ok('turkey', 'POST', '/receivings', goods(A, '100.00'))
    await ok('turkey', 'POST', `/receivings/${r.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: '1', transferFeePercent: 2 })
    expect(await owes(A)).toBe('103.00') // 100 + 1% commission + 2% fee
    expect((await sum({ referenceId: r.id, account: { merchantId: merchant } })).toFixed(2)).toBe('100.00') // the merchant gets no part of the fee
    const order = await ok('owner', 'GET', `/customer-orders/${r.orders[0].id}`)
    expect(JSON.stringify(order)).toContain('"transferFee":"2.00"')
    expect((await call('turkey', 'POST', `/receivings/${r.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: '1', transferFeePercent: 2 })).status).toBeGreaterThanOrEqual(400)
    expect(await owes(A)).toBe('103.00')
    // Paying all of it into Lebanon settles everything, fee included.
    await ok('finance', 'POST', '/payments', { accountId: await accountOf(A), amount: '103.00', paymentMethod: 'Cash', cashboxAccountId: lebanonBox, appliesTo: 'GOODS', clientMutationId: uid('p') })
    expect(await owes(A)).toBe('0.00')

    const B = await customer()
    const r2 = await ok('turkey', 'POST', '/receivings', goods(B, '50.00'))
    await ok('turkey', 'POST', `/receivings/${r2.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: '1', transferFeePercent: 2 })
    expect(await owes(B)).toBe('51.50')
    await ok('admin', 'POST', '/reversals', { kind: 'GOODS_FUNDING', id: r2.id, reason: 'Wrong goods entered' })
    expect(await owes(B)).toBe('0.00')
  }, 60_000)

  it('a shared carton splits the fee to the cent', async () => {
    const [A, B] = [await customer(), await customer()]
    const ln = (customerId: string, v: string) => ({ customerId, goodsTypeId: goodsType, pieces: 1, weightKg: '1', goodsInvoiceValue: v, goodsCurrencyId: usd })
    const r = await ok('turkey', 'POST', '/receivings', goods(A, '0', { lines: [ln(A, '300.00'), ln(B, '50.00')], pieces: 2, weightKg: '2' }))
    await ok('turkey', 'POST', '/receivings/bulk/confirm-goods', { ids: [r.id], responsibility: 'COMPANY_ADVANCES', commissionPercent: 1, transferFeePercent: 2 })
    expect([await owes(A), await owes(B)]).toEqual(['309.00', '51.50'])
    const detail = await ok('turkey', 'GET', `/receivings/${r.id}`)
    expect(detail.goodsSplit.map((x: { transferFee: string }) => x.transferFee)).toEqual(['6.00', '1.00'])
  }, 60_000)

  it('a fee added while paying: the customer hands over amount + fee, the debt falls by the amount only', async () => {
    const A = await customer()
    const r = await ok('turkey', 'POST', '/receivings', goods(A, '200.00'))
    await ok('turkey', 'POST', `/receivings/${r.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES' })
    expect(await owes(A)).toBe('200.00')
    const account = await accountOf(A)
    const body = { accountId: account, amount: '150.00', paymentMethod: 'Cash', cashboxAccountId: lebanonBox, appliesTo: 'GOODS', addFeePercent: 3, clientMutationId: uid('p') }
    let id = ''
    expect(await boxChange(lebanonBox, async () => { id = (await ok('admin', 'POST', '/payments', body)).id })).toBe('154.50')
    expect(await owes(A)).toBe('50.00')
    expect(await boxChange(lebanonBox, () => ok('admin', 'POST', '/payments', body))).toBe('0.00') // sent twice, saved once
    // The fee is never mixed with the goods money: the order was charged 200, paid 150, left 50.
    const order = await ok('owner', 'GET', `/customer-orders?customerId=${A}`)
    expect(JSON.stringify(order.data[0])).toMatch(/"remaining":"50.00"/)
    const strip = JSON.stringify(await ok('owner', 'GET', `/customer-money/${A}`))
    expect(strip).toContain('"goodsPaid":"150.00"')
    const pdf = await raw('finance', 'GET', `/documents/payments/${id}/receipt`)
    expect(pdf.statusCode).toBe(200)
    expect(pdf.headers['content-type']).toContain('pdf')
    expect((await call('finance', 'POST', '/payments', { ...body, addFeePercent: 9, clientMutationId: uid('p') })).status).toBe(403) // not the standard
    // Cancelling the payment takes the fee back too.
    expect(await boxChange(lebanonBox, () => ok('admin', 'POST', '/reversals', { kind: 'LEDGER_ENTRY', id, reason: 'Entered by mistake' }))).toBe('-154.50')
    expect(await owes(A)).toBe('200.00')
  }, 60_000)

  it('the wrong office is refused both ways and nothing moves; the list offers only the right cashbox', async () => {
    const A = await customer()
    const r = await ok('turkey', 'POST', '/receivings', goods(A, '100.00'))
    const pay = (accountId: string, cashboxAccountId: string) => call('finance', 'POST', '/payments', { accountId, amount: '10.00', paymentMethod: 'Bank Transfer', cashboxAccountId, appliesTo: 'GOODS', clientMutationId: uid('p') })
    expect((await call('owner', 'POST', `/receivings/${r.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', companyPaidNow: '40.00', cashboxAccountId: lebanonBox })).code).toBe('TURKEY_CASHBOX_ONLY')
    expect(await owes(A)).toBe('0.00')
    expect(await boxChange(turkeyBox, () => ok('owner', 'POST', `/receivings/${r.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', companyPaidNow: '40.00', cashboxAccountId: turkeyBox }))).toBe('-40.00')
    const merchantAccount = (await prisma.account.findFirstOrThrow({ where: { merchantId: merchant, currencyId: usd } })).id
    expect((await pay(await accountOf(A), turkeyBox)).code).toBe('LEBANON_CASHBOX_ONLY')
    expect((await pay(merchantAccount, lebanonBox)).code).toBe('TURKEY_CASHBOX_ONLY')
    expect(await owes(A)).toBe('100.00')
    const names = async (role: string, purpose: string) => (await ok(role, 'GET', `/cashboxes?for=${purpose}`)).data.map((b: { name: string }) => b.name).join('|') as string
    for (const role of ['turkey', 'finance']) {
      expect(await names(role, 'CUSTOMER_PAYS')).toMatch(/lebanon/i)
      expect(await names(role, 'CUSTOMER_PAYS')).not.toMatch(/turkey/i)
      expect(await names(role, 'MERCHANT_PAID')).not.toMatch(/lebanon/i)
    }
    // Turkey staff can choose the Lebanon cashbox for a deposit but do not see how much is in it.
    const boxes = (await ok('turkey', 'GET', '/cashboxes?for=CUSTOMER_PAYS')).data as Array<{ balance: string | null }>
    expect(boxes.every((b) => b.balance === null)).toBe(true)
  }, 60_000)
})
