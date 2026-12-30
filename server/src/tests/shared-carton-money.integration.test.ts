/**
 * Acceptance audit D3/D6/D9 (owner decision, 25 Nov 2026): goods money of a shared (multi-customer) carton is charged
 * per customer, and the invoice, the order money, partial payments and reversals all follow that split.
 * Expected values are written by hand in this file, not read back from the application. Isolated test database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `SHR-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(!runIntegration)('Shared carton money (isolated database)', () => {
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
  /** Net balance (debit − credit) of a customer straight from the ledger table. */
  const balance = async (customerId: string) => {
    const rows = await prisma.ledgerEntry.findMany({ where: { account: { customerId } } })
    return rows.reduce((t, e) => t + Number(e.debit) - Number(e.credit), 0).toFixed(2)
  }
  const entriesOn = (receivingId: string, customerId: string, type: 'GOODS_CHARGE' | 'COMMISSION') =>
    prisma.ledgerEntry.findMany({ where: { referenceType: 'RECEIVING', referenceId: receivingId, type, account: { customerId }, reversalId: null } })

  let usd = ''; let goodsType = ''; let cashbox = ''; let turkeyBox = ''; let merchant = ''
  let A = ''; let B = ''; let C = ''; let order = ''; let mo = ''
  const std = '1' // the standard commission in the test database

  beforeAll(async () => {
    app = await buildApp()
    for (const role of ['owner', 'turkey', 'lebanon', 'finance', 'admin']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (JSON.parse(res.body) as { token: string }).token
    }
    usd = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
    goodsType = (await prisma.goodsType.findFirstOrThrow({ where: { active: true } })).id
    turkeyBox = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currency: { code: 'USD' }, label: { contains: 'Turkey', mode: 'insensitive' } }, orderBy: { createdAt: 'asc' } })).id
    cashbox = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd, label: { contains: 'Lebanon', mode: 'insensitive' } }, orderBy: { createdAt: 'asc' } })).id
    // Make sure the cashbox can pay the merchant in the partial-payment case.
    await ok('admin', 'POST', '/cash/movements', { kind: 'COMPANY_INJECTION', accountId: turkeyBox, amount: '500.00', reason: 'Shared carton test float', clientMutationId: uid('float') })
    expect((await ok('turkey', 'GET', '/goods-commission')).percent).toBe(Number(std))
    merchant = (await prisma.merchant.create({ data: { code: uid('M').slice(-20), name: uid('merchant') } })).id
    A = (await ok('turkey', 'POST', '/customers', { name: uid('A'), phone: '+96170200001', seaShippingRatePerKg: '5.00' })).id
    B = (await ok('turkey', 'POST', '/customers', { name: uid('B'), phone: '+96170200002', seaShippingRatePerKg: '4.00' })).id
    C = (await ok('turkey', 'POST', '/customers', { name: uid('C'), phone: '+96170200003', seaShippingRatePerKg: '6.00' })).id
    order = (await ok('turkey', 'POST', '/customer-orders', { customerId: A, description: 'shared carton', goodsCurrencyId: usd })).id
    mo = (await ok('turkey', 'POST', '/customer-orders/merchant-orders', { customerOrderId: order, merchantId: merchant, goodsCurrencyId: usd })).id
  }, 120_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  const ln = (customerId: string, value: string, weightKg: string) => ({ customerId, goodsTypeId: goodsType, pieces: 1, weightKg, goodsInvoiceValue: value, goodsCurrencyId: usd })
  const carton = (lines: ReturnType<typeof ln>[], header = '0') => ({
    customerId: lines[0].customerId, merchantId: merchant, goodsTypeId: goodsType, description: 'shared carton', parcels: 1, pieces: lines.length,
    weightKg: String(lines.reduce((t, l) => t + Number(l.weightKg), 0)),
    goodsInvoiceValue: header, goodsCurrencyId: usd, lines, clientMutationId: uid('rcv'),
  })

  let r1 = ''
  it('D9: the screen-shaped request (carton total "0") is saved; the carton value is the sum of its lines', async () => {
    const r = await ok('turkey', 'POST', '/receivings', { ...carton([ln(A, '300.00', '12'), ln(B, '50.00', '3')]), merchantOrderId: mo })
    r1 = r.id
    expect(Number((await prisma.receiving.findUniqueOrThrow({ where: { id: r1 } })).goodsInvoiceValue)).toBe(350)
    const wrong = await call('turkey', 'POST', '/receivings', carton([ln(A, '10.00', '1'), ln(B, '5.00', '1')], '20.00'))
    expect(wrong.code).toBe('GOODS_VALUE_MISMATCH')
    const same = await call('turkey', 'POST', '/receivings', carton([ln(A, '10.00', '1'), ln(B, '5.00', '1')], '15.00'))
    expect(same.status).toBe(200)
  }, 60_000)

  it('D3: company funding charges each customer only for their own goods and commission; totals reconcile', async () => {
    const beforeA = await balance(A); const beforeB = await balance(B)
    await ok('turkey', 'POST', '/receivings/bulk/confirm-goods', { ids: [r1], responsibility: 'COMPANY_ADVANCES', commissionPercent: std })
    // By hand: A 300.00 + 1% = 3.00; B 50.00 + 1% = 0.50; merchant is owed 350.00.
    expect(((Number(await balance(A)) - Number(beforeA))).toFixed(2)).toBe('303.00')
    expect(((Number(await balance(B)) - Number(beforeB))).toFixed(2)).toBe('50.50')
    expect((await entriesOn(r1, A, 'GOODS_CHARGE')).map((e) => e.debit.toFixed(2))).toEqual(['300.00'])
    expect((await entriesOn(r1, B, 'COMMISSION')).map((e) => e.debit.toFixed(2))).toEqual(['0.50'])
    const merchantRows = await prisma.ledgerEntry.findMany({ where: { referenceId: r1, account: { merchantId: merchant } } })
    expect(merchantRows.map((e) => e.debit.toFixed(2))).toEqual(['350.00'])
    const customerGoods = await prisma.ledgerEntry.findMany({ where: { referenceId: r1, type: 'GOODS_CHARGE', account: { type: 'CUSTOMER' } } })
    expect(customerGoods.reduce((t, e) => t + Number(e.debit), 0).toFixed(2)).toBe('350.00') // no duplicate, no missing
    const detail = await ok('turkey', 'GET', `/receivings/${r1}`)
    expect(detail.goodsSplit.map((x: { funded: string; commission: string }) => `${x.funded}+${x.commission}`)).toEqual(['300.00+3.00', '50.00+0.50'])
  }, 60_000)

  let sA = ''; let sB = ''
  it('D6: each customer’s invoice shows only their own goods; shipping and goods add up', async () => {
    const lines = await prisma.receivingLine.findMany({ where: { receivingId: r1 }, orderBy: { sortOrder: 'asc' } })
    sA = (await ok('turkey', 'POST', `/receivings/${r1}/create-shipment`, { method: 'SEA', shippingCurrencyId: usd, lineId: lines[0].id, clientMutationId: uid('s') })).id
    sB = (await ok('turkey', 'POST', `/receivings/${r1}/create-shipment`, { method: 'SEA', shippingCurrencyId: usd, lineId: lines[1].id, clientMutationId: uid('s') })).id
    const load = (await ok('turkey', 'POST', '/loads', { method: 'SEA', origin: 'Mersin', destination: 'Beirut', clientMutationId: uid('l') })).id
    await ok('turkey', 'POST', '/shipments/assign-load', { shipmentIds: [sA, sB], loadId: load })
    await ok('turkey', 'PATCH', `/loads/${load}/status`, { status: 'ON_THE_WAY' })
    await ok('lebanon', 'POST', `/loads/${load}/process-arrival`, { clientMutationId: uid('arr') })
    // By hand: A ships 12 kg × 5.00 = 60.00; B ships 3 kg × 4.00 = 12.00.
    const invA = (await ok('owner', 'POST', '/invoices/preview', { customerId: A, shipmentIds: [sA] })).totals
    expect([invA.shippingTotal, invA.goodsFunded, invA.commission, invA.grandTotal]).toEqual(['60.00', '300.00', '3.00', '363.00'])
    const invB = (await ok('owner', 'POST', '/invoices/preview', { customerId: B, shipmentIds: [sB] })).totals
    expect([invB.shippingTotal, invB.goodsFunded, invB.commission, invB.grandTotal]).toEqual(['12.00', '50.00', '0.50', '62.50'])
    // A cannot invoice B's shipment.
    expect((await call('owner', 'POST', '/invoices/preview', { customerId: A, shipmentIds: [sB] })).status).toBe(422)
  }, 120_000)

  it('order money counts only the order customer’s part of a shared carton (goods and shipping)', async () => {
    const ws = await ok('owner', 'GET', `/customer-orders/${order}/workspace`)
    const money = JSON.stringify(ws)
    // The order belongs to A: goods 300.00 + commission 3.00 + shipping 60.00 = 363.00. B's 62.50 must not be in it.
    const row = (await import('../services/operations/orderPayment.js')).computeOrderPayments
    const pay = (await row(prisma, [order])).get(order)!.byCurrency[0]
    expect([pay.goods, pay.commission, pay.shipping, pay.charged]).toEqual(['300.00', '3.00', '60.00', '363.00'])
    expect(money.length).toBeGreaterThan(0)
  }, 60_000)

  it('a partial goods payment by B lowers only B’s invoice; B’s ledger balance agrees', async () => {
    const accB = await prisma.account.findFirstOrThrow({ where: { customerId: B } })
    await ok('finance', 'POST', '/payments', { accountId: accB.id, amount: '20.00', paymentMethod: 'Cash', cashboxAccountId: cashbox, appliesTo: 'GOODS', clientMutationId: uid('pB') })
    const invB = (await ok('owner', 'POST', '/invoices/preview', { customerId: B, shipmentIds: [sB] })).totals
    expect([invB.paidEstimatedGoods, invB.remaining]).toEqual(['20.00', '42.50'])
    expect(await balance(B)).toBe('42.50') // 50.00 + 0.50 + 12.00 − 20.00
    const invA = (await ok('owner', 'POST', '/invoices/preview', { customerId: A, shipmentIds: [sA] })).totals
    expect(invA.paidEstimatedGoods).toBe('0.00')
  }, 60_000)

  it('three customers, part funded, odd cents, part paid to the merchant: every cent accounted for', async () => {
    const r = (await ok('turkey', 'POST', '/receivings', carton([ln(A, '33.33', '1'), ln(B, '33.33', '1'), ln(C, '33.34', '1')]))).id
    const before = { A: await balance(A), B: await balance(B), C: await balance(C) }
    await ok('owner', 'POST', `/receivings/${r}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '50.01', commissionPercent: '7', companyPaidNow: '20.00', cashboxAccountId: turkeyBox })
    // By hand: 50.01 split 16.67 / 16.67 / 16.67; commission 7% of 50.01 = 3.5007 → 3.50, split 1.17 / 1.17 / 1.16.
    const delta = async (id: string, k: 'A' | 'B' | 'C') => (Number(await balance(id)) - Number(before[k])).toFixed(2)
    expect([await delta(A, 'A'), await delta(B, 'B'), await delta(C, 'C')]).toEqual(['17.84', '17.84', '17.83'])
    const all = await prisma.ledgerEntry.findMany({ where: { referenceId: r, account: { type: 'CUSTOMER' } } })
    expect(all.filter((e) => e.type === 'GOODS_CHARGE').reduce((t, e) => t + Number(e.debit), 0).toFixed(2)).toBe('50.01')
    expect(all.filter((e) => e.type === 'COMMISSION').reduce((t, e) => t + Number(e.debit), 0).toFixed(2)).toBe('3.50')
    const m = await prisma.ledgerEntry.findMany({ where: { referenceId: r, account: { merchantId: merchant } } })
    expect(m.reduce((t, e) => t + Number(e.debit) - Number(e.credit), 0).toFixed(2)).toBe('30.01') // owed 50.01, paid 20.00
    expect((await prisma.receiving.findUniqueOrThrow({ where: { id: r } })).goodsPaymentStatus).toBe('PARTIAL')
  }, 60_000)

  it('reversal returns every customer to their balance; re-funding splits again; adding a line after posting is refused', async () => {
    const before = { A: await balance(A), B: await balance(B) }
    const r = (await ok('turkey', 'POST', '/receivings', carton([ln(A, '40.00', '1'), ln(B, '60.00', '1')]))).id
    await ok('turkey', 'POST', `/receivings/${r}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: std })
    expect((Number(await balance(A)) - Number(before.A)).toFixed(2)).toBe('40.40')
    expect((Number(await balance(B)) - Number(before.B)).toFixed(2)).toBe('60.60')
    expect((await call('turkey', 'POST', `/receivings/${r}/lines`, { lines: [ln(C, '5.00', '1')] })).status).toBe(422)
    await ok('admin', 'POST', '/reversals', { kind: 'GOODS_FUNDING', id: r, reason: 'Entered on the wrong carton' })
    expect([await balance(A), await balance(B)]).toEqual([before.A, before.B])
    expect([409, 422]).toContain((await call('admin', 'POST', '/reversals', { kind: 'GOODS_FUNDING', id: r, reason: 'Entered on the wrong carton' })).status)
    // After the reversal a missing line can be added; the carton value follows; funding splits over three customers.
    await ok('turkey', 'POST', `/receivings/${r}/lines`, { lines: [ln(C, '20.00', '1')] })
    expect(Number((await prisma.receiving.findUniqueOrThrow({ where: { id: r } })).goodsInvoiceValue)).toBe(120)
    const beforeC = await balance(C)
    await ok('turkey', 'POST', `/receivings/${r}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: std })
    expect((Number(await balance(C)) - Number(beforeC)).toFixed(2)).toBe('20.20')
    expect((Number(await balance(A)) - Number(before.A)).toFixed(2)).toBe('40.40')
  }, 60_000)

  it('D10: a line from another merchant is stored, and each merchant is owed only its own lines', async () => {
    const m2 = (await prisma.merchant.create({ data: { code: uid('M2').slice(-20), name: uid('merchant-2') } })).id
    const body = carton([ln(A, '70.00', '2'), { ...ln(B, '30.00', '1'), merchantId: m2 } as ReturnType<typeof ln>])
    const r = (await ok('turkey', 'POST', '/receivings', body)).id
    const lines = await prisma.receivingLine.findMany({ where: { receivingId: r }, orderBy: { sortOrder: 'asc' } })
    expect(lines.map((l) => l.merchantId)).toEqual([null, m2])
    // Paying "now" names one merchant: refused when the carton has two.
    expect((await call('owner', 'POST', `/receivings/${r}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: std, companyPaidNow: '10.00', cashboxAccountId: turkeyBox })).code).toBe('MULTIPLE_MERCHANTS')
    await ok('turkey', 'POST', `/receivings/${r}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: std })
    const owed = async (merchantId: string) => (await prisma.ledgerEntry.findMany({ where: { referenceId: r, account: { merchantId } } })).reduce((t, e) => t + Number(e.debit) - Number(e.credit), 0).toFixed(2)
    expect([await owed(merchant), await owed(m2)]).toEqual(['70.00', '30.00'])
    const cust = await prisma.ledgerEntry.findMany({ where: { referenceId: r, account: { type: 'CUSTOMER' } } })
    expect(cust.reduce((t, e) => t + Number(e.debit), 0).toFixed(2)).toBe('101.00') // 70.00 + 0.70 + 30.00 + 0.30
  }, 60_000)

  it('a receiving of one customer is posted exactly as before (one goods entry, one commission entry)', async () => {
    const r = (await ok('turkey', 'POST', '/receivings', { customerId: C, merchantId: merchant, goodsTypeId: goodsType, parcels: 1, pieces: 1, weightKg: '1', goodsInvoiceValue: '99.99', goodsCurrencyId: usd, clientMutationId: uid('single') })).id
    await ok('turkey', 'POST', `/receivings/${r}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: std })
    const rows = await prisma.ledgerEntry.findMany({ where: { referenceId: r, account: { type: 'CUSTOMER' } }, orderBy: { entryNumber: 'asc' } })
    expect(rows.map((e) => `${e.type}:${e.debit.toFixed(2)}`)).toEqual(['GOODS_CHARGE:99.99', 'COMMISSION:1.00'])
  }, 60_000)
})
