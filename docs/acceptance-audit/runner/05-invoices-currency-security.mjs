// Phase 05 — invoices & statements (3E), the deposits/advances rule example, currency (3F), deposit & collection
// reversals, roles matrix (5) and remaining edge cases (6).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { D, EVIDENCE, API, assertIsolated, call, check, db, expectPost, ledgerBalance, login, note, ok, r2, record, refused, saveResults, saveState, setSection, state, uid } from './lib.mjs'

await assertIsolated()
for (const k of Object.keys(state.users)) await login(k, state.users[k].email)
for (const k of Object.keys(state.drivers)) await login(k, state.drivers[k].email)
const C = state.customers; const S = state.shp; const USD = state.cur.USD; const LB = state.cb.lebanon
const cust = (k) => C[k].accounts.USD
const raw = {}

// ---------- invoices ----------
setSection('3E-invoices')
const finInv = await refused('finance', 'POST', '/invoices/preview', { customerId: C.c2.id, shipmentIds: [S.s2a.id] })
record('3E-invoice', 'Finance employee preparing an invoice', 'OBSERVATION', `status ${finInv.status} — invoices:write is Owner/Admin only; Finance can read invoices but not issue them`)
const c2ids = ['s2a', 's2b', 's2c'].map((k) => S[k].id)
const prev = await ok('owner', 'POST', '/invoices/preview', { customerId: C.c2.id, shipmentIds: c2ids })
raw.c2preview = prev
const t = prev.totals
const pct = D(state.commissionPct)
const expShip = ['s2a', 's2b', 's2c'].reduce((s, k) => s.plus(S[k].expectCharge), D(0))
const expGoods = D('150').plus('600'); const expCom = r2(D(150).times(pct).div(100)).plus(r2(D(600).times(pct).div(100)))
const del = await db.delivery.findMany({ where: { id: { in: ['s2a', 's2b', 's2c'].map((k) => S[k].deliveryId) } } })
const expRecorded = del.reduce((s, d) => s.plus(d.amountCollected), D(0))
check('3E-invoice', 'c2 invoice shipping total = Σ shipment charges', expShip.toFixed(2), t.shippingTotal, { kind: 'money' })
check('3E-invoice', 'c2 invoice goods funded = 750.00', expGoods.toFixed(2), t.goodsFunded, { kind: 'money' })
check('3E-invoice', 'c2 invoice commission', expCom.toFixed(2), t.commission, { kind: 'money' })
check('3E-invoice', 'c2 invoice paid at the door = Σ delivery collections', expRecorded.toFixed(2), t.paidRecorded, { kind: 'money' })
check('3E-invoice', 'c2 invoice office shipping payment estimated = 50.00', '50.00', t.paidEstimatedShipping, { kind: 'money' })
check('3E-invoice', 'c2 invoice goods payments estimated = 300.00', '300.00', t.paidEstimatedGoods, { kind: 'money' })
const grand = expShip.plus(expGoods).plus(expCom)
check('3E-invoice', 'c2 invoice grand total', grand.toFixed(2), t.grandTotal, { kind: 'money' })
// The second clerk's collection in the race is now refused (no accidental double collection), so c2 has no credit;
// if it had been accepted (older behaviour) it would be applied once as customer credit.
const raceCredit = D(state.c2RaceAdvance ?? 0)
check('3E-invoice', 'c2 invoice: customer credit applied once (none when the race was refused)', raceCredit.toFixed(2), D(t.paidDeposit ?? 0).toFixed(2), { kind: 'money' })
const expRemain = grand.minus(D(t.paidRecorded)).minus(50).minus(300).minus(raceCredit)
check('3E-invoice', 'c2 invoice remaining', expRemain.toFixed(2), t.remaining, { kind: 'money' })
const bal2 = (await ledgerBalance(cust('c2'))).net
check('3E-invoice', 'c2 invoice remaining equals the customer ledger balance (no other activity)', bal2.toFixed(2), t.remaining, { kind: 'money' })
const inv = await ok('owner', 'POST', '/invoices', { customerId: C.c2.id, shipmentIds: c2ids, clientMutationId: uid('inv-c2') })
state.invC2 = { id: inv.id, number: inv.invoiceNumber }
check('3E-invoice', 'Issuing an invoice posts nothing to the ledger', bal2.toFixed(2), (await ledgerBalance(cust('c2'))).net.toFixed(2), { kind: 'money' })
const dupInv = await refused('owner', 'POST', '/invoices', { customerId: C.c2.id, shipmentIds: [S.s2a.id], clientMutationId: uid('inv-c2-dup') })
check('3E-invoice', 'A second invoice for an invoiced shipment is refused', true, dupInv.refused, { kind: 'true', evidence: `${dupInv.status} ${dupInv.code}` })
const wrongCust = await refused('owner', 'POST', '/invoices/preview', { customerId: C.c1.id, shipmentIds: [S.s2a.id] })
check('3E-invoice', 'Invoicing another customer’s shipment is refused', true, wrongCust.refused, { kind: 'true', evidence: `${wrongCust.status} ${wrongCust.code}` })
const pdf = await fetch(`${API}/invoices/${inv.id}/pdf?mode=download`, { headers: { authorization: `Bearer ${(await login('owner', state.users.owner.email)).token}` } })
const buf = Buffer.from(await pdf.arrayBuffer())
writeFileSync(join(EVIDENCE, 'invoice-c2.pdf'), buf)
check('3E-invoice', 'Invoice PDF downloads as a PDF', '%PDF', buf.subarray(0, 4).toString(), { evidence: `${buf.length} bytes` })
const fv = await refused('owner', 'POST', `/invoices/${inv.id}/void`, { reason: 'Wrong address on invoice' })
record('security', 'Owner voiding an invoice', 'INFO', `status ${fv.status} (invoices:void is Admin by default)`)
const voided = await ok('admin', 'POST', `/invoices/${inv.id}/void`, { reason: 'Wrong address on invoice' })
const replacement = await ok('owner', 'POST', '/invoices', { customerId: C.c2.id, shipmentIds: c2ids, replacesInvoiceId: inv.id, clientMutationId: uid('inv-c2-r') })
check('3E-invoice', 'A voided invoice can be replaced with the same shipments', true, Boolean(replacement.id), { kind: 'true', evidence: replacement.invoiceNumber })
const v2 = await refused('admin', 'POST', `/invoices/${inv.id}/void`, { reason: 'Void it again' })
check('3E-invoice', 'Voiding a voided invoice is refused', true, v2.refused, { kind: 'true', evidence: `${v2.status} ${v2.code}` })
const del2 = await call('admin', 'DELETE', `/invoices/${inv.id}`)
check('3E-invoice', 'Invoices cannot be deleted', true, del2.status >= 400, { kind: 'true', evidence: `${del2.status}` })
// Shared-line shipment: are c4's funded goods on c4's invoice?
const p4 = await ok('owner', 'POST', '/invoices/preview', { customerId: C.c4.id, shipmentIds: [S.s4.id] })
raw.c4preview = p4
check('3E-invoice', 'c4 invoice (shared carton line) shows the 300.00 goods the company funded', '300.00', D(p4.totals.goodsFunded).toFixed(2), { kind: 'money', evidence: `goodsFunded ${p4.totals.goodsFunded}, ledger balance ${(await ledgerBalance(cust('c4'))).net.toFixed(2)}` })
check('3E-invoice', 'c4 invoice (shared carton line): commission is only on c4’s part', r2(D(300).times(pct).div(100)).toFixed(2), D(p4.totals.commission).toFixed(2), { kind: 'money' })
const p1c = await ok('owner', 'POST', '/invoices/preview', { customerId: C.c1.id, shipmentIds: [S.s1c.id] })
raw.c1sharedPreview = p1c
check('3E-invoice', 'c1 invoice (shared carton line) shows only c1’s 50.00 goods', '50.00', D(p1c.totals.goodsFunded).toFixed(2), { kind: 'money' })
check('3E-invoice', 'c1 invoice (shared carton line): grand total = 15.00 shipping + 50.00 goods + own commission', D(15).plus(50).plus(r2(D(50).times(pct).div(100))).toFixed(2), D(p1c.totals.grandTotal).toFixed(2), { kind: 'money' })

// ---------- the deposits/advances rule, reproducible example ----------
setSection('DECISION-deposit-rule')
const p3 = await ok('owner', 'POST', '/invoices/preview', { customerId: C.c3.id, shipmentIds: [S.s3.id] })
const ws3 = await ok('owner', 'GET', `/customer-orders/${state.orders.o3.id}/workspace`)
raw.c3 = { invoice: p3.totals, workspaceMoney: ws3.money ?? ws3.payment ?? ws3.order?.payment ?? null, ledger: (await ledgerBalance(cust('c3'))).net.toFixed(2) }
note('DECISION', 'c3: deposit 100 + office payment 21 + driver collected 21 again (advance)', raw.c3)
// A fresh, minimal example on a new customer so the numbers are easy to read.
const c6 = await ok('turkey1', 'POST', '/customers', { name: 'Acc Customer Deposit Example', phone: '+96171300006', seaShippingRatePerKg: '5.00', clientMutationId: uid('c6') })
C.c6 = { id: c6.id, code: c6.code, name: c6.name, accounts: { USD: (await db.account.findFirst({ where: { customerId: c6.id } })).id } }
const o6 = await ok('turkey1', 'POST', '/customer-orders', { customerId: c6.id, description: 'ACC deposit example', goodsCurrencyId: USD })
const mo6 = await ok('turkey1', 'POST', '/customer-orders/merchant-orders', { customerOrderId: o6.id, merchantId: state.merchants.m3.id, goodsCurrencyId: USD })
expectPost(cust('c6'), 'ADVANCE', 0, '100.00', 'c6 deposit 100.00'); expectPost(state.cb.turkey, 'COLLECTION', '100.00', 0, 'Turkey cashbox receives c6 deposit')
await ok('turkey1', 'POST', `/customer-orders/${o6.id}/deposit`, { amount: '100.00', cashboxAccountId: state.cb.turkey, clientMutationId: uid('dep-c6') })
const r6 = await ok('turkey1', 'POST', '/receivings', { customerId: c6.id, merchantId: state.merchants.m3.id, merchantOrderId: mo6.id, goodsTypeId: state.goodsTypes[0].id, goodsCurrencyId: USD, parcels: 1, pieces: 1, weightKg: '10', goodsInvoiceValue: '20.00', description: 'ACC deposit example parcel', clientMutationId: uid('r6') })
await ok('turkey1', 'POST', `/receivings/${r6.id}/confirm-goods`, { responsibility: 'CUSTOMER_DIRECT' })
const s6 = await ok('turkey1', 'POST', `/receivings/${r6.id}/create-shipment`, { method: 'SEA', shippingCurrencyId: USD, clientMutationId: uid('s6') })
S.s6 = { id: s6.id, number: s6.shipmentNumber, customer: 'c6', method: 'SEA', expectCharge: '50.00' }
const L4 = await ok('turkey1', 'POST', '/loads', { method: 'SEA', origin: 'Mersin Port', destination: 'Beirut', clientMutationId: uid('L4') })
state.loads.L4 = { id: L4.id, number: L4.loadNumber, method: 'SEA' }
await ok('turkey1', 'POST', '/shipments/assign-load', { shipmentIds: [s6.id], loadId: L4.id })
await ok('turkey1', 'PATCH', `/loads/${L4.id}/status`, { status: 'ON_THE_WAY' })
expectPost(cust('c6'), 'SHIPPING_CHARGE', '50.00', 0, 'Shipping s6 (10 kg × 5.00)')
await ok('lebanon1', 'POST', `/loads/${L4.id}/process-arrival`, { clientMutationId: uid('arr-L4') })
S.s6.deliveryId = (await db.delivery.findFirst({ where: { shipmentId: s6.id } })).id
const d6 = await ok('lebanon1', 'GET', `/deliveries/${S.s6.deliveryId}`)
const inv6 = await ok('owner', 'POST', '/invoices/preview', { customerId: c6.id, shipmentIds: [s6.id] })
const ow6 = await ok('owner', 'GET', `/customer-orders/${o6.id}/workspace`)
const pay6 = await call('finance', 'POST', '/payments', { accountId: cust('c6'), amount: '50.00', paymentMethod: 'Cash', cashboxAccountId: LB, appliesTo: 'SHIPPING' })
state.depositExample = {
  steps: ['Order deposit 100.00 (Turkey cashbox)', 'Shipment 10 kg × 5.00 = 50.00 on load ' + L4.loadNumber, 'Load checked in → shipping charge 50.00'],
  ledgerBalance: (await ledgerBalance(cust('c6'))).net.toFixed(2),
  doorLeftToCollect: D(d6.remainingAtDoor).toFixed(2),
  doorOfficeCredit: D(d6.officeCredit).toFixed(2),
  doorDepositCredit: D(d6.depositCredit ?? 0).toFixed(2),
  invoice: { grandTotal: inv6.totals.grandTotal, paidTotal: inv6.totals.paidTotal, remaining: inv6.totals.remaining },
  orderWorkspaceMoney: ow6.money ?? ow6.payment ?? null,
  payingShippingAtOffice: `${pay6.status} ${pay6.code ?? ''}`,
}
note('DECISION', 'Deposit example (c6)', state.depositExample)
// Approved rules (25 Nov): the deposit (received before the charge) is kept as o6 credit; when the shipping charge
// arises it takes that credit first. By hand: door 0.00, invoice paid from deposit 50.00, remaining 0.00, unused 50.00.
check('3A-deposit', 'Deposit example: ledger shows the customer in credit by 50.00', '-50.00', state.depositExample.ledgerBalance, { kind: 'money' })
check('3A-deposit', 'Deposit example: nothing is asked at the door', '0.00', state.depositExample.doorLeftToCollect, { kind: 'money' })
check('3A-deposit', 'Deposit example: invoice paid from deposit 50.00, remaining 0.00', '50.00/0.00', `${inv6.totals.paidDeposit}/${inv6.totals.remaining}`)
check('3A-deposit', 'Deposit example: the office does not take the shipping again (nothing owed)', 422, pay6.status, { evidence: pay6.code })
check('3A-deposit', 'Deposit example: order o6 is PAID', 'PAID', (await ok('owner', 'GET', `/customer-orders/${o6.id}`)).paymentStatus)
saveState()

// ---------- reversals: deposit (Owner) and collection (Admin) ----------
setSection('C-reversal-more')
const deps = await ok('owner', 'GET', `/customer-orders/${o6.id}/deposits`)
const depEntry = deps.data[0].id
const fr = await refused('finance', 'POST', `/customer-orders/${o6.id}/deposits/${depEntry}/reverse`, { reason: 'Customer took the deposit back' })
check('security', 'Finance cannot reverse an order deposit', true, fr.refused, { kind: 'true', evidence: `${fr.status}` })
const tr = await refused('turkey1', 'POST', `/customer-orders/${o6.id}/deposits/${depEntry}/reverse`, { reason: 'Customer took the deposit back' })
check('security', 'Turkey staff cannot reverse an order deposit', true, tr.refused, { kind: 'true', evidence: `${tr.status}` })
expectPost(cust('c6'), 'ADVANCE', '100.00', 0, 'Reversal of c6 deposit'); expectPost(state.cb.turkey, 'COLLECTION', 0, '100.00', 'Deposit cash leaves Turkey cashbox')
await ok('owner', 'POST', `/customer-orders/${o6.id}/deposits/${depEntry}/reverse`, { reason: 'Customer took the deposit back' })
const dd = await refused('owner', 'POST', `/customer-orders/${o6.id}/deposits/${depEntry}/reverse`, { reason: 'Customer took the deposit back' })
check('C-reversal', 'An order deposit cannot be reversed twice', true, dd.refused, { kind: 'true', evidence: `${dd.status} ${dd.code}` })
check('C-reversal', 'After the deposit reversal c6 owes the 50.00 shipping', '50.00', (await ledgerBalance(cust('c6'))).net.toFixed(2), { kind: 'money' })
// Reverse c4's door collection (it went straight to the Lebanon cashbox): 60 collection + 20 advance come back.
const col4 = await db.collection.findFirst({ where: { deliveryId: S.s4.deliveryId } })
const legs = await db.ledgerEntry.findMany({ where: { referenceType: 'COLLECTION', referenceId: col4.id } })
for (const e of legs) expectPost(e.accountId, e.type, e.credit, e.debit, `Reversal of c4 collection leg ${e.type}`, e.appliesTo)
const lebRev = await refused('lebanon1', 'POST', '/reversals', { kind: 'COLLECTION', id: col4.id, reason: 'Counterfeit banknote' })
check('security', 'Lebanon staff cannot reverse a collection', true, lebRev.refused, { kind: 'true', evidence: `${lebRev.status}` })
const rv = await call('admin', 'POST', '/reversals', { kind: 'COLLECTION', id: col4.id, reason: 'Counterfeit banknote found at counting' })
if (rv.status >= 300) { for (const _ of legs) state.expected.pop(); record('C-reversal', 'Reversing c4 door collection', 'OBSERVATION', `status ${rv.status} ${rv.code}`) }
else {
  const d4 = await db.delivery.findUnique({ where: { id: S.s4.deliveryId } })
  check('C-reversal', 'After reversing c4’s collection the delivery is unpaid again', '0.00/UNPAID', `${D(d4.amountCollected).toFixed(2)}/${d4.paymentStatus}`)
  check('C-reversal', 'c4 owes again 303.00 + 60.00 − 10.00 goods payment', '353.00', (await ledgerBalance(cust('c4'))).net.toFixed(2), { kind: 'money' })
}
saveState()

// ---------- currency (3F) ----------
setSection('3F-currency')
const LBP = state.cur.LBP
const lbpCust = await ok('turkey1', 'POST', '/customers', { name: 'Acc Customer LBP Test', phone: '+96171300007', seaShippingRatePerKg: '5.00', clientMutationId: uid('c7') })
const accs = await db.account.findMany({ where: { customerId: lbpCust.id }, include: { currency: true } })
record('3F-currency', 'Customer account currencies', accs.every((a) => a.currency.code === 'USD') ? 'UNSUPPORTED' : 'INFO', `a new customer gets: ${accs.map((a) => a.currency.code).join(',')} — no LBP account can be opened`)
const o7 = await ok('turkey1', 'POST', '/customer-orders', { customerId: lbpCust.id, description: 'ACC LBP', goodsCurrencyId: LBP })
const r7 = await ok('turkey1', 'POST', '/receivings', { customerId: lbpCust.id, merchantId: state.merchants.m3.id, goodsTypeId: state.goodsTypes[0].id, goodsCurrencyId: LBP, parcels: 1, pieces: 1, weightKg: '1', goodsInvoiceValue: '900000.00', description: 'ACC LBP parcel', clientMutationId: uid('r7') })
const fund7 = await call('owner', 'POST', `/receivings/${r7.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: state.commissionPct })
check('3F-currency', 'Funding LBP goods on a USD-only account is refused (no silent mixing)', true, fund7.status >= 400, { kind: 'true', evidence: `${fund7.status} ${fund7.code}` })
await ok('turkey1', 'POST', `/receivings/${r7.id}/confirm-goods`, { responsibility: 'CUSTOMER_DIRECT' })
const s7 = await call('turkey1', 'POST', `/receivings/${r7.id}/create-shipment`, { method: 'SEA', shippingCurrencyId: LBP, clientMutationId: uid('s7') })
note('3F-currency', 'Create an LBP-priced shipment', { status: s7.status, code: s7.code, charge: s7.body?.finalShippingCharge })
check('3F-currency', 'A shipment priced in LBP for a USD-only customer is refused when it is created (D7)', true, s7.status === 422 && s7.code === 'SHIPPING_CURRENCY_NOT_SUPPORTED', { kind: 'true', evidence: `${s7.status} ${s7.code ?? ''}` })
if (s7.status < 300) {
  // Put it on a load with a USD shipment of another customer and check in: does one bad shipment block everyone?
  const r8 = await ok('turkey1', 'POST', '/receivings', { customerId: C.c1.id, merchantId: state.merchants.m1.id, goodsTypeId: state.goodsTypes[0].id, goodsCurrencyId: USD, parcels: 1, pieces: 1, weightKg: '2', goodsInvoiceValue: '10.00', description: 'ACC USD parcel on LBP load', clientMutationId: uid('r8') })
  await ok('turkey1', 'POST', `/receivings/${r8.id}/confirm-goods`, { responsibility: 'CUSTOMER_DIRECT' })
  const s8 = await ok('turkey1', 'POST', `/receivings/${r8.id}/create-shipment`, { method: 'SEA', shippingCurrencyId: USD, clientMutationId: uid('s8') })
  const L5 = await ok('turkey1', 'POST', '/loads', { method: 'SEA', origin: 'Mersin Port', destination: 'Beirut', clientMutationId: uid('L5') })
  state.loads.L5 = { id: L5.id, number: L5.loadNumber }
  await ok('turkey1', 'POST', '/shipments/assign-load', { shipmentIds: [s7.body.id, s8.id], loadId: L5.id })
  await ok('turkey1', 'PATCH', `/loads/${L5.id}/status`, { status: 'ON_THE_WAY' })
  const arr = await call('lebanon1', 'POST', `/loads/${L5.id}/process-arrival`, { clientMutationId: uid('arr-L5') })
  const made = await db.delivery.count({ where: { shipment: { loadId: L5.id } } })
  const ch = await db.ledgerEntry.count({ where: { type: 'SHIPPING_CHARGE', referenceId: { in: [s7.body.id, s8.id] } } })
  state.lbpLoad = { status: arr.status, code: arr.code, message: arr.body?.error?.message, deliveries: made, charges: ch, usdShipment: s8.id }
  note('3F-currency', 'Check-in of a load holding an LBP shipment and a USD shipment', state.lbpLoad)
  check('3F-currency', 'An LBP shipment does not block the check-in of the other customers on the same load', true, arr.status < 300 && made === 2, { kind: 'true', evidence: `${arr.status} ${arr.code ?? ''} deliveries ${made} charges ${ch}` })
  if (ch > 0) { const es = await db.ledgerEntry.findMany({ where: { type: 'SHIPPING_CHARGE', referenceId: { in: [s7.body.id, s8.id] } } }); for (const e of es) expectPost(e.accountId, e.type, e.debit, e.credit, 'L5 charge as posted', e.appliesTo) }
}
// A payment that names another currency: the extra field must be ignored and the money posted in the account's USD.
expectPost(cust('c1'), 'PAYMENT', 0, '10.00', 'c1 pays 10.00 for goods; the LBP field in the request is ignored', 'GOODS'); expectPost(LB, 'PAYMENT', '10.00', 0, 'Lebanon cashbox receives 10.00 USD')
const xfer = await call('finance', 'POST', '/payments', { accountId: cust('c1'), amount: '10.00', paymentMethod: 'Cash', cashboxAccountId: LB, appliesTo: 'GOODS', currencyId: LBP, clientMutationId: uid('pay-c1-lbp') })
const xferEntry = xfer.status < 300 ? await db.ledgerEntry.findUnique({ where: { id: xfer.body.id }, include: { currency: true } }) : null
if (xfer.status >= 300) state.expected.splice(-2, 2)
check('3F-currency', 'A payment cannot choose another currency: it is posted in the account currency (USD)', 'USD', xferEntry?.currency.code ?? `refused ${xfer.status}`)
record('3F-currency', 'Exchange rates', 'UNSUPPORTED', 'No exchange-rate table or conversion; every account is single-currency (USD for customers and drivers).')
const prec = await refused('finance', 'POST', '/payments', { accountId: cust('c2'), amount: '0.005', paymentMethod: 'Cash', cashboxAccountId: LB, appliesTo: 'SHIPPING' })
check('3F-currency', 'Amounts with 3 decimals are refused', true, prec.refused, { kind: 'true', evidence: `${prec.status}` })
const neg = await refused('finance', 'POST', '/payments', { accountId: cust('c2'), amount: '-5.00', paymentMethod: 'Cash', cashboxAccountId: LB, appliesTo: 'SHIPPING' })
check('3F-currency', 'Negative amounts are refused', true, neg.refused, { kind: 'true', evidence: `${neg.status}` })
const flo = await refused('finance', 'POST', '/payments', { accountId: cust('c2'), amount: 0.1 + 0.2, paymentMethod: 'Cash', cashboxAccountId: LB, appliesTo: 'SHIPPING' })
check('3F-currency', 'A float like 0.30000000000000004 is refused, not rounded silently', true, flo.refused, { kind: 'true', evidence: `${flo.status}` })
saveState()

// ---------- roles matrix (5) ----------
setSection('5-roles')
const probe = [
  // [label, method, url, body, allowed roles]
  ['Read finance accounts', 'GET', '/accounts?pageSize=1', undefined, ['owner', 'admin', 'finance']],
  ['Read money overview', 'GET', '/money/overview', undefined, ['owner', 'admin', 'finance']],
  ['Read cash summary', 'GET', '/cash/summary', undefined, ['owner', 'admin', 'finance']],
  ['Read merchant payables', 'GET', '/finance/merchant-payables', undefined, ['owner', 'admin', 'finance']],
  ['Read the audit log', 'GET', '/audit?pageSize=1', undefined, ['admin']],
  ['Read reversals', 'GET', '/reversals?pageSize=1', undefined, ['owner', 'admin', 'finance']],
  ['Read customer orders', 'GET', '/customer-orders?pageSize=1', undefined, ['owner', 'admin', 'turkey1', 'finance']],
  // Owner decision P1 (27 Nov 2026): Finance reads deliveries (its own "Delivered, money owed" queue opens them).
  ['Read deliveries list', 'GET', '/deliveries?pageSize=1', undefined, ['owner', 'admin', 'lebanon1', 'd1', 'finance']],
  ['Read receivings', 'GET', '/receivings?pageSize=1', undefined, ['owner', 'admin', 'turkey1']],
  ['Read another driver’s money', 'GET', `/drivers/${state.drivers.d2.id}/money`, undefined, ['owner', 'admin', 'finance', 'lebanon1']],
  ['Read customer statement PDF', 'GET', `/documents/customers/${C.c2.id}/statement`, undefined, ['owner', 'admin', 'finance', 'turkey1', 'lebanon1']],
  ['Read users', 'GET', '/users', undefined, ['admin']],
  ['Change approval limits', 'PUT', '/finance/approval-limits', { limits: [] }, ['admin']],
  ['Record an expense', 'POST', '/expenses', { amount: 'x' }, ['owner', 'admin', 'finance', 'turkey1', 'lebanon1']],
  ['Record a customer payment', 'POST', '/payments', { accountId: 'x' }, ['owner', 'admin', 'finance']],
  ['Post a manual charge', 'POST', '/charges', { accountId: 'x' }, ['owner', 'admin', 'finance']],
  ['Transfer between cashboxes', 'POST', '/transfers', { fromAccountId: 'x' }, ['owner', 'admin', 'finance']],
  ['Reverse anything', 'POST', '/reversals', { kind: 'COLLECTION', id: '00000000-0000-0000-0000-000000000000', reason: 'probe reason' }, ['admin']],
  ['Check in a load', 'POST', `/loads/00000000-0000-0000-0000-000000000000/process-arrival`, {}, ['owner', 'admin', 'lebanon1']],
  ['Create a load', 'POST', '/loads', { method: 'X' }, ['owner', 'admin', 'turkey1']],
]
const roles = ['owner', 'admin', 'turkey1', 'lebanon1', 'finance', 'd1']
const matrix = []
for (const [label, method, url, body, allowed] of probe) {
  const row = { action: label }
  for (const r of roles) {
    const res = await call(r, method, url, body, { quiet: true })
    const denied = res.status === 401 || res.status === 403
    row[r] = denied ? 'denied' : `allowed (${res.status})`
    const shouldAllow = allowed.includes(r)
    if (shouldAllow === denied) row[`${r}!`] = shouldAllow ? 'EXPECTED ALLOW' : 'EXPECTED DENY'
  }
  matrix.push(row)
}
state.roleMatrix = matrix
for (const row of matrix) {
  const bad = Object.keys(row).filter((k) => k.endsWith('!'))
  record('5-roles', row.action, bad.length ? 'REVIEW' : 'PASS', bad.length ? bad.map((k) => `${k.slice(0, -1)}: ${row[k]} but got ${row[k.slice(0, -1)]}`).join('; ') : roles.map((r) => `${r}:${row[r].startsWith('denied') ? 'no' : 'yes'}`).join(' '))
}
const anon = await fetch(`${API}/customers`); check('security', 'Unauthenticated request is refused', 401, anon.status)
const forged = await fetch(`${API}/customers`, { headers: { authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4Iiwicm9sZSI6Ik9XTkVSIn0.invalid' } }); check('security', 'Forged token is refused', 401, forged.status)

// ---------- remaining edge cases (6) ----------
setSection('6-edge')
const delCust = await refused('admin', 'DELETE', `/customers/${C.c2.id}`)
check('6-edge', 'A customer with financial history cannot be deleted', true, delCust.refused, { kind: 'true', evidence: `${delCust.status} ${delCust.code}` })
const delShip = await refused('admin', 'DELETE', `/shipments/${S.s1a.id}`)
check('6-edge', 'A delivered, charged shipment cannot be deleted', true, delShip.refused, { kind: 'true', evidence: `${delShip.status} ${delShip.code}` })
const editShip = await refused('owner', 'PATCH', `/shipments/${S.s1a.id}`, { weightKg: '1' })
check('6-edge', 'A charged shipment’s weight cannot be edited', true, editShip.refused || D((await db.shipment.findUnique({ where: { id: S.s1a.id } })).finalShippingCharge).equals('50'), { kind: 'true', evidence: `${editShip.status} ${editShip.code}` })
check('6-edge', 's1a charge unchanged at 50.00', '50.00', D((await db.shipment.findUnique({ where: { id: S.s1a.id } })).finalShippingCharge).toFixed(2), { kind: 'money' })
const [u1, u2] = await Promise.all([call('turkey1', 'PATCH', `/customers/${C.c5.id}`, { address: 'Address written by Emre' }), call('turkey2', 'PATCH', `/customers/${C.c5.id}`, { address: 'Address written by Selin' })])
const fin5 = await db.customer.findUnique({ where: { id: C.c5.id } })
record('6-edge', 'Two employees edit the same customer at the same time', 'OBSERVATION', `both ${u1.status}/${u2.status}; last write wins ("${fin5.address}") — no edit-conflict warning`)
const bag = `ACC-BAG-${Date.now()}`
const [b1, b2] = await Promise.all([1, 2].map((i) => call('turkey1', 'POST', '/receivings', { customerId: C.c3.id, merchantId: state.merchants.m2.id, goodsTypeId: state.goodsTypes[0].id, goodsCurrencyId: USD, parcels: 1, pieces: 1, weightKg: '1', goodsInvoiceValue: '1.00', description: `ACC scan ${i}`, packageBagNumber: bag })))
const nb = await db.receiving.count({ where: { packageBagNumber: bag } })
check('6-edge', 'Scanning the same barcode twice at the same moment records it once', 1, nb, { evidence: `${b1.status}/${b2.status} ${b2.code ?? b1.code ?? ''}` })
record('6-edge', 'Second simultaneous scan answer', [b1.status, b2.status].includes(500) ? 'OBSERVATION' : 'PASS', `${b1.status}/${b2.status} — ${[b1.status, b2.status].includes(500) ? 'one request ends with a 500 (raw unique violation) instead of DUPLICATE_BAG_NUMBER (known baseline race)' : 'clean refusal'}`)
const deliverUnassigned = await refused('d1', 'PATCH', `/deliveries/${S.s6.deliveryId}/status`, { status: 'DELIVERED' })
check('security', 'A driver cannot deliver a parcel that is not his', true, deliverUnassigned.refused, { kind: 'true', evidence: `${deliverUnassigned.status}` })
const badTrans = await refused('lebanon1', 'PATCH', `/deliveries/${S.s6.deliveryId}/status`, { status: 'DELIVERED' })
check('6-edge', 'READY → DELIVERED (skipping the driver) is refused', true, badTrans.refused, { kind: 'true', evidence: `${badTrans.status} ${badTrans.code}` })
const missing = await refused('lebanon1', 'POST', '/collections', { deliveryId: S.s6.deliveryId, paymentMethod: 'Cash' })
check('6-edge', 'A collection without an amount is refused', true, missing.refused, { kind: 'true', evidence: `${missing.status}` })

// ---------- manual fees (owner decision 25 Nov 2026: customer credit pays eligible manual fees) ----------
setSection('3A-fees')
const doorOf = async (k) => D((await ok('lebanon1', 'GET', `/deliveries/${S[k].deliveryId}`)).depositCredit ?? 0).toFixed(2)
const c3doorBefore = await doorOf('s3')
// c3's deposit (100.00) already pays s3 shipping 21.00 and 79.00 of the 80.80 goods (the driver's second collection
// was refused), so no credit is left. By hand: a 12.00 handling fee stays open; ledger 1.80 + 12.00 = 13.80; s3's
// deposit share does not move to the fee (settled amounts are never reallocated).
expectPost(cust('c3'), 'ADDITIONAL_FEE', '12.00', 0, 'Handling fee charged by Finance')
await ok('finance', 'POST', '/charges', { accountId: cust('c3'), amount: '12.00', type: 'ADDITIONAL_FEE', description: 'ACC handling fee', clientMutationId: uid('fee-c3') })
check('3A-fees', 'c3 ledger after the 12.00 fee: 1.80 + 12.00 = 13.80', '13.80', (await ledgerBalance(cust('c3'))).net.toFixed(2), { kind: 'money' })
// A later deposit on c3 pays the oldest open charges: goods 1.80 first, then the fee 12.00; 6.20 left as credit.
expectPost(cust('c3'), 'ADVANCE', 0, '20.00', 'Second deposit 20.00 on order o3'); expectPost(state.cb.turkey, 'COLLECTION', '20.00', 0, 'Turkey cashbox receives o3 second deposit')
await ok('turkey1', 'POST', `/customer-orders/${state.orders.o3.id}/deposit`, { amount: '20.00', cashboxAccountId: state.cb.turkey, clientMutationId: uid('dep-o3-2') })
check('3A-fees', 'c3 ledger after a 20.00 deposit: 13.80 − 20.00 = −6.20 (credit)', '-6.20', (await ledgerBalance(cust('c3'))).net.toFixed(2), { kind: 'money' })
check('3A-fees', 'The fee takes only unused credit: s3 keeps its deposit share', c3doorBefore, await doorOf('s3'))
// c1 has no credit: a 30.00 fee on shipment s1a (order o1) stays open and shows on the order.
expectPost(cust('c1'), 'ADDITIONAL_FEE', '30.00', 0, 'Re-delivery fee on s1a (order o1)')
await ok('finance', 'POST', '/charges', { accountId: cust('c1'), amount: '30.00', type: 'ADDITIONAL_FEE', referenceType: 'SHIPMENT', referenceId: S.s1a.id, description: 'ACC re-delivery fee', clientMutationId: uid('fee-c1') })
const o1 = await ok('owner', 'GET', `/customer-orders/${state.orders.o1.id}`)
const o1line = (o1.payment?.byCurrency ?? o1.money?.byCurrency ?? [])[0]
note('3A-fees', 'Order o1 after the 30.00 fee on s1a', { paymentStatus: o1.paymentStatus, line: o1line })
check('3A-fees', 'Order o1 counts the fee on its shipment as still owed', true, o1.paymentStatus !== 'PAID', { kind: 'true', evidence: o1.paymentStatus })

// ---------- shipping credit notes (owner decisions 25 Nov 2026) ----------
setSection('CN-credit-notes')
const cnUrl = (k) => `/shipments/${S[k].id}/credit-notes`
const cnList = async (k) => (await ok('owner', 'GET', cnUrl(k))).data
const cbTurkey0 = (await ledgerBalance(state.cb.turkey)).net; const cbLeb0 = (await ledgerBalance(LB)).net
// Who may issue: Admin/Owner only.
for (const role of ['finance', 'turkey1', 'lebanon1', 'd3']) {
  const r = await call(role, 'POST', cnUrl('s5c'), { amount: '11.00', reason: 'Cancelled parcel credit' })
  check('CN', `${role} cannot issue a credit note`, true, r.status === 403, { kind: 'true', evidence: `${r.status} ${r.code ?? ''}` })
}
// s5c (Hiba) was cancelled and its 11.00 was paid at the office (settled by office money). By hand: a full credit note
// of 11.00 → the office money becomes unused customer credit; c5 ledger 0.00 − 11.00 = −11.00. No cashbox movement.
const tooMuch = await call('owner', 'POST', cnUrl('s5c'), { amount: '11.01', reason: 'Cancelled parcel credit' })
check('CN', 'A credit above the shipping charge is refused', '422 CREDIT_EXCEEDS_CHARGE', `${tooMuch.status} ${tooMuch.code ?? ''}`)
expectPost(cust('c5'), 'ADJUSTMENT', 0, '11.00', 'Credit note on cancelled s5c')
const cn5c = await ok('owner', 'POST', cnUrl('s5c'), { amount: '11.00', reason: 'Cancelled by the customer before delivery', clientMutationId: uid('cn-s5c') })
check('CN', 'Credit note number issued', true, /^CN-\d+/.test(cn5c.number), { kind: 'true', evidence: cn5c.number })
const again5c = await call('admin', 'POST', cnUrl('s5c'), { amount: '0.01', reason: 'Second credit on the same parcel' })
check('CN', 'A fully credited parcel cannot be credited again', '422 CREDIT_EXCEEDS_CHARGE', `${again5c.status} ${again5c.code ?? ''}`)
check('CN', 'c5 after the credit note: −11.00 (customer credit)', '-11.00', (await ledgerBalance(cust('c5'))).net.toFixed(2), { kind: 'money' })
// s5a (Hiba) was returned after 11.00 was collected at the door. Partial credit 5.00 (return fee 6.00 kept): nothing was
// owed any more, so the 5.00 is customer credit. Then reversed as a mistake (Admin) and issued again.
expectPost(cust('c5'), 'ADJUSTMENT', 0, '5.00', 'Credit note on returned s5a (return fee kept)')
const cn5a = await ok('admin', 'POST', cnUrl('s5a'), { amount: '5.00', reason: 'Returned parcel, return fee 6.00 kept', clientMutationId: uid('cn-s5a') })
expectPost(cust('c5'), 'ADJUSTMENT', '5.00', 0, 'Reversal of the s5a credit note (entered by mistake)')
const revFin = await call('finance', 'POST', `${cnUrl('s5a')}/${cn5a.id}/reverse`, { reason: 'Entered by mistake' })
check('CN', 'Finance cannot reverse a credit note', 403, revFin.status)
await ok('owner', 'POST', `${cnUrl('s5a')}/${cn5a.id}/reverse`, { reason: 'Entered by mistake, wrong amount' })
const rev2 = await call('owner', 'POST', `${cnUrl('s5a')}/${cn5a.id}/reverse`, { reason: 'Entered by mistake, wrong amount' })
check('CN', 'A credit note cannot be reversed twice', 409, rev2.status, { evidence: rev2.code })
expectPost(cust('c5'), 'ADJUSTMENT', 0, '5.00', 'Credit note on returned s5a issued again')
await ok('owner', 'POST', cnUrl('s5a'), { amount: '5.00', reason: 'Returned parcel, return fee 6.00 kept', clientMutationId: uid('cn-s5a-2') })
check('CN', 'c5 after both credit notes: −16.00', '-16.00', (await ledgerBalance(cust('c5'))).net.toFixed(2), { kind: 'money' })
// Exceptional credit on a delivered, paid parcel (c1 s1a): refused without the exception flag; 10.00 goodwill with it.
const noFlag = await call('owner', 'POST', cnUrl('s1a'), { amount: '10.00', reason: 'Late delivery goodwill' })
check('CN', 'Delivered parcel needs the exceptional flag', '422 CREDIT_NOTE_EXCEPTION_REQUIRED', `${noFlag.status} ${noFlag.code ?? ''}`)
expectPost(cust('c1'), 'ADJUSTMENT', 0, '10.00', 'Exceptional goodwill credit on delivered s1a')
await ok('owner', 'POST', cnUrl('s1a'), { amount: '10.00', reason: 'Late delivery goodwill', exceptional: true, clientMutationId: uid('cn-s1a') })
const inDelivery = await call('owner', 'POST', cnUrl('s6'), { amount: '5.00', reason: 'Not cancelled or returned' })
check('CN', 'A parcel still to deliver cannot be credited', '422 CREDIT_NOTE_NOT_ALLOWED', `${inDelivery.status} ${inDelivery.code ?? ''}`)
check('CN', 'Credit notes move no cash (Turkey cashbox unchanged)', cbTurkey0.toFixed(2), (await ledgerBalance(state.cb.turkey)).net.toFixed(2), { kind: 'money' })
check('CN', 'Credit notes move no cash (Lebanon cashbox unchanged)', cbLeb0.toFixed(2), (await ledgerBalance(LB)).net.toFixed(2), { kind: 'money' })
const pdfRes = await fetch(`${API}/documents/credit-notes/${cn5c.id}/pdf`, { headers: { authorization: `Bearer ${(await login('owner', state.users.owner.email)).token}` } })
const pdfBuf = Buffer.from(await pdfRes.arrayBuffer())
writeFileSync(join(EVIDENCE, `credit-note-${cn5c.number}.pdf`), pdfBuf)
check('CN', 'Credit-note PDF is produced', '%PDF', pdfBuf.subarray(0, 4).toString())
const auditCn = await db.auditLog.findFirst({ where: { entityType: 'CreditNote', entityId: cn5c.id, action: 'CREATE' } })
check('CN', 'Credit note audit record keeps reason and category', 'CANCELLED', auditCn?.afterJson?.category ?? '')
raw.creditNotes = { s5c: await cnList('s5c'), s5a: await cnList('s5a'), s1a: await cnList('s1a') }
// Driver: no automatic compensation on the returned s5a; Admin/Owner exception once (by hand: d3 earnings +2.00).
const d3earn = await db.account.findFirst({ where: { driverId: state.drivers.d3.id, purpose: 'DRIVER_EARNINGS' } })
check('CN', 'Returned s5a earned the driver nothing automatically', 'null', String((await db.delivery.findUnique({ where: { id: S.s5a.deliveryId } })).driverEarningExpenseId))
const compFin = await call('finance', 'POST', `/deliveries/${S.s5a.deliveryId}/driver-compensation`, { amount: '2.00', reason: 'Two delivery attempts' })
check('CN', 'Finance cannot grant driver compensation', 403, compFin.status)
expectPost(d3earn.id, 'DRIVER_EARNING', 0, '2.00', 'Owner-approved compensation for returned s5a')
await ok('owner', 'POST', `/deliveries/${S.s5a.deliveryId}/driver-compensation`, { amount: '2.00', reason: 'Two delivery attempts' })
const comp2 = await call('admin', 'POST', `/deliveries/${S.s5a.deliveryId}/driver-compensation`, { amount: '2.00', reason: 'Two delivery attempts' })
check('CN', 'A delivery is compensated only once', '409 ALREADY_COMPENSATED', `${comp2.status} ${comp2.code ?? ''}`)

writeFileSync(join(EVIDENCE, 'phase05-raw.json'), JSON.stringify(raw, null, 2))
saveState()
saveResults('results-05-invoices-currency-security.json')
await db.$disconnect()
