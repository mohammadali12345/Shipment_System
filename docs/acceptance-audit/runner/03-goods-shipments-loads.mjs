// Phase 03 — cash opening, goods money & merchant accounting (Step B finance), shipments & loads (Step D),
// Turkey → Lebanon transport (Step E). Expected postings are declared (expectPost) before each action.
import { D, assertIsolated, call, cashboxes, check, db, expectPost, ledgerBalance, login, note, ok, r2, record, refused, saveResults, saveState, setSection, state, uid } from './lib.mjs'

await assertIsolated()
for (const k of Object.keys(state.users)) await login(k, state.users[k].email)
for (const k of Object.keys(state.drivers)) await login(k, state.drivers[k].email)
const USD = state.cur.USD; const GT = state.goodsTypes[0].id
const C = state.customers; const M = state.merchants; const RC = state.rcv
const cust = (k) => C[k].accounts.USD
const merch = async (k) => (M[k].accounts?.USD ?? (M[k].accounts = { USD: (await db.account.findFirst({ where: { merchantId: M[k].id } }))?.id }).USD)

// ---------- cashboxes: opening balances (cash lifecycle step 1) ----------
setSection('D-cash-opening')
const CB = await cashboxes()
state.cb = { turkey: CB['Turkey Cashbox (USD)'].id, lebanon: CB['Lebanon Cashbox (USD)'].id }
state.cbOpening = { turkey: (await ledgerBalance(state.cb.turkey)).net.toFixed(2), lebanon: (await ledgerBalance(state.cb.lebanon)).net.toFixed(2) }
note('D-cash-opening', 'Cashbox balances before the audit (seed data)', state.cbOpening)
record('D-cash', 'Seed left the Turkey cashbox at -1000.00 (seed transfer without opening balance)', 'OBSERVATION', state.cbOpening.turkey)
const noRight = await refused('finance', 'POST', '/cash/movements', { kind: 'OPENING_BALANCE', accountId: state.cb.turkey, amount: '2000.00', reason: 'Audit opening count' })
record('D-cash', 'Finance recording an opening balance', noRight.refused ? 'INFO' : 'INFO', `status ${noRight.status} (cash:write is Admin by default)`)
expectPost(state.cb.turkey, 'OPENING_BALANCE', '2000.00', 0, 'Turkey opening balance 2000.00')
await ok('admin', 'POST', '/cash/movements', { kind: 'OPENING_BALANCE', accountId: state.cb.turkey, amount: '2000.00', reason: 'Audit opening count', clientMutationId: uid('open-tr') })
const twice = await refused('admin', 'POST', '/cash/movements', { kind: 'OPENING_BALANCE', accountId: state.cb.turkey, amount: '50.00', reason: 'Second opening attempt' })
check('D-cash', 'A second opening balance on the same cashbox is refused', true, twice.refused, { kind: 'true', evidence: `${twice.status} ${twice.code}` })
expectPost(state.cb.lebanon, 'OPENING_BALANCE', '500.00', 0, 'Lebanon opening balance 500.00')
await ok('admin', 'POST', '/cash/movements', { kind: 'OPENING_BALANCE', accountId: state.cb.lebanon, amount: '500.00', reason: 'Audit opening count', clientMutationId: uid('open-lb') })
expectPost(state.cb.turkey, 'CAPITAL_IN', '1000.00', 0, 'Owner puts 1000.00 into the Turkey cashbox')
await ok('admin', 'POST', '/cash/movements', { kind: 'OWNER_INJECTION', accountId: state.cb.turkey, amount: '1000.00', person: 'Acc Owner Nadim', reason: 'Capital for merchant payments', clientMutationId: uid('inj') })
// Duplicate-click protection without a client id
const d1 = await call('admin', 'POST', '/cash/movements', { kind: 'COMPANY_INJECTION', accountId: state.cb.lebanon, amount: '25.00', reason: 'Double click test' })
const d2 = await call('admin', 'POST', '/cash/movements', { kind: 'COMPANY_INJECTION', accountId: state.cb.lebanon, amount: '25.00', reason: 'Double click test' })
if (d1.status < 300) expectPost(state.cb.lebanon, 'CAPITAL_IN', '25.00', 0, 'Company injection 25.00 (first click)')
check('D-cash', 'Second identical cash movement within 30 s is held as a possible duplicate', 409, d2.status, { evidence: d2.code })
if (d2.status < 300) expectPost(state.cb.lebanon, 'CAPITAL_IN', '25.00', 0, 'Company injection 25.00 (second click — accepted!)')
saveState()

// ---------- goods money (Step B) ----------
setSection('B-goods-money')
const pct = (await ok('turkey1', 'GET', '/goods-commission')).percent
state.commissionPct = String(pct)
note('B-goods-money', 'Standard goods commission percent', pct)
// r1a, r1b, r3: customer pays the merchant directly → nothing posted.
const direct = await ok('turkey1', 'POST', '/receivings/bulk/confirm-goods', { ids: [RC.r1a.id, RC.r1b.id, RC.r3.id, RC.r5a.id, RC.r5b.id, RC.r5c.id], responsibility: 'CUSTOMER_DIRECT' })
check('B-goods', 'Customer-direct goods confirmed in bulk (6 entries)', 6, (direct.results ?? []).filter((x) => x.ok).length)
const dupGoods = await call('turkey1', 'POST', `/receivings/${RC.r1a.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES' })
check('B-goods', 'Confirming goods money twice is refused', true, dupGoods.status >= 400, { kind: 'true', evidence: `${dupGoods.status} ${dupGoods.code}` })
// r2a: company funds 150.00 for c2 at the standard commission.
const fundA = '150.00'; const comA = r2(D(fundA).times(pct).div(100))
expectPost(cust('c2'), 'GOODS_CHARGE', fundA, 0, 'c2 owes goods funded by the company (r2a, m1)', 'GOODS')
expectPost(await merch('m1'), 'GOODS_CHARGE', fundA, 0, 'We owe m1 for r2a')
if (comA.gt(0)) expectPost(cust('c2'), 'COMMISSION', comA, 0, `Commission ${pct}% on 150.00`, 'GOODS')
await ok('turkey1', 'POST', `/receivings/${RC.r2a.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: pct })
// r2b: company funds 600.00 for c2 (m2); Turkey staff may not pay cash; the Owner pays 200.00 now from Turkey cashbox.
const tPay = await refused('turkey1', 'POST', `/receivings/${RC.r2b.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: pct, companyPaidNow: '200.00', cashboxAccountId: state.cb.turkey })
check('security', 'Turkey staff cannot record cash paid to a merchant', true, tPay.refused, { kind: 'true', evidence: `${tPay.status} ${tPay.code}` })
const comB = r2(D('600.00').times(pct).div(100))
expectPost(cust('c2'), 'GOODS_CHARGE', '600.00', 0, 'c2 owes goods funded (r2b, m2)', 'GOODS')
expectPost(await merch('m2'), 'GOODS_CHARGE', '600.00', 0, 'We owe m2 for r2b')
if (comB.gt(0)) expectPost(cust('c2'), 'COMMISSION', comB, 0, `Commission ${pct}% on 600.00`, 'GOODS')
expectPost(await merch('m2'), 'PAYMENT', 0, '200.00', 'Paid m2 200.00 at confirmation')
expectPost(state.cb.turkey, 'PAYMENT', 0, '200.00', 'Turkey cashbox pays m2 200.00')
await ok('owner', 'POST', `/receivings/${RC.r2b.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: pct, companyPaidNow: '200.00', cashboxAccountId: state.cb.turkey })
const r2bRow = await db.receiving.findUnique({ where: { id: RC.r2b.id } })
check('B-goods', 'r2b goods payment status PARTIAL after 200 of 600 paid', 'PARTIAL', r2bRow.goodsPaymentStatus)
// Shared carton (c4 300.00 + c1 50.00): company funds it. Owner decision (25 Nov 2026): each customer is charged only
// for their own goods and the commission on them. Expected by hand: c4 300.00 + 3.00, c1 50.00 + 0.50, m1 owed 350.00.
const com4 = r2(D('300').times(pct).div(100)); const com1 = r2(D('50').times(pct).div(100))
const sharedExpect = (sign) => {
  const [dr, cr] = sign > 0 ? [(x) => x, () => 0] : [() => 0, (x) => x]
  expectPost(cust('c4'), 'GOODS_CHARGE', dr('300.00'), cr('300.00'), `Shared carton: c4's own goods${sign < 0 ? ' (reversal)' : ''}`, 'GOODS')
  expectPost(cust('c1'), 'GOODS_CHARGE', dr('50.00'), cr('50.00'), `Shared carton: c1's own goods${sign < 0 ? ' (reversal)' : ''}`, 'GOODS')
  expectPost(cust('c4'), 'COMMISSION', dr(com4), cr(com4), `Shared carton: commission on c4's part${sign < 0 ? ' (reversal)' : ''}`, 'GOODS')
  expectPost(cust('c1'), 'COMMISSION', dr(com1), cr(com1), `Shared carton: commission on c1's part${sign < 0 ? ' (reversal)' : ''}`, 'GOODS')
  expectPost(await_m1, 'GOODS_CHARGE', dr('350.00'), cr('350.00'), `Shared carton: we owe m1 the whole carton${sign < 0 ? ' (reversal)' : ''}`)
}
const await_m1 = await merch('m1')
const before4 = (await ledgerBalance(cust('c4'))).net; const before1 = (await ledgerBalance(cust('c1'))).net
sharedExpect(+1)
const sharedFund = await call('turkey1', 'POST', `/receivings/${RC.shared.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: pct })
const after4 = (await ledgerBalance(cust('c4'))).net; const after1 = (await ledgerBalance(cust('c1'))).net
note('B-goods-money', 'Shared carton company funding result', { status: sharedFund.status, code: sharedFund.code, c4Delta: after4.minus(before4).toFixed(2), c1Delta: after1.minus(before1).toFixed(2) })
check('B-goods', 'Shared carton funding charges c4 only its 300.00 (+commission)', D('300').plus(com4).toFixed(2), after4.minus(before4).toFixed(2), { kind: 'money', evidence: `c1 delta ${after1.minus(before1).toFixed(2)}` })
check('B-goods', 'Shared carton funding charges c1 its 50.00 (+commission)', D('50').plus(com1).toFixed(2), after1.minus(before1).toFixed(2), { kind: 'money' })
const custGoods = await db.ledgerEntry.findMany({ where: { referenceId: RC.shared.id, type: 'GOODS_CHARGE', account: { type: 'CUSTOMER' } } })
check('B-goods', 'Customer goods charges on the shared carton add up to the carton value (no duplicate, no missing)', '350.00', custGoods.reduce((t, e) => t.plus(e.debit), D(0)).toFixed(2), { kind: 'money' })
const detail = await ok('turkey1', 'GET', `/receivings/${RC.shared.id}`)
check('B-goods', 'Receiving detail shows the per-customer split', `300.00+${com4.toFixed(2)},50.00+${com1.toFixed(2)}`, (detail.goodsSplit ?? []).map((x) => `${x.funded}+${x.commission}`).join(','))
// Reversal (Admin, with reason) returns both customers to their balance; then funded again.
const fin = await refused('finance', 'POST', '/reversals', { kind: 'GOODS_FUNDING', id: RC.shared.id, reason: 'Funded the wrong carton' })
record('security', 'Finance reversing goods funding', fin.refused ? 'PASS' : 'INFO', `status ${fin.status} (finance:reverse is Admin by default)`)
sharedExpect(-1)
const rev = await ok('admin', 'POST', '/reversals', { kind: 'GOODS_FUNDING', id: RC.shared.id, reason: 'Funded the wrong carton' })
const again = await refused('admin', 'POST', '/reversals', { kind: 'GOODS_FUNDING', id: RC.shared.id, reason: 'Funded the wrong carton' })
check('C-reversal', 'Reversing the same goods funding twice is refused', true, again.refused, { kind: 'true', evidence: `${again.status} ${again.code}` })
check('C-reversal', 'After reversal c4 is back to its balance', before4.toFixed(2), (await ledgerBalance(cust('c4'))).net.toFixed(2), { kind: 'money' })
check('C-reversal', 'After reversal c1 is back to its balance', before1.toFixed(2), (await ledgerBalance(cust('c1'))).net.toFixed(2), { kind: 'money' })
state.sharedReversal = rev.id ?? rev.reversal?.id
sharedExpect(+1)
await ok('turkey1', 'POST', `/receivings/${RC.shared.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: pct })
check('B-goods', 'Re-funding after the reversal splits again: c4 +303.00', D('300').plus(com4).toFixed(2), (await ledgerBalance(cust('c4'))).net.minus(before4).toFixed(2), { kind: 'money' })
check('B-goods', 'Re-funding after the reversal splits again: c1 +50.50', D('50').plus(com1).toFixed(2), (await ledgerBalance(cust('c1'))).net.minus(before1).toFixed(2), { kind: 'money' })
// Screen-shaped shared carton (the Receive Goods form sends a carton total of "0"; D9) with one line from a second
// merchant (D10). Expected by hand: c3 80.00 + 0.80 (m2), c5 20.00 + 0.20 (m3); m2 owed 80.00, m3 owed 20.00.
const uiCarton = await call('turkey2', 'POST', '/receivings', {
  customerId: C.c3.id, merchantId: M.m2.id, goodsTypeId: GT, description: 'ACC screen-shaped shared carton', parcels: 1, pieces: 2, weightKg: '5', goodsInvoiceValue: '0', goodsCurrencyId: USD,
  lines: [
    { customerId: C.c3.id, merchantId: null, goodsTypeId: GT, pieces: 1, weightKg: '3', goodsInvoiceValue: '80.00', goodsCurrencyId: USD },
    { customerId: C.c5.id, merchantId: M.m3.id, goodsTypeId: GT, pieces: 1, weightKg: '2', goodsInvoiceValue: '20.00', goodsCurrencyId: USD },
  ], clientMutationId: uid('rcv-ui-shared') })
check('C-receiving', 'Shared carton sent like the screen (total "0") is saved with total = sum of lines (D9)', '200/100.00', `${uiCarton.status}/${uiCarton.status < 300 ? D((await db.receiving.findUnique({ where: { id: uiCarton.body.id } })).goodsInvoiceValue).toFixed(2) : uiCarton.code}`)
if (uiCarton.status < 300) {
  RC.uiShared = { id: uiCarton.body.id, number: uiCarton.body.receivingNumber }
  const lm = (await db.receivingLine.findMany({ where: { receivingId: uiCarton.body.id }, orderBy: { sortOrder: 'asc' } })).map((l) => l.merchantId)
  check('C-receiving', 'The second line keeps its own merchant (D10)', `null,${M.m3.id}`, lm.join(',').replace(/^,/, 'null,'))
  expectPost(cust('c3'), 'GOODS_CHARGE', '80.00', 0, 'Screen carton: c3 own goods', 'GOODS'); expectPost(cust('c3'), 'COMMISSION', r2(D(80).times(pct).div(100)), 0, 'Screen carton: c3 commission', 'GOODS')
  expectPost(cust('c5'), 'GOODS_CHARGE', '20.00', 0, 'Screen carton: c5 own goods', 'GOODS'); expectPost(cust('c5'), 'COMMISSION', r2(D(20).times(pct).div(100)), 0, 'Screen carton: c5 commission', 'GOODS')
  expectPost(await merch('m2'), 'GOODS_CHARGE', '80.00', 0, 'Screen carton: we owe m2 for c3 line'); expectPost(await merch('m3'), 'GOODS_CHARGE', '20.00', 0, 'Screen carton: we owe m3 for c5 line')
  await ok('turkey1', 'POST', '/receivings/bulk/confirm-goods', { ids: [uiCarton.body.id], responsibility: 'COMPANY_ADVANCES', commissionPercent: pct })
}

saveState()

// ---------- merchant payments ----------
setSection('B-merchant-payments')
const m1 = await merch('m1'); const m2 = await merch('m2')
const owedM1 = (await ledgerBalance(m1)).net
note('B-merchant-payments', 'Balance we owe m1 before payment', owedM1.toFixed(2))
const over = await refused('finance', 'POST', '/payments', { accountId: m2, amount: '5000.00', paymentMethod: 'Cash', cashboxAccountId: state.cb.turkey })
check('B-merchant', 'Paying a merchant more than we owe is refused', true, over.refused, { kind: 'true', evidence: `${over.status} ${over.code}` })
const lebPay = await refused('lebanon1', 'POST', '/payments', { accountId: m2, amount: '10.00', paymentMethod: 'Cash', cashboxAccountId: state.cb.lebanon })
check('security', 'Lebanon staff cannot pay merchants', true, lebPay.refused, { kind: 'true', evidence: `${lebPay.status}` })
// Partial payment to m2: 150.00
const cmM2 = uid('pay-m2')
expectPost(m2, 'PAYMENT', 0, '150.00', 'Partial payment to m2'); expectPost(state.cb.turkey, 'PAYMENT', 0, '150.00', 'Turkey cashbox pays m2 150.00')
const p1 = await ok('finance', 'POST', '/payments', { accountId: m2, amount: '150.00', paymentMethod: 'Cash', cashboxAccountId: state.cb.turkey, clientMutationId: cmM2 })
const replay = await call('finance', 'POST', '/payments', { accountId: m2, amount: '150.00', paymentMethod: 'Cash', cashboxAccountId: state.cb.turkey, clientMutationId: cmM2 })
const m2Count = await db.ledgerEntry.count({ where: { accountId: m2, type: 'PAYMENT' } })
check('B-merchant', 'Retrying the same merchant payment does not pay twice', 2, m2Count, { evidence: `replay status ${replay.status} ${replay.code ?? ''}` })
record('B-merchant', 'Retry of a successful merchant payment (same clientMutationId) answers', replay.status < 300 ? 'PASS' : 'OBSERVATION', `status ${replay.status} ${replay.code ?? ''}`)
check('B-merchant', 'm2 still owed 600 − 200 − 150 + 80.00 (screen carton line) = 330.00', '330.00', (await ledgerBalance(m2)).net.toFixed(2), { kind: 'money' })
// Full payment to m1 of everything owed (150 + 300 from shared re-fund)
expectPost(m1, 'PAYMENT', 0, owedM1, 'Full payment to m1'); expectPost(state.cb.turkey, 'PAYMENT', 0, owedM1, 'Turkey cashbox pays m1 in full')
const pm1 = await ok('finance', 'POST', '/payments', { accountId: m1, amount: owedM1.toFixed(2), paymentMethod: 'Cash', cashboxAccountId: state.cb.turkey, clientMutationId: uid('pay-m1') })
check('B-merchant', 'm1 settled to 0.00', '0.00', (await ledgerBalance(m1)).net.toFixed(2), { kind: 'money' })
// Merchant payment reversal (Admin) and re-payment
const m1Entry = await db.ledgerEntry.findFirst({ where: { accountId: m1, type: 'PAYMENT', reversalId: null }, orderBy: { createdAt: 'desc' } })
const finRev = await refused('finance', 'POST', '/reversals', { kind: 'LEDGER_ENTRY', id: m1Entry.id, reason: 'Paid the wrong amount' })
record('security', 'Finance reversing a merchant payment', finRev.refused ? 'PASS' : 'INFO', `status ${finRev.status}`)
const shortReason = await refused('admin', 'POST', '/reversals', { kind: 'LEDGER_ENTRY', id: m1Entry.id, reason: 'no' })
check('C-reversal', 'Reversal without a proper reason is refused', true, shortReason.refused, { kind: 'true', evidence: `${shortReason.status} ${shortReason.code}` })
expectPost(m1, 'PAYMENT', owedM1, 0, 'Reversal of the m1 payment'); expectPost(state.cb.turkey, 'PAYMENT', owedM1, 0, 'Cash returned to Turkey cashbox by reversal')
const revM1 = await ok('admin', 'POST', '/reversals', { kind: 'LEDGER_ENTRY', id: m1Entry.id, reason: 'Paid from the wrong cashbox' })
check('C-reversal', 'After reversal we owe m1 again', owedM1.toFixed(2), (await ledgerBalance(m1)).net.toFixed(2), { kind: 'money' })
const rr = await refused('admin', 'POST', '/reversals', { kind: 'LEDGER_ENTRY', id: m1Entry.id, reason: 'Reverse it again please' })
check('C-reversal', 'Reversing an already reversed payment is refused', true, rr.refused, { kind: 'true', evidence: `${rr.status} ${rr.code}` })
const revEntry = await db.ledgerEntry.findFirst({ where: { reversesEntryId: m1Entry.id } })
const ror = await refused('admin', 'POST', '/reversals', { kind: 'LEDGER_ENTRY', id: revEntry.id, reason: 'Reverse the reversal' })
check('C-reversal', 'Reversing a reversal entry is refused', true, ror.refused, { kind: 'true', evidence: `${ror.status} ${ror.code}` })
const audit = await db.auditLog.findFirst({ where: { OR: [{ entityId: m1Entry.id }, { entityId: revM1.id ?? '00000000-0000-0000-0000-000000000000' }] }, orderBy: { createdAt: 'desc' } }).catch(() => null)
const fr = await db.financialReversal.findFirst({ where: { originalId: m1Entry.id } }).catch(() => null)
check('C-reversal', 'Reversal record keeps reason and who reversed', true, Boolean(fr?.reason && fr?.createdById), { kind: 'true', evidence: fr ? `${fr.reason} by ${fr.createdById}` : 'none' })
check('C-reversal', 'Audit log entry exists for the reversal', true, Boolean(audit) || Boolean(await db.auditLog.findFirst({ where: { entityType: { contains: 'evers' } } })), { kind: 'true' })
expectPost(m1, 'PAYMENT', 0, owedM1, 'Re-payment to m1'); expectPost(state.cb.turkey, 'PAYMENT', 0, owedM1, 'Turkey cashbox pays m1 again')
await ok('finance', 'POST', '/payments', { accountId: m1, amount: owedM1.toFixed(2), paymentMethod: 'Cash', cashboxAccountId: state.cb.turkey, clientMutationId: uid('pay-m1b') })
saveState()

// ---------- late goods for c2 from m3 (completes the partial order) ----------
setSection('C-receiving-late')
if (!RC.r2c) {
  const r = await ok('turkey2', 'POST', '/receivings', { customerId: C.c2.id, merchantId: M.m3.id, merchantOrderId: state.mos.mo2c.id, goodsTypeId: GT, goodsCurrencyId: USD, parcels: 1, pieces: 1, weightKg: '4', goodsInvoiceValue: '80.00', description: 'ACC kitchen set', clientMutationId: uid('rcv-r2c') })
  RC.r2c = { id: r.id }
  await ok('turkey2', 'POST', `/receivings/${r.id}/confirm-goods`, { responsibility: 'CUSTOMER_DIRECT' })
}
saveState()

// ---------- Step D: shipments ----------
setSection('D-shipments')
state.shp = state.shp ?? {}
const rate = { c1: { SEA: '5.00', AIR: '9.00' }, c2: { SEA: '4.50' }, c3: { SEA: '6.00' }, c4: { SEA: '5.00' }, c5: { SEA: '5.50' } }
const mk = async (key, rcvKey, c, method, w, extra = {}, expectCharge) => {
  if (state.shp[key]) return
  let s
  const first = await call('turkey1', 'POST', `/receivings/${RC[rcvKey].id}/create-shipment`, { method, shippingCurrencyId: USD, clientMutationId: uid(`shp-${key}`), ...extra })
  if (first.code === 'CREDIT_LIMIT_EXCEEDED') {
    check('A-credit', `Credit limit stops ${key} for ${c} until a manager approves`, 409, first.status, { evidence: first.body?.error?.message })
    const t2 = await refused('turkey1', 'POST', `/receivings/${RC[rcvKey].id}/create-shipment`, { method, shippingCurrencyId: USD, ...extra, overrideReason: 'I approve it myself' })
    check('security', `Turkey staff cannot override the credit limit (${key})`, true, t2.refused, { kind: 'true', evidence: `${t2.status} ${t2.code}` })
    s = await ok('owner', 'POST', `/receivings/${RC[rcvKey].id}/create-shipment`, { method, shippingCurrencyId: USD, clientMutationId: uid(`shp-${key}-ok`), ...extra, overrideReason: 'Owner approved: long-standing customer' })
  } else if (first.status >= 300) throw new Error(`create-shipment ${key} -> ${first.status} ${first.code}`)
  else s = first.body
  state.shp[key] = { id: s.id, number: s.shipmentNumber, customer: c, method, expectCharge: D(expectCharge).toFixed(2) }
  check('D-shipment', `${key} charge = ${expectCharge}`, D(expectCharge).toFixed(2), D(s.finalShippingCharge).toFixed(2), { kind: 'money', evidence: `${w} kg` })
  saveState()
}
const w2b = D(state.rcv.r2b.weightKg)
await mk('s1a', 'r1a', 'c1', 'SEA', '10', {}, D(10).times(5))
await mk('s1b', 'r1b', 'c1', 'AIR', '6', {}, D(6).times(9))
await mk('s2a', 'r2a', 'c2', 'SEA', '8', { deliveryFee: '5.00', discount: '2.00' }, D(8).times('4.50').plus(5).minus(2))
await mk('s2b', 'r2b', 'c2', 'SEA', w2b.toString(), {}, r2(w2b.times('4.50')))
await mk('s2c', 'r2c', 'c2', 'SEA', '4', {}, D(4).times('4.50'))
await mk('s3', 'r3', 'c3', 'SEA', '3', { manualRateOverride: true, shippingRatePerKg: '7.00', manualRateOverrideReason: 'Fragile item, agreed price' }, D(3).times(7))
await mk('s5a', 'r5a', 'c5', 'SEA', '2', {}, D(2).times('5.50'))
await mk('s5b', 'r5b', 'c5', 'SEA', '2', {}, D(2).times('5.50'))
await mk('s5c', 'r5c', 'c5', 'SEA', '2', {}, D(2).times('5.50'))
const L = state.rcv.shared.lines
const line4 = L.find((l) => l.customerId === C.c4.id); const line1 = L.find((l) => l.customerId === C.c1.id)
if (!state.shp.s4) {
  const s = await ok('turkey1', 'POST', `/receivings/${RC.shared.id}/create-shipment`, { method: 'SEA', shippingCurrencyId: USD, lineId: line4.id, clientMutationId: uid('shp-s4') })
  state.shp.s4 = { id: s.id, number: s.shipmentNumber, customer: 'c4', method: 'SEA', expectCharge: '60.00' }
  check('D-shipment', 's4 (shared line c4, 12 kg × 5.00) = 60.00', '60.00', D(s.finalShippingCharge).toFixed(2), { kind: 'money' })
  check('D-shipment', 's4 belongs to c4', C.c4.id, s.customerId)
  const t = await ok('turkey1', 'POST', `/receivings/${RC.shared.id}/create-shipment`, { method: 'SEA', shippingCurrencyId: USD, lineId: line1.id, clientMutationId: uid('shp-s1c') })
  state.shp.s1c = { id: t.id, number: t.shipmentNumber, customer: 'c1', method: 'SEA', expectCharge: '15.00' }
  check('D-shipment', 's1c (shared line c1, 3 kg × 5.00) = 15.00', '15.00', D(t.finalShippingCharge).toFixed(2), { kind: 'money' })
  check('D-shipment', 's1c belongs to c1', C.c1.id, t.customerId)
  saveState()
}
const dupS = await refused('turkey1', 'POST', `/receivings/${RC.r1a.id}/create-shipment`, { method: 'SEA', shippingCurrencyId: USD })
check('D-shipment', 'A second shipment from the same goods entry is refused', true, dupS.refused, { kind: 'true', evidence: `${dupS.status} ${dupS.code}` })
const dupLine = await refused('turkey1', 'POST', `/receivings/${RC.shared.id}/create-shipment`, { method: 'SEA', shippingCurrencyId: USD, lineId: line4.id })
check('D-shipment', 'A second shipment from the same shared line is refused', true, dupLine.refused, { kind: 'true', evidence: `${dupLine.status} ${dupLine.code}` })
const noLine = await refused('turkey1', 'POST', `/receivings/${RC.shared.id}/create-shipment`, { method: 'SEA', shippingCurrencyId: USD })
check('D-shipment', 'Shared receiving without choosing a line is refused', true, noLine.refused, { kind: 'true', evidence: `${noLine.status} ${noLine.code}` })
// Replay the same clientMutationId for a created shipment
const s1aKey = (await db.shipment.findUnique({ where: { id: state.shp.s1a.id } })).clientMutationId
if (s1aKey) {
  const rp = await call('turkey1', 'POST', `/receivings/${RC.r1a.id}/create-shipment`, { method: 'SEA', shippingCurrencyId: USD, clientMutationId: s1aKey })
  record('D-shipment', 'Retrying a successful create-shipment (same clientMutationId)', rp.status < 300 && rp.body?.id === state.shp.s1a.id ? 'PASS' : 'OBSERVATION', `status ${rp.status} ${rp.code ?? ''}`)
}
// No money before arrival
const pre = await db.ledgerEntry.count({ where: { type: 'SHIPPING_CHARGE', referenceId: { in: Object.values(state.shp).map((s) => s.id) } } })
check('D-shipment', 'No shipping charge is posted before the load is checked in', 0, pre)
// Lebanon may not create shipments
const lebShip = await refused('lebanon1', 'POST', `/receivings/${RC.r2c.id}/create-shipment`, { method: 'SEA', shippingCurrencyId: USD })
check('security', 'Lebanon staff cannot create shipments', true, lebShip.refused, { kind: 'true', evidence: `${lebShip.status}` })

// ---------- loads ----------
setSection('D-loads')
state.loads = state.loads ?? {}
for (const [k, method] of [['L1', 'SEA'], ['L2', 'AIR'], ['L3', 'SEA']]) {
  if (state.loads[k]) continue
  const l = await ok('turkey2', 'POST', '/loads', { method, origin: method === 'AIR' ? 'Istanbul Airport' : 'Mersin Port', destination: 'Beirut', notes: 'ACC load', clientMutationId: uid(`load-${k}`) })
  state.loads[k] = { id: l.id, number: l.loadNumber, method }
}
saveState()
const sea = ['s1a', 's2a', 's2b', 's2c', 's3', 's4', 's1c', 's5a', 's5b'].map((k) => state.shp[k].id)
const mix = await refused('turkey1', 'POST', '/shipments/assign-load', { shipmentIds: [state.shp.s1b.id], loadId: state.loads.L1.id })
check('D-load', 'An AIR shipment cannot go on a SEA load', true, mix.refused, { kind: 'true', evidence: `${mix.status} ${mix.code}` })
await ok('turkey1', 'POST', '/shipments/assign-load', { shipmentIds: sea, loadId: state.loads.L1.id })
await ok('turkey1', 'POST', '/shipments/assign-load', { shipmentIds: [state.shp.s1b.id], loadId: state.loads.L2.id })
// Reassign: s5c to L3, then move it to L1
await ok('turkey2', 'POST', '/shipments/assign-load', { shipmentIds: [state.shp.s5c.id], loadId: state.loads.L3.id })
await ok('turkey2', 'POST', '/shipments/unassign-load', { shipmentIds: [state.shp.s5c.id], loadId: state.loads.L3.id })
await ok('turkey2', 'POST', '/shipments/assign-load', { shipmentIds: [state.shp.s5c.id], loadId: state.loads.L1.id })
const s5c = await db.shipment.findUnique({ where: { id: state.shp.s5c.id } })
check('D-load', 's5c reassigned from L3 to L1', state.loads.L1.id, s5c.loadId)
const twiceAssign = await call('turkey1', 'POST', '/shipments/assign-load', { shipmentIds: [state.shp.s1a.id], loadId: state.loads.L3.id })
record('D-load', 'Assigning a shipment already on L1 to L3 (move between preparing loads)', 'INFO', `status ${twiceAssign.status} ${twiceAssign.code ?? ''}`)
if (twiceAssign.status < 300) await ok('turkey1', 'POST', '/shipments/assign-load', { shipmentIds: [state.shp.s1a.id], loadId: state.loads.L1.id })
check('D-load', 'L1 has 10 shipments', 10, await db.shipment.count({ where: { loadId: state.loads.L1.id } }))
// Early closing and invalid transitions
const ec = await refused('turkey1', 'PATCH', `/loads/${state.loads.L1.id}/status`, { status: 'CLOSED' })
check('E-load', 'Closing a load that has not left is refused', true, ec.refused, { kind: 'true', evidence: `${ec.status} ${ec.code}` })
const emptyGo = await refused('turkey1', 'PATCH', `/loads/${state.loads.L3.id}/status`, { status: 'ON_THE_WAY' })
check('E-load', 'Dispatching an empty load is refused', true, emptyGo.refused, { kind: 'true', evidence: `${emptyGo.status} ${emptyGo.code}` })
const early = await refused('lebanon1', 'POST', `/loads/${state.loads.L1.id}/process-arrival`, {})
check('E-load', 'Checking in a load that is still preparing is refused', true, early.refused, { kind: 'true', evidence: `${early.status} ${early.code}` })
// Dispatch
await ok('turkey1', 'PATCH', `/loads/${state.loads.L1.id}/status`, { status: 'LOADING' })
await ok('turkey1', 'PATCH', `/loads/${state.loads.L1.id}/status`, { status: 'ON_THE_WAY' })
await ok('turkey2', 'PATCH', `/loads/${state.loads.L2.id}/status`, { status: 'ON_THE_WAY' })
const addLate = await refused('turkey1', 'POST', '/shipments/assign-load', { shipmentIds: [state.shp.s5c.id], loadId: state.loads.L1.id })
note('D-loads', 'Re-assigning a shipment of a dispatched load', { status: addLate.status, code: addLate.code })
const unLate = await refused('turkey1', 'POST', '/shipments/unassign-load', { shipmentIds: [state.shp.s5c.id], loadId: state.loads.L1.id })
check('E-load', 'Removing a shipment from a load already on the way is refused', true, unLate.refused, { kind: 'true', evidence: `${unLate.status} ${unLate.code}` })
const shStat = await db.shipment.findUnique({ where: { id: state.shp.s1a.id } })
check('E-load', 'Shipments follow the load to ON_THE_WAY', 'ON_THE_WAY', shStat.status)
// Lebanon arrival: Turkey cannot check in
const tCheck = await refused('turkey1', 'POST', `/loads/${state.loads.L1.id}/process-arrival`, {})
check('security', 'Turkey staff cannot check in a load', true, tCheck.refused, { kind: 'true', evidence: `${tCheck.status}` })
// Close before check-in (arrived but not processed): first mark ARRIVED
await ok('lebanon1', 'PATCH', `/loads/${state.loads.L1.id}/status`, { status: 'ARRIVED' }).catch(async () => ok('turkey1', 'PATCH', `/loads/${state.loads.L1.id}/status`, { status: 'ARRIVED' }))
const closeEarly = await refused('owner', 'PATCH', `/loads/${state.loads.L1.id}/status`, { status: 'CLOSED' })
check('E-load', 'Closing an arrived load before check-in is refused (P0 rule)', true, closeEarly.refused, { kind: 'true', evidence: `${closeEarly.status} ${closeEarly.code}` })
const unloadEarly = await refused('lebanon1', 'PATCH', `/loads/${state.loads.L1.id}/status`, { status: 'UNLOADING' })
check('E-load', 'Unloading before check-in is refused', true, unloadEarly.refused, { kind: 'true', evidence: `${unloadEarly.status} ${unloadEarly.code}` })
// Expected shipping charges at check-in (one per shipment on L1)
for (const k of ['s1a', 's2a', 's2b', 's2c', 's3', 's4', 's1c', 's5a', 's5b', 's5c']) {
  const s = state.shp[k]
  expectPost(cust(s.customer), 'SHIPPING_CHARGE', s.expectCharge, 0, `Shipping ${k} (${s.number}) on L1`)
}
// Two clerks check in at the same time
const [a1, a2] = await Promise.all([
  call('lebanon1', 'POST', `/loads/${state.loads.L1.id}/process-arrival`, { clientMutationId: uid('arr-a') }),
  call('lebanon2', 'POST', `/loads/${state.loads.L1.id}/process-arrival`, { clientMutationId: uid('arr-b') }),
])
note('E-load', 'Simultaneous check-in', { a: a1.status, b: a2.status, codeB: a2.code })
check('E-load', 'At least one simultaneous check-in succeeds', true, a1.status < 300 || a2.status < 300, { kind: 'true' })
const again2 = await call('lebanon1', 'POST', `/loads/${state.loads.L1.id}/process-arrival`, { clientMutationId: uid('arr-c') })
note('E-load', 'Repeated check-in', { status: again2.status, code: again2.code })
const charges = await db.ledgerEntry.findMany({ where: { type: 'SHIPPING_CHARGE', referenceId: { in: Object.values(state.shp).map((s) => s.id) } } })
check('E-load', 'Exactly one shipping charge per shipment after concurrent + repeated check-in', 10, charges.length)
const dels = await db.delivery.findMany({ where: { shipment: { loadId: state.loads.L1.id } } })
check('E-load', 'Exactly one delivery per shipment', 10, dels.length)
for (const k of ['s1a', 's2a', 's2b', 's2c', 's3', 's4', 's1c', 's5a', 's5b', 's5c']) {
  const s = state.shp[k]
  const d = dels.find((x) => x.shipmentId === s.id)
  s.deliveryId = d?.id; s.deliveryNumber = d?.deliveryNumber
  check('E-delivery', `${k} delivery amount due = shipping charge ${s.expectCharge}`, s.expectCharge, D(d?.amountDue).toFixed(2), { kind: 'money' })
  check('E-delivery', `${k} delivery belongs to ${s.customer}`, C[s.customer].id, d?.customerId)
}
await ok('lebanon2', 'PATCH', `/loads/${state.loads.L1.id}/status`, { status: 'UNLOADING' })
const closeUnl = await refused('owner', 'PATCH', `/loads/${state.loads.L1.id}/status`, { status: 'CLOSED' })
check('E-load', 'Closing while unloading is refused', true, closeUnl.refused, { kind: 'true', evidence: `${closeUnl.status} ${closeUnl.code}` })
await ok('lebanon2', 'PATCH', `/loads/${state.loads.L1.id}/status`, { status: 'READY_FOR_DELIVERY' })
// L2 (AIR) arrives too
expectPost(cust('c1'), 'SHIPPING_CHARGE', state.shp.s1b.expectCharge, 0, 'Shipping s1b on L2 (AIR)')
await ok('lebanon1', 'POST', `/loads/${state.loads.L2.id}/process-arrival`, { clientMutationId: uid('arr-l2') })
await ok('lebanon1', 'PATCH', `/loads/${state.loads.L2.id}/status`, { status: 'UNLOADING' })
await ok('lebanon1', 'PATCH', `/loads/${state.loads.L2.id}/status`, { status: 'READY_FOR_DELIVERY' })
state.shp.s1b.deliveryId = (await db.delivery.findFirst({ where: { shipmentId: state.shp.s1b.id } })).id
// Nothing stranded: every audit shipment has a delivery and is out of the "no load" queue
const stranded = await db.shipment.count({ where: { id: { in: Object.values(state.shp).map((s) => s.id) }, delivery: null } })
check('E-load', 'No audit shipment is left without a delivery', 0, stranded)
saveState()
saveResults('results-03-goods-shipments-loads.json')
await db.$disconnect()
