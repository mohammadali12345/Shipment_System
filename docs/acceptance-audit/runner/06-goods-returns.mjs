// Phase 06 — merchant goods returns and refunds (owner decisions 26 Nov 2026, GOODS_RETURN_DECISIONS.md).
// Every expected posting is declared by hand (expectPost) BEFORE the action. Nothing is credited to a customer until the
// merchant actually refunds (D2); a merchant refusal is decided case by case by Admin/Owner (D1).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { D, EVIDENCE, assertIsolated, call, check, db, expectPost, ledgerBalance, login, ok, saveResults, saveState, setSection, state, uid } from './lib.mjs'

await assertIsolated()
for (const k of Object.keys(state.users)) await login(k, state.users[k].email)
for (const k of Object.keys(state.drivers)) await login(k, state.drivers[k].email)
const C = state.customers; const M = state.merchants; const USD = state.cur.USD; const TK = state.cb.turkey
const cust = (k) => C[k].accounts.USD
const goodsType = state.goodsTypes.find((g) => g.name === 'Clothes').id
const bal = async (accountId) => (await ledgerBalance(accountId)).net.toFixed(2)
const merchantAcc = async (k) => (await db.account.findFirst({ where: { merchantId: M[k].id } }))?.id
const raw = {}
const rcv = async (body) => (await ok('turkey1', 'POST', '/receivings', { goodsTypeId: goodsType, parcels: 1, pieces: 1, weightKg: '4', goodsCurrencyId: USD, clientMutationId: uid('gr-r'), ...body })).id
const grUrl = (id, what) => `/receivings/goods-returns/${id}/${what}`
const listOn = async (r) => (await ok('owner', 'GET', `/receivings/${r}/goods-returns`)).data
state.gr = {}

setSection('GR-goods-returns')
// ---------- G1: c6, 300.00 from m3, fully funded, commission 2% → c6 owes 306.00, we owe m3 300.00 ----------
const c6Before = D(await bal(cust('c6')))
const g1 = await rcv({ customerId: C.c6.id, merchantId: M.m3.id, goodsInvoiceValue: '300.00' })
expectPost(cust('c6'), 'GOODS_CHARGE', '300.00', 0, 'G1 goods funded for c6 (m3)', 'GOODS')
expectPost(cust('c6'), 'COMMISSION', '6.00', 0, 'G1 commission 2% of 300.00', 'GOODS')
await ok('owner', 'POST', `/receivings/${g1}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: '2' })
const m3 = await merchantAcc('m3')
expectPost(m3, 'GOODS_CHARGE', '300.00', 0, 'G1 we owe m3 for c6 goods')
state.gr.g1 = g1
const m3Before = D(await bal(m3)).minus(300)
check('GR', 'G1 funded: c6 +306.00', c6Before.plus(306).toFixed(2), await bal(cust('c6')), { kind: 'money' })

const gr1 = await ok('turkey1', 'POST', `/receivings/${g1}/goods-returns`, { returnedValue: '120.00', reason: 'Wrong size — 4 of 10 jackets sent back', clientMutationId: uid('gr1') })
check('GR', 'G1 partial return recorded, refund waits for approval', 'PENDING_APPROVAL', gr1.refundStatus)
const over = await call('turkey1', 'POST', `/receivings/${g1}/goods-returns`, { returnedValue: '180.01', reason: 'More than is left to return' })
check('GR', 'Returning more than the goods value left (180.00) is refused', '422 RETURN_EXCEEDS_GOODS', `${over.status} ${over.code ?? ''}`)
for (const role of ['finance', 'turkey1', 'lebanon1']) {
  const r = await call(role, 'POST', grUrl(gr1.id, 'decision'), { approve: true, approvedValue: '100.00', note: 'Checked the returned goods' })
  check('GR', `${role} cannot approve a goods refund`, 403, r.status)
}
// Owner approves 100.00 of the 120.00 (two jackets were damaged by the customer). By hand: refund 100 × 300/300 = 100.00,
// commission 100 × 6/300 = 2.00. Rule 6 / D2: nothing is posted.
const ap1 = await ok('owner', 'POST', grUrl(gr1.id, 'decision'), { approve: true, approvedValue: '100.00', note: 'Two jackets damaged by the customer, not refunded' })
check('GR', 'G1 approved refund = 100.00 + commission 2.00', '100.00/2.00', `${ap1.refundGoods}/${ap1.refundCommission}`)
await ok('turkey1', 'POST', grUrl(gr1.id, 'physical'), { status: 'SENT_BACK' })
await ok('turkey1', 'POST', grUrl(gr1.id, 'physical'), { status: 'RECEIVED_BY_MERCHANT' })
check('GR', 'Approved and returned, merchant not yet repaid: c6 still owes 306.00 more', c6Before.plus(306).toFixed(2), await bal(cust('c6')), { kind: 'money' })
check('GR', 'Approved and returned, merchant not yet repaid: m3 unchanged', m3Before.plus(300).toFixed(2), await bal(m3), { kind: 'money' })
const settleTk = await call('turkey1', 'POST', grUrl(gr1.id, 'settlements'), { method: 'MERCHANT_DEDUCTION', amount: '60.00' })
check('GR', 'Turkey staff cannot record a merchant refund', 403, settleTk.status)
// m3 deducts 60.00 → m3 −60; c6 credited 60.00 + 2.00 × 60/100 = 1.20.
expectPost(m3, 'ADJUSTMENT', 0, '60.00', 'G1 refund deducted from what we owe m3')
expectPost(cust('c6'), 'ADJUSTMENT', 0, '60.00', 'G1 goods refund (deduction)', 'GOODS')
expectPost(cust('c6'), 'ADJUSTMENT', 0, '1.20', 'G1 commission refund 2.00 × 60/100', 'GOODS')
// Refinement 2: Finance records the merchant's deduction on the approved refund (audited with its role).
await ok('finance', 'POST', grUrl(gr1.id, 'settlements'), { method: 'MERCHANT_DEDUCTION', amount: '60.00', clientMutationId: uid('gr1-d') })
const finAudit = await db.auditLog.findFirst({ where: { entityType: 'GoodsReturn', entityId: gr1.id, action: 'PAYMENT' } })
check('GR', 'Finance settlement audited with its role', 'FINANCE', finAudit?.afterJson?.actorRole ?? '')
// m3 pays the other 40.00 in cash into the Turkey cashbox → cash +40; c6 credited 40.00 + the commission left 0.80.
const tk0 = D(await bal(TK))
const cashKey = uid('gr1-c')
expectPost(TK, 'REPAYMENT', '40.00', 0, 'G1 m3 refunds 40.00 cash')
expectPost(cust('c6'), 'ADJUSTMENT', 0, '40.00', 'G1 goods refund (cash)', 'GOODS')
expectPost(cust('c6'), 'ADJUSTMENT', 0, '0.80', 'G1 commission refund rest', 'GOODS')
const s2 = await ok('owner', 'POST', grUrl(gr1.id, 'settlements'), { method: 'MERCHANT_CASH', amount: '40.00', cashboxAccountId: TK, clientMutationId: cashKey })
const s2again = await ok('owner', 'POST', grUrl(gr1.id, 'settlements'), { method: 'MERCHANT_CASH', amount: '40.00', cashboxAccountId: TK, clientMutationId: cashKey })
check('GR', 'Repeating the same cash refund request posts nothing more', 2, s2again.settlements.length)
check('GR', 'G1 refund settled', 'SETTLED', s2.refundStatus)
const dup = await call('owner', 'POST', grUrl(gr1.id, 'settlements'), { method: 'MERCHANT_CASH', amount: '0.01', cashboxAccountId: TK })
check('GR', 'A refund beyond the approved claim is refused', '422 REFUND_NOT_OPEN', `${dup.status} ${dup.code ?? ''}`)
check('GR', 'Turkey cashbox +40.00', tk0.plus(40).toFixed(2), await bal(TK), { kind: 'money' })
check('GR', 'c6 after G1 refunds: +306.00 − 102.00', c6Before.plus(204).toFixed(2), await bal(cust('c6')), { kind: 'money' })
check('GR', 'm3 after the deduction: 300.00 − 60.00', m3Before.plus(240).toFixed(2), await bal(m3), { kind: 'money' })
// Mistake: the cash refund is reversed (Admin), then recorded again.
const cashSettlement = s2.settlements.find((x) => x.method === 'MERCHANT_CASH').id
expectPost(TK, 'REPAYMENT', 0, '40.00', 'Reversal of G1 cash refund')
expectPost(cust('c6'), 'ADJUSTMENT', '40.00', 0, 'Reversal of G1 goods refund (cash)', 'GOODS')
expectPost(cust('c6'), 'ADJUSTMENT', '0.80', 0, 'Reversal of G1 commission refund rest', 'GOODS')
await ok('admin', 'POST', `/receivings/goods-returns/settlements/${cashSettlement}/reverse`, { reason: 'Cash counted into the wrong cashbox' })
const rev2 = await call('admin', 'POST', `/receivings/goods-returns/settlements/${cashSettlement}/reverse`, { reason: 'Cash counted into the wrong cashbox' })
check('GR', 'A refund is reversed only once', 409, rev2.status)
check('GR', 'After the reversal the claim is open again (40.00)', 'PARTLY_SETTLED/40.00', (await listOn(g1)).map((x) => `${x.refundStatus}/${x.outstandingGoods}`)[0])
expectPost(TK, 'REPAYMENT', '40.00', 0, 'G1 m3 refunds 40.00 cash (recorded again)')
expectPost(cust('c6'), 'ADJUSTMENT', 0, '40.00', 'G1 goods refund (cash, again)', 'GOODS')
expectPost(cust('c6'), 'ADJUSTMENT', 0, '0.80', 'G1 commission refund rest (again)', 'GOODS')
await ok('owner', 'POST', grUrl(gr1.id, 'settlements'), { method: 'MERCHANT_CASH', amount: '40.00', cashboxAccountId: TK, clientMutationId: uid('gr1-c2') })
const fundRev = await call('admin', 'POST', '/reversals', { kind: 'GOODS_FUNDING', id: g1, reason: 'Wrong receiving' })
check('GR', 'Goods funding with returns cannot be reversed', '422 GOODS_RETURNS_EXIST', `${fundRev.status} ${fundRev.code ?? ''}`)
const orig = await db.ledgerEntry.findMany({ where: { referenceType: 'RECEIVING', referenceId: g1, account: { customerId: C.c6.id } } })
check('GR', 'Original G1 charge and commission untouched (rule 7)', 'COMMISSION 6.00 -, GOODS_CHARGE 300.00 -', orig.map((e) => `${e.type} ${D(e.debit).toFixed(2)} ${e.reversalId ? 'reversed' : '-'}`).sort().join(', '))

// ---------- G2: c6, 80.00 from m3, company funded 50.00, commission 2% of 50 = 1.00 → c6 +51.00, m3 +50.00 ----------
const g2 = await rcv({ customerId: C.c6.id, merchantId: M.m3.id, goodsInvoiceValue: '80.00' })
expectPost(cust('c6'), 'GOODS_CHARGE', '50.00', 0, 'G2 funded part for c6', 'GOODS')
expectPost(cust('c6'), 'COMMISSION', '1.00', 0, 'G2 commission 2% of 50.00', 'GOODS')
expectPost(m3, 'GOODS_CHARGE', '50.00', 0, 'G2 we owe m3 the funded part')
await ok('owner', 'POST', `/receivings/${g2}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '50.00', commissionPercent: '2' })
state.gr.g2 = g2
const gr2 = await ok('turkey1', 'POST', `/receivings/${g2}/goods-returns`, { returnedValue: '80.00', reason: 'Whole order faulty, sent back' })
// D4: refund = 80 × 50/80 = 50.00 (only the company-funded share), commission 1.00.
const ap2 = await ok('admin', 'POST', grUrl(gr2.id, 'decision'), { approve: true, note: 'Faulty goods confirmed' })
check('GR', 'G2 partly funded: refund is the funded share 50.00 + 1.00', '50.00/1.00', `${ap2.refundGoods}/${ap2.refundCommission}`)
// m3 pays 20.00 cash, then refuses the rest. c6 credited 20.00 + 1.00 × 20/50 = 0.40.
expectPost(TK, 'REPAYMENT', '20.00', 0, 'G2 m3 refunds 20.00 cash')
expectPost(cust('c6'), 'ADJUSTMENT', 0, '20.00', 'G2 goods refund (cash)', 'GOODS')
expectPost(cust('c6'), 'ADJUSTMENT', 0, '0.40', 'G2 commission refund 1.00 × 20/50', 'GOODS')
// Refinement 4: the goods are not yet at the merchant → refused, unless Admin/Owner records an exception with a reason.
const early = await call('finance', 'POST', grUrl(gr2.id, 'settlements'), { method: 'MERCHANT_CASH', amount: '20.00', cashboxAccountId: TK })
check('GR', 'Refund before the merchant received the goods is refused', '422 GOODS_NOT_AT_MERCHANT', `${early.status} ${early.code ?? ''}`)
const earlyFin = await call('finance', 'POST', grUrl(gr2.id, 'settlements'), { method: 'MERCHANT_CASH', amount: '20.00', cashboxAccountId: TK, physicalException: true, note: 'Merchant paid upfront' })
check('GR', 'Finance cannot approve the physical-receipt exception', 403, earlyFin.status)
await ok('owner', 'POST', grUrl(gr2.id, 'settlements'), { method: 'MERCHANT_CASH', amount: '20.00', cashboxAccountId: TK, physicalException: true, note: 'Merchant paid 20.00 upfront before the goods arrived' })
await ok('turkey1', 'POST', grUrl(gr2.id, 'physical'), { status: 'SENT_BACK' })
await ok('turkey1', 'POST', grUrl(gr2.id, 'physical'), { status: 'REJECTED_BY_MERCHANT' })
const closeFin = await call('finance', 'POST', grUrl(gr2.id, 'close'), { decision: 'CUSTOMER_BEARS', reason: 'Merchant refuses the rest' })
check('GR', 'Finance cannot decide who bears an unrecovered refund', 403, closeFin.status)
// D1 (case by case): the Owner decides the customer bears the 30.00 + 0.60 the merchant never repaid. Nothing posted.
const c6mid = await bal(cust('c6'))
const cl2 = await ok('owner', 'POST', grUrl(gr2.id, 'close'), { decision: 'CUSTOMER_BEARS', reason: 'Customer chose this merchant and accepted the risk' })
check('GR', 'G2 closed: customer bears the rest, nothing posted', `CLOSED_CUSTOMER_BEARS ${c6mid}`, `${cl2.refundStatus} ${await bal(cust('c6'))}`)
// Refinement 1: commission is earned — only the 0.40 that went with money actually credited was given back.
const g2comm = await db.ledgerEntry.findMany({ where: { referenceType: 'GOODS_RETURN', account: { customerId: C.c6.id }, description: { contains: 'Commission refund' }, referenceId: { in: (await db.goodsReturnSettlement.findMany({ where: { goodsReturnId: gr2.id } })).map((x) => x.id) } } })
check('GR', 'G2 commission given back only with money credited (0.40)', '0.40', g2comm.reduce((t, e) => t.plus(e.credit), D(0)).toFixed(2))
// Refinement 3: a mistaken "customer bears it" is re-opened (Admin/Owner, reason), then decided again; history kept.
const reFin = await call('finance', 'POST', grUrl(gr2.id, 'reopen'), { reason: 'Closed by mistake' })
check('GR', 'Finance cannot re-open a closed refund', 403, reFin.status)
const re2 = await ok('admin', 'POST', grUrl(gr2.id, 'reopen'), { reason: 'Closed before the merchant answered' })
check('GR', 'Re-opened: claim open again for 30.00, nothing posted', `PARTLY_SETTLED 30.00 ${c6mid}`, `${re2.refundStatus} ${re2.outstandingGoods} ${await bal(cust('c6'))}`)
const trail = await db.auditLog.findFirst({ where: { entityType: 'GoodsReturn', entityId: gr2.id, action: 'REVERSAL' } })
check('GR', 'The original decision is kept in the audit history', 'Customer chose this merchant and accepted the risk', trail?.beforeJson?.closeReason ?? '')
await ok('owner', 'POST', grUrl(gr2.id, 'close'), { decision: 'CUSTOMER_BEARS', reason: 'Merchant answered: no further refund' })

// ---------- G3: shared carton — c1 45.00 (m1) and c4 55.00 (m2), commission 2% ----------
const ln = (customerId, value, merchantId) => ({ customerId, goodsTypeId: goodsType, pieces: 1, weightKg: '2', goodsInvoiceValue: value, goodsCurrencyId: USD, ...(merchantId ? { merchantId } : {}) })
const g3 = await rcv({ customerId: C.c1.id, merchantId: M.m1.id, goodsInvoiceValue: '0', pieces: 2, lines: [ln(C.c1.id, '45.00'), ln(C.c4.id, '55.00', M.m2.id)] })
const m1 = await merchantAcc('m1'); const m2 = await merchantAcc('m2')
expectPost(cust('c1'), 'GOODS_CHARGE', '45.00', 0, 'G3 c1 own line', 'GOODS')
expectPost(cust('c4'), 'GOODS_CHARGE', '55.00', 0, 'G3 c4 own line', 'GOODS')
expectPost(m1, 'GOODS_CHARGE', '45.00', 0, 'G3 m1 own line')
expectPost(m2, 'GOODS_CHARGE', '55.00', 0, 'G3 m2 own line')
expectPost(cust('c1'), 'COMMISSION', '0.90', 0, 'G3 c1 commission 2% of 45', 'GOODS')
expectPost(cust('c4'), 'COMMISSION', '1.10', 0, 'G3 c4 commission 2% of 55', 'GOODS')
await ok('owner', 'POST', `/receivings/${g3}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: '2' })
state.gr.g3 = g3
const lines = await db.receivingLine.findMany({ where: { receivingId: g3 }, orderBy: { sortOrder: 'asc' } })
const noLine = await call('turkey1', 'POST', `/receivings/${g3}/goods-returns`, { returnedValue: '55.00', reason: 'Shared carton return' })
check('GR', 'Shared carton: the returned line must be chosen', '422 LINE_REQUIRED', `${noLine.status} ${noLine.code ?? ''}`)
const gr3 = await ok('turkey1', 'POST', `/receivings/${g3}/goods-returns`, { receivingLineId: lines[1].id, returnedValue: '55.00', reason: 'c4 returns the whole line' })
check('GR', 'Shared carton return belongs to c4 and m2 only', `${C.c4.id} ${M.m2.id}`, `${gr3.customer.id} ${gr3.merchant.id}`)
await ok('owner', 'POST', grUrl(gr3.id, 'decision'), { approve: true, note: 'Goods back in the warehouse' })
// m2 never repays; the Admin decides the company absorbs it: c4 credited 55.00 + 1.10 now, no cash, m2 unchanged.
const c1Before = await bal(cust('c1')); const m2Before = await bal(m2); const tkBefore = await bal(TK)
expectPost(cust('c4'), 'ADJUSTMENT', 0, '55.00', 'G3 company write-off (goods)', 'GOODS')
expectPost(cust('c4'), 'ADJUSTMENT', 0, '1.10', 'G3 company write-off (commission)', 'GOODS')
const cl3 = await ok('admin', 'POST', grUrl(gr3.id, 'close'), { decision: 'COMPANY_ABSORBS', reason: 'Merchant closed down; company goodwill' })
check('GR', 'G3 closed: the company absorbs it', 'CLOSED_COMPANY_ABSORBED', cl3.refundStatus)
check('GR', 'G3 write-off moves no cash and no merchant balance; c1 untouched', `${tkBefore} ${m2Before} ${c1Before}`, `${await bal(TK)} ${await bal(m2)} ${await bal(cust('c1'))}`)

// ---------- G4: goods the customer paid directly (D3): physical tracking only ----------
const g4 = await rcv({ customerId: C.c1.id, merchantId: M.m1.id, goodsInvoiceValue: '25.00' })
await ok('turkey1', 'POST', `/receivings/${g4}/confirm-goods`, { responsibility: 'CUSTOMER_DIRECT' })
const c1b = await bal(cust('c1'))
const gr4 = await ok('turkey1', 'POST', `/receivings/${g4}/goods-returns`, { returnedValue: '25.00', reason: 'Customer returns the shoes' })
const dec4 = await call('owner', 'POST', grUrl(gr4.id, 'decision'), { approve: true, note: 'Would refund' })
check('GR', 'Customer-direct goods: no company refund', `NOT_APPLICABLE 422 NO_COMPANY_MONEY`, `${gr4.refundStatus} ${dec4.status} ${dec4.code ?? ''}`)
check('GR', 'Customer-direct return posts nothing', c1b, await bal(cust('c1')), { kind: 'money' })
state.gr.g4 = g4

raw.returns = { g1: await listOn(g1), g2: await listOn(g2), g3: await listOn(g3), g4: await listOn(g4) }
raw.openClaims = (await ok('finance', 'GET', '/receivings/goods-returns?open=true')).data
check('GR', 'No open merchant claim is left', 0, raw.openClaims.length)
writeFileSync(join(EVIDENCE, 'phase06-raw.json'), JSON.stringify(raw, null, 2))
saveState()
saveResults('results-06-goods-returns.json')
await db.$disconnect()
