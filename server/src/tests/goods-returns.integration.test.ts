/**
 * Merchant goods returns and refunds (owner decisions 26 Nov 2026 — docs/acceptance-audit/GOODS_RETURN_DECISIONS.md).
 * Every expected figure is worked out by hand in the comments. After every step the customer invariants are checked
 * against the ledger table: (1) credit in force = credit applied + unused, (2) the customer's ledger balance = what is
 * still open on their goods − unused credit (no deliveries are charged in this file). Isolated test database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'
import { allocateCustomerCredit } from '../services/customer/customerCredit.js'
import { getCustomerStatementData } from '../services/export/exportService.js'
import { computeOrderPayments } from '../services/operations/orderPayment.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `GR-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`
const f2 = (n: number) => n.toFixed(2)

describe.skipIf(!runIntegration)('Merchant goods returns and refunds (isolated database)', () => {
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  const call = async (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) => {
    const res = await app.inject({ method, url: `/api${url}`, payload: payload as never, headers: { authorization: `Bearer ${tok[role]}` } })
    let body: Record<string, any> = {} // eslint-disable-line @typescript-eslint/no-explicit-any
    try { body = JSON.parse(res.body) } catch { /* empty */ }
    return { status: res.statusCode, body, code: body?.error?.code as string | undefined }
  }
  const ok = async (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) => {
    const r = await call(role, method, url, payload)
    if (r.status >= 300) throw new Error(`${role} ${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`)
    return r.body
  }

  let usd = ''; let goodsType = ''; let cashbox = ''; let turkeyBox = ''
  let M1 = ''; let M2 = ''; let M3 = ''; let A = ''; let B = ''; let order = ''; let mo = ''
  const bal = async (where: { customerId?: string; merchantId?: string; id?: string }) =>
    f2((await prisma.ledgerEntry.findMany({ where: { account: where } })).reduce((t, e) => t + Number(e.debit) - Number(e.credit), 0))
  const cash = () => bal({ id: cashbox })

  /** Both invariants for one customer; returns the ledger balance and unused credit. */
  const check = async (customerId: string) => {
    const credit = await allocateCustomerCredit(prisma, [customerId])
    let open = 0
    for (const g of credit.byGoods.values()) {
      if (g.customerId !== customerId) continue
      expect(Number(g.refunded) + Number(g.office) + Number(g.deposit)).toBeLessThanOrEqual(Number(g.funded) + Number(g.commission) + 1e-9)
      open += Number(g.funded) + Number(g.commission) - Number(g.refunded) - Number(g.office) - Number(g.deposit)
    }
    const unused = Number(credit.unused.get(`${customerId}|${usd}`) ?? 0)
    const ledger = Number(await bal({ customerId }))
    expect(f2(ledger)).toBe(f2(open - unused))
    const account = await prisma.account.findFirstOrThrow({ where: { customerId } })
    const advances = (await prisma.ledgerEntry.findMany({ where: { accountId: account.id, type: 'ADVANCE', reversalId: null, reversesEntryId: null } })).reduce((t, e) => t + Number(e.credit), 0)
    const inForce = advances + Number(credit.officeLeftover.get(`${customerId}|${usd}`) ?? 0) + Number(credit.creditNoteExcess.get(`${customerId}|${usd}`) ?? 0)
    const applied = [...credit.byGoods.values()].filter((g) => g.customerId === customerId).reduce((t, g) => t + Number(g.deposit), 0)
    expect(f2(applied + unused)).toBe(f2(inForce))
    // The statement closes on the ledger balance.
    const { sections } = await getCustomerStatementData(prisma, customerId, {})
    expect(sections[0]?.closingBalance ?? '0.00').toBe(f2(ledger))
    return { ledger: f2(ledger), unused: f2(unused) }
  }
  const rcv = async (body: Record<string, unknown>) => (await ok('turkey', 'POST', '/receivings', { goodsTypeId: goodsType, parcels: 1, pieces: 1, weightKg: '5', goodsCurrencyId: usd, clientMutationId: uid('r'), ...body })).id as string
  const newReturn = (role: string, r: string, value: string, extra: Record<string, unknown> = {}) =>
    call(role, 'POST', `/receivings/${r}/goods-returns`, { returnedValue: value, reason: 'Wrong size, sent back', ...extra })
  const decide = (role: string, id: string, approvedValue?: string, approve = true) =>
    call(role, 'POST', `/receivings/goods-returns/${id}/decision`, { approve, approvedValue, note: 'Checked the returned goods' })
  const settle = (role: string, id: string, method: 'MERCHANT_DEDUCTION' | 'MERCHANT_CASH', amount: string, extra: Record<string, unknown> = {}) =>
    call(role, 'POST', `/receivings/goods-returns/${id}/settlements`, { method, amount, ...(method === 'MERCHANT_CASH' ? { cashboxAccountId: cashbox } : {}), ...extra })
  const physical = (id: string, status: string, note?: string) => call('turkey', 'POST', `/receivings/goods-returns/${id}/physical`, { status, note })
  const close = (role: string, id: string, decision: 'COMPANY_ABSORBS' | 'CUSTOMER_BEARS') =>
    call(role, 'POST', `/receivings/goods-returns/${id}/close`, { decision, reason: 'Merchant refuses to refund the rest' })
  const reverse = (role: string, settlementId: string) => call(role, 'POST', `/receivings/goods-returns/settlements/${settlementId}/reverse`, { reason: 'Recorded by mistake' })

  beforeAll(async () => {
    app = await buildApp()
    for (const role of ['owner', 'admin', 'turkey', 'lebanon', 'finance']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (JSON.parse(res.body) as { token: string }).token
    }
    usd = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
    goodsType = (await prisma.goodsType.findFirstOrThrow({ where: { active: true } })).id
    turkeyBox = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currency: { code: 'USD' }, label: { contains: 'Turkey', mode: 'insensitive' } }, orderBy: { createdAt: 'asc' } })).id
    cashbox = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd, label: { contains: 'Lebanon', mode: 'insensitive' } }, orderBy: { createdAt: 'asc' } })).id
    await ok('admin', 'POST', '/cash/movements', { kind: 'COMPANY_INJECTION', accountId: turkeyBox, amount: '1000.00', reason: 'Goods returns test float (Turkey)', clientMutationId: uid('floatT') })
    await ok('admin', 'POST', '/cash/movements', { kind: 'COMPANY_INJECTION', accountId: cashbox, amount: '1000.00', reason: 'Goods returns test float', clientMutationId: uid('float') })
    M1 = (await prisma.merchant.create({ data: { code: uid('M1').slice(-20), name: uid('m1') } })).id
    M2 = (await prisma.merchant.create({ data: { code: uid('M2').slice(-20), name: uid('m2') } })).id
    M3 = (await prisma.merchant.create({ data: { code: uid('M3').slice(-20), name: uid('m3') } })).id
    A = (await ok('turkey', 'POST', '/customers', { name: uid('A'), phone: '+96170500001', seaShippingRatePerKg: '5.00' })).id
    B = (await ok('turkey', 'POST', '/customers', { name: uid('B'), phone: '+96170500002', seaShippingRatePerKg: '5.00' })).id
    order = (await ok('turkey', 'POST', '/customer-orders', { customerId: A, description: 'returns', goodsCurrencyId: usd })).id
    mo = (await ok('turkey', 'POST', '/customer-orders/merchant-orders', { customerOrderId: order, merchantId: M1, goodsCurrencyId: usd })).id
  }, 120_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  let R1 = ''; let GR1 = ''; let cashSettlement1 = ''
  it('1. partial return on funded goods: nothing moves until Admin/Owner approves AND the merchant settles', async () => {
    // R1: A, 200.00 from M1 on A's order, funded fully, commission 10% → A owes 200 + 20 = 220; we owe M1 200.
    R1 = await rcv({ customerId: A, merchantId: M1, goodsInvoiceValue: '200.00', merchantOrderId: mo })
    await ok('owner', 'POST', `/receivings/${R1}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: '10' })
    expect([await bal({ customerId: A }), await bal({ merchantId: M1 })]).toEqual(['220.00', '200.00'])

    expect((await newReturn('turkey', R1, '50.00', { reason: 'no' })).code).toBe('REASON_REQUIRED')
    const created = await newReturn('turkey', R1, '50.00', { clientMutationId: uid('gr1') })
    expect(created.status).toBe(200)
    GR1 = created.body.id
    expect([created.body.returnNumber.startsWith('GR-'), created.body.refundStatus, created.body.physicalStatus]).toEqual([true, 'PENDING_APPROVAL', 'REQUESTED'])
    // Over-return: 200 − 50 = 150 left.
    expect((await newReturn('turkey', R1, '150.01')).code).toBe('RETURN_EXCEEDS_GOODS')
    // Rule 2: only Admin and Owner approve refunds.
    expect((await decide('finance', GR1, '50.00')).status).toBe(403)
    expect((await decide('turkey', GR1, '50.00')).status).toBe(403)
    const approved = await decide('owner', GR1, '50.00')
    expect(approved.status).toBe(200)
    // Refund = 50 × 200/200 = 50.00; commission 50 × 20/200 = 5.00.
    expect([approved.body.refundStatus, approved.body.refundGoods, approved.body.refundCommission, approved.body.outstandingGoods]).toEqual(['APPROVED', '50.00', '5.00', '50.00'])
    expect((await decide('admin', GR1, '50.00')).code).toBe('ALREADY_DECIDED')
    // Rule 6: approved and physically returned, but the merchant has not repaid → nothing is credited.
    expect((await physical(GR1, 'RECEIVED_BY_MERCHANT')).code).toBe('INVALID_STATUS_CHANGE')
    await ok('turkey', 'POST', `/receivings/goods-returns/${GR1}/physical`, { status: 'SENT_BACK' })
    await ok('turkey', 'POST', `/receivings/goods-returns/${GR1}/physical`, { status: 'RECEIVED_BY_MERCHANT' })
    expect([await bal({ customerId: A }), await bal({ merchantId: M1 })]).toEqual(['220.00', '200.00'])
    expect((await check(A)).ledger).toBe('220.00')
    // An approved refund cannot simply be cancelled away.
    expect((await physical(GR1, 'CANCELLED', 'Changed my mind')).code).toBe('REFUND_IN_PROGRESS')
  }, 60_000)

  it('2. merchant settles by deduction then cash; customer credited only that, with proportional commission', async () => {
    expect((await settle('turkey', GR1, 'MERCHANT_DEDUCTION', '30.00')).status).toBe(403)
    // Refinement 2: Finance records the settlement once Admin/Owner approved, fully audited.
    // Deduction 30 → M1 200 − 30 = 170; A credited 30 + 5 × 30/50 = 3.00 → 220 − 33 = 187.
    const s1 = await settle('finance', GR1, 'MERCHANT_DEDUCTION', '30.00')
    const settledAudit = await prisma.auditLog.findFirst({ where: { entityType: 'GoodsReturn', entityId: GR1, action: 'PAYMENT' } })
    expect((settledAudit?.afterJson as { actorRole: string }).actorRole).toBe('FINANCE')
    expect([s1.status, s1.body.refundStatus, s1.body.outstandingGoods]).toEqual([200, 'PARTLY_SETTLED', '20.00'])
    expect([await bal({ customerId: A }), await bal({ merchantId: M1 })]).toEqual(['187.00', '170.00'])
    expect((await settle('owner', GR1, 'MERCHANT_CASH', '20.01')).code).toBe('REFUND_EXCEEDS_CLAIM')
    // Cash 20 (idempotent) → cashbox +20; A credited 20 + the commission left 2.00 → 165. Merchant balance unchanged.
    const cashBefore = Number(await cash())
    const key = uid('cash1')
    const s2 = await settle('owner', GR1, 'MERCHANT_CASH', '20.00', { clientMutationId: key })
    const again = await settle('owner', GR1, 'MERCHANT_CASH', '20.00', { clientMutationId: key })
    expect([s2.body.refundStatus, again.status, again.body.settlements.length]).toEqual(['SETTLED', 200, 2])
    cashSettlement1 = s2.body.settlements.find((x: { method: string }) => x.method === 'MERCHANT_CASH').id
    expect([await cash(), await bal({ customerId: A }), await bal({ merchantId: M1 })]).toEqual([f2(cashBefore + 20), '165.00', '170.00'])
    expect((await settle('owner', GR1, 'MERCHANT_CASH', '0.01')).code).toBe('REFUND_NOT_OPEN')
    // Rule 7: the original charge and commission are untouched.
    const originals = await prisma.ledgerEntry.findMany({ where: { referenceType: 'RECEIVING', referenceId: R1, account: { customerId: A } } })
    expect(originals.map((e) => [e.type, f2(Number(e.debit)), e.reversalId]).sort()).toEqual([['COMMISSION', '20.00', null], ['GOODS_CHARGE', '200.00', null]])
    expect((await check(A)).ledger).toBe('165.00')
    // The order: charged 220, paid by refunds 55 → remaining 165.
    const pay = (await computeOrderPayments(prisma, [order])).get(order)!.byCurrency[0]
    expect([pay.charged, pay.paid, pay.remaining]).toEqual(['220.00', '55.00', '165.00'])
    // The goods funding cannot be reversed while returns exist.
    expect((await call('admin', 'POST', '/reversals', { kind: 'GOODS_FUNDING', id: R1, reason: 'Wrong receiving' })).code).toBe('GOODS_RETURNS_EXIST')
  }, 60_000)

  it('3. a settlement reversal (mistake) re-opens the claim; never twice; Admin/Owner only', async () => {
    expect((await reverse('finance', cashSettlement1)).status).toBe(403)
    const cashBefore = Number(await cash())
    expect((await reverse('admin', cashSettlement1)).status).toBe(200)
    expect([await cash(), await bal({ customerId: A })]).toEqual([f2(cashBefore - 20), '187.00'])
    expect((await reverse('admin', cashSettlement1)).status).toBe(409)
    const gr = (await ok('owner', 'GET', `/receivings/${R1}/goods-returns`)).data.find((x: { id: string }) => x.id === GR1)
    expect([gr.refundStatus, gr.outstandingGoods]).toEqual(['PARTLY_SETTLED', '20.00'])
    // Recorded again correctly.
    await ok('owner', 'POST', `/receivings/goods-returns/${GR1}/settlements`, { method: 'MERCHANT_CASH', amount: '20.00', cashboxAccountId: cashbox })
    expect((await check(A)).ledger).toBe('165.00')
  }, 60_000)

  it('4. merchant refuses: deduction limited to what we owe; Owner decides the customer bears it', async () => {
    // We pay M1 everything we owe (170) → nothing left to deduct from.
    const m1 = await prisma.account.findFirstOrThrow({ where: { merchantId: M1 } })
    await ok('finance', 'POST', '/payments', { accountId: m1.id, amount: '170.00', paymentMethod: 'Cash', cashboxAccountId: turkeyBox, clientMutationId: uid('mp') })
    expect(await bal({ merchantId: M1 })).toBe('0.00')
    // GR2: 150 returned (what is left), 100 approved → refund 100, commission 10.
    const gr2 = (await newReturn('turkey', R1, '150.00')).body.id
    const ap = await decide('admin', gr2, '100.00')
    expect([ap.body.refundGoods, ap.body.refundCommission]).toEqual(['100.00', '10.00'])
    expect((await decide('owner', gr2, '100.01')).code).toBe('ALREADY_DECIDED')
    // Refinement 4: the goods have not reached the merchant → no settlement, unless Admin/Owner records an exception.
    expect((await settle('finance', gr2, 'MERCHANT_DEDUCTION', '10.00')).code).toBe('GOODS_NOT_AT_MERCHANT')
    expect((await settle('finance', gr2, 'MERCHANT_DEDUCTION', '10.00', { physicalException: true, note: 'Merchant confirmed by phone' })).status).toBe(403)
    expect((await settle('owner', gr2, 'MERCHANT_DEDUCTION', '10.00', { physicalException: true })).code).toBe('REASON_REQUIRED')
    const ded = await settle('owner', gr2, 'MERCHANT_DEDUCTION', '10.00', { physicalException: true, note: 'Merchant confirmed by phone' })
    expect(ded.code).toBe('MERCHANT_BALANCE_TOO_LOW')
    // D1, case by case: the customer bears it. Nothing is posted.
    expect((await close('finance', gr2, 'CUSTOMER_BEARS')).status).toBe(403)
    const closed = await close('owner', gr2, 'CUSTOMER_BEARS')
    expect([closed.body.refundStatus, closed.body.outstandingGoods]).toEqual(['CLOSED_CUSTOMER_BEARS', '0.00'])
    expect((await check(A)).ledger).toBe('165.00')
    // Refinement 1: the commission (10% on R1) stays earned — no commission credit exists for this return.
    expect(await prisma.ledgerEntry.count({ where: { referenceType: 'GOODS_RETURN', account: { customerId: A }, description: { contains: 'Commission refund' }, referenceId: { in: (await prisma.goodsReturnSettlement.findMany({ where: { goodsReturnId: gr2 } })).map((x) => x.id) } } })).toBe(0)
    // Refinement 3: a wrong "customer bears it" is re-opened by Admin/Owner with a reason; the history stays.
    const reopen = (role: string, reason = 'Closed on the wrong return by mistake') => call(role, 'POST', `/receivings/goods-returns/${gr2}/reopen`, { reason })
    expect((await reopen('finance')).status).toBe(403)
    expect((await reopen('owner', 'no')).code).toBe('REASON_REQUIRED')
    const re = await reopen('admin')
    expect([re.body.refundStatus, re.body.outstandingGoods]).toEqual(['APPROVED', '100.00'])
    expect((await reopen('owner')).code).toBe('NOT_REOPENABLE')
    const trail = await prisma.auditLog.findFirst({ where: { entityType: 'GoodsReturn', entityId: gr2, action: 'REVERSAL' } })
    expect((trail?.beforeJson as { closeReason: string }).closeReason).toBe('Merchant refuses to refund the rest')
    expect(await bal({ customerId: A })).toBe('165.00') // re-opening posts nothing
    expect((await close('owner', gr2, 'CUSTOMER_BEARS')).body.refundStatus).toBe('CLOSED_CUSTOMER_BEARS')
    // Value cap: 50 + 100 approved = 150 of 200 → 50 left.
    expect((await newReturn('turkey', R1, '50.01')).code).toBe('RETURN_EXCEEDS_GOODS')
  }, 60_000)

  it('5. partly funded goods (D4) and the company write-off (D1)', async () => {
    // R2: A, value 100 from M2, company funded 60, commission 5% → 60 + 3.00 = 63 more on A → 228. We owe M2 60.
    const R2 = await rcv({ customerId: A, merchantId: M2, goodsInvoiceValue: '100.00' })
    await ok('owner', 'POST', `/receivings/${R2}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '60.00', commissionPercent: '5' })
    expect([await bal({ customerId: A }), await bal({ merchantId: M2 })]).toEqual(['228.00', '60.00'])
    // GR3 40 → refund 40 × 60/100 = 24.00, commission 40 × 3/100 = 1.20.
    const g3 = (await newReturn('turkey', R2, '40.00')).body.id
    const a3 = await decide('owner', g3)
    expect([a3.body.refundGoods, a3.body.refundCommission]).toEqual(['24.00', '1.20'])
    // GR4 60 (the rest) → the remainder exactly: 60 − 24 = 36.00, 3.00 − 1.20 = 1.80.
    const g4 = (await newReturn('turkey', R2, '60.00')).body.id
    const a4 = await decide('owner', g4)
    expect([a4.body.refundGoods, a4.body.refundCommission]).toEqual(['36.00', '1.80'])
    // GR3: M2 pays 24 by deduction → M2 60 − 24 = 36; A − 25.20 → 202.80.
    for (const st of ['SENT_BACK', 'RECEIVED_BY_MERCHANT']) await ok('turkey', 'POST', `/receivings/goods-returns/${g3}/physical`, { status: st })
    await ok('owner', 'POST', `/receivings/goods-returns/${g3}/settlements`, { method: 'MERCHANT_DEDUCTION', amount: '24.00' })
    // GR4: M2 pays 10 cash → A − (10 + 1.80 × 10/36 = 0.50) → 192.30; then refuses the rest; the company absorbs 26 + 1.30.
    const s4 = await settle('owner', g4, 'MERCHANT_CASH', '10.00', { physicalException: true, note: 'Merchant paid part before the goods arrived' })
    expect(s4.status).toBe(200)
    expect(s4.body.settlements[0].commission).toBe('0.50')
    const cashBefore = Number(await cash())
    const w = await close('admin', g4, 'COMPANY_ABSORBS')
    expect(w.body.refundStatus).toBe('CLOSED_COMPANY_ABSORBED')
    const writeOff = w.body.settlements.find((x: { method: string }) => x.method === 'COMPANY_WRITE_OFF')
    expect([writeOff.goods, writeOff.commission]).toEqual(['26.00', '1.30'])
    // 192.30 − 27.30 = 165.00: R2 is fully refunded (63.00) and no cash moved for the write-off.
    expect([await bal({ customerId: A }), await bal({ merchantId: M2 }), await cash()]).toEqual(['165.00', '36.00', f2(cashBefore)])
    // While closed by the write-off, the merchant cash cannot be reversed; the write-off itself can (re-opens the claim).
    expect((await reverse('admin', s4.body.settlements[0].id)).code).toBe('REFUND_CLOSED')
    expect((await reverse('owner', writeOff.id)).status).toBe(200)
    const reopened = (await ok('owner', 'GET', `/receivings/${R2}/goods-returns`)).data.find((x: { id: string }) => x.id === g4)
    expect([reopened.refundStatus, reopened.outstandingGoods]).toEqual(['PARTLY_SETTLED', '26.00'])
    expect(await bal({ customerId: A })).toBe('192.30')
    await ok('owner', 'POST', `/receivings/goods-returns/${g4}/close`, { decision: 'COMPANY_ABSORBS', reason: 'Merchant refuses to refund the rest' })
    expect((await check(A)).ledger).toBe('165.00')
    const audit = await prisma.auditLog.findMany({ where: { entityType: 'GoodsReturn', entityId: g4 } })
    expect(audit.length).toBeGreaterThanOrEqual(4) // created, approved, settled, closed (twice)
  }, 60_000)

  it('6. shared carton, two customers and two merchants: only that line, that customer and that merchant', async () => {
    // R3 lines: A 70 (merchant M3), B 30 (merchant M2); funded fully, 10% → A + 77, B + 33; M3 owed 70, M2 owed 36 + 30 = 66.
    const line = (customerId: string, value: string, merchantId?: string) => ({ customerId, goodsTypeId: goodsType, pieces: 1, weightKg: '2', goodsInvoiceValue: value, goodsCurrencyId: usd, ...(merchantId ? { merchantId } : {}) })
    const R3 = await rcv({ customerId: A, merchantId: M3, goodsInvoiceValue: '0', pieces: 2, weightKg: '4', lines: [line(A, '70.00'), line(B, '30.00', M2)] })
    await ok('owner', 'POST', `/receivings/${R3}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: '10' })
    expect([await bal({ customerId: A }), await bal({ customerId: B }), await bal({ merchantId: M3 }), await bal({ merchantId: M2 })]).toEqual(['242.00', '33.00', '70.00', '66.00'])
    expect((await newReturn('turkey', R3, '30.00')).code).toBe('LINE_REQUIRED')
    const lines = await prisma.receivingLine.findMany({ where: { receivingId: R3 }, orderBy: { sortOrder: 'asc' } })
    expect((await newReturn('turkey', R3, '30.01', { receivingLineId: lines[1].id })).code).toBe('RETURN_EXCEEDS_GOODS') // B's line is 30
    const g = (await newReturn('turkey', R3, '30.00', { receivingLineId: lines[1].id })).body
    expect([g.customer.id, g.merchant.id, g.fundedValue, g.commissionValue]).toEqual([B, M2, '30.00', '3.00'])
    await decide('owner', g.id)
    for (const st of ['SENT_BACK', 'RECEIVED_BY_MERCHANT']) await ok('turkey', 'POST', `/receivings/goods-returns/${g.id}/physical`, { status: st })
    // Two settlements at once for the whole claim: exactly one passes (row lock), never a double refund.
    const both = await Promise.all([settle('owner', g.id, 'MERCHANT_DEDUCTION', '30.00', { clientMutationId: uid('x') }), settle('owner', g.id, 'MERCHANT_DEDUCTION', '30.00', { clientMutationId: uid('y') })])
    expect(both.map((r) => r.status).sort()).toEqual([200, 422])
    // B 33 − 33 = 0; M2 66 − 30 = 36; A and M3 untouched.
    expect([await bal({ customerId: A }), await bal({ customerId: B }), await bal({ merchantId: M3 }), await bal({ merchantId: M2 })]).toEqual(['242.00', '0.00', '70.00', '36.00'])
    expect((await check(A)).ledger).toBe('242.00')
    expect((await check(B)).ledger).toBe('0.00')
  }, 60_000)

  it('7. goods the customer paid directly: physical tracking only, no company money (D3)', async () => {
    const R4 = await rcv({ customerId: B, merchantId: M1, goodsInvoiceValue: '40.00' })
    await ok('turkey', 'POST', `/receivings/${R4}/confirm-goods`, { responsibility: 'CUSTOMER_DIRECT' })
    const g = (await newReturn('turkey', R4, '40.00')).body
    expect(g.refundStatus).toBe('NOT_APPLICABLE')
    expect((await decide('owner', g.id)).code).toBe('NO_COMPANY_MONEY')
    await ok('turkey', 'POST', `/receivings/goods-returns/${g.id}/physical`, { status: 'SENT_BACK' })
    await ok('turkey', 'POST', `/receivings/goods-returns/${g.id}/physical`, { status: 'RECEIVED_BY_MERCHANT' })
    expect(await bal({ customerId: B })).toBe('0.00')
  }, 60_000)

  it('8. goods already paid at the office: the refund becomes customer credit; invoice and statement show it', async () => {
    // R5: B, 50.00 from M1, funded, no commission → B 50; B pays 50 at the office for goods → 0.
    const R5 = await rcv({ customerId: B, merchantId: M1, goodsInvoiceValue: '50.00' })
    await ok('owner', 'POST', `/receivings/${R5}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: '0' })
    const accB = await prisma.account.findFirstOrThrow({ where: { customerId: B } })
    await ok('finance', 'POST', '/payments', { accountId: accB.id, amount: '50.00', paymentMethod: 'Cash', cashboxAccountId: cashbox, appliesTo: 'GOODS', clientMutationId: uid('pB') })
    expect(await bal({ customerId: B })).toBe('0.00')
    const g = (await newReturn('turkey', R5, '50.00')).body.id
    await decide('owner', g)
    for (const st of ['SENT_BACK', 'RECEIVED_BY_MERCHANT']) await ok('turkey', 'POST', `/receivings/goods-returns/${g}/physical`, { status: st })
    await ok('finance', 'POST', `/receivings/goods-returns/${g}/settlements`, { method: 'MERCHANT_CASH', amount: '50.00', cashboxAccountId: cashbox })
    // The refund settles R5 first, so the office 50 is free: B holds 50 of credit (balance −50). No cash is paid out.
    const v = await check(B)
    expect([v.ledger, v.unused]).toEqual(['-50.00', '50.00'])
    const ship = (await ok('turkey', 'POST', `/receivings/${R5}/create-shipment`, { method: 'SEA', shippingCurrencyId: usd, clientMutationId: uid('s') })).id
    const inv = await ok('owner', 'POST', '/invoices/preview', { customerId: B, shipmentIds: [ship] })
    expect([inv.totals.goodsOwed, inv.totals.goodsRefunds, inv.shipments[0].goods.refunded]).toEqual(['50.00', '50.00', '50.00'])
    // Open claims list (merchant view): nothing open for M1 now.
    const open = (await ok('finance', 'GET', `/receivings/goods-returns?merchantId=${M1}&open=true`)).data
    expect(open).toEqual([])
  }, 60_000)
})
