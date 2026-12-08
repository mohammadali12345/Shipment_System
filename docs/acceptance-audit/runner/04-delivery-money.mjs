// Phase 04 — Lebanon delivery outcomes (Step F), customer accounting (3A), driver accounting (3C), cashboxes (3D).
import { D, assertIsolated, call, check, db, expectPost, ledgerBalance, login, note, ok, r2, record, refused, saveResults, saveState, setSection, state, uid } from './lib.mjs'

await assertIsolated()
for (const k of Object.keys(state.users)) await login(k, state.users[k].email)
for (const k of Object.keys(state.drivers)) await login(k, state.drivers[k].email)
const C = state.customers; const S = state.shp; const DR = state.drivers; const LB = state.cb.lebanon
const cust = (k) => C[k].accounts.USD
const drvAcc = async (k, purpose = 'MAIN') => (await db.account.findFirst({ where: { driverId: DR[k].id, purpose } }))?.id
const dget = (id) => ok('lebanon1', 'GET', `/deliveries/${id}`)
const EARN = '3.00'

// Owner decision 4 Dec 2026: goods of a new load leave the depot only through a handover, so the depot counts the
// cartons and hands them to the assigned driver (operational steps only: no money moves).
const assign = async (keys, driver, as = 'lebanon1') => {
  const res = await ok(as, 'POST', '/deliveries/bulk-assign-driver', { deliveryIds: keys.map((k) => S[k].deliveryId), driverId: DR[driver].id })
  for (const k of keys) {
    const sh = await db.shipment.findUnique({ where: { id: S[k].id } })
    if (!(await db.depotCheck.findUnique({ where: { shipmentId: sh.id } }))) await ok('lebanon1', 'POST', `/depot/shipments/${sh.id}/check`, { receivedParcels: sh.parcels })
  }
  await ok('lebanon1', 'POST', '/depot/handover', { deliveryIds: keys.map((k) => S[k].deliveryId) })
  return res
}
const status = (k, st, extra = {}, as = 'lebanon1') => ok(as, 'PATCH', `/deliveries/${S[k].deliveryId}/status`, { status: st, ...extra })
/** Driver collects at the door; the driver holds the cash until hand-over. */
async function collect(k, driver, amount, { why, cmid } = {}) {
  const d = await dget(S[k].deliveryId)
  const left = D(d.remainingAtDoor)
  const applied = D(amount).lt(left) ? D(amount) : left
  const excess = D(amount).minus(applied)
  if (applied.gt(0)) expectPost(cust(S[k].customer), 'COLLECTION', 0, applied, `Door collection ${k} ${why ?? ''}`, 'SHIPPING')
  if (excess.gt(0)) expectPost(cust(S[k].customer), 'ADVANCE', 0, excess, `Excess at the door on ${k} kept as advance`)
  expectPost(await drvAcc(driver), 'COLLECTION', amount, 0, `${driver} holds cash collected on ${k}`)
  return ok(driver, 'POST', '/collections', { deliveryId: S[k].deliveryId, amount: D(amount).toFixed(2), paymentMethod: 'Cash', clientMutationId: cmid ?? uid(`col-${k}`) })
}
const delivered = async (k, driver) => {
  expectPost(await drvAcc(driver, 'DRIVER_EARNINGS') ?? 'pending-earnings-' + driver, 'DRIVER_EARNING', 0, EARN, `Earning for delivering ${k}`)
  return status(k, 'DELIVERED')
}

// ---------- security on deliveries ----------
setSection('F-security')
const tAssign = await refused('turkey1', 'POST', `/deliveries/${S.s1a.deliveryId}/assign-driver`, { driverId: DR.d1.id })
check('security', 'Turkey staff cannot assign drivers', true, tAssign.refused, { kind: 'true', evidence: `${tAssign.status}` })
const fAssign = await refused('finance', 'POST', `/deliveries/${S.s1a.deliveryId}/assign-driver`, { driverId: DR.d1.id })
record('security', 'Finance assigning a driver', fAssign.refused ? 'PASS' : 'INFO', `status ${fAssign.status}`)

// ---------- Customer c1: three deliveries, one driver, fully delivered and paid ----------
setSection('F-c1-paid-at-door')
await assign(['s1a', 's1c', 's1b'], 'd1')
const d1List = await ok('d1', 'GET', '/deliveries?pageSize=100')
const d1Ids = new Set((d1List.data ?? []).map((d) => d.id))
check('security', 'Driver d1 sees exactly his 3 deliveries', 3, d1Ids.size, { evidence: [...d1Ids].length })
const d2List = await ok('d2', 'GET', '/deliveries?pageSize=100')
check('security', 'Driver d2 sees none of d1’s deliveries', 0, (d2List.data ?? []).filter((d) => d1Ids.has(d.id)).length)
const d2Get = await refused('d2', 'GET', `/deliveries/${S.s1a.deliveryId}`)
check('security', 'Driver d2 cannot open d1’s delivery directly', true, d2Get.refused, { kind: 'true', evidence: `${d2Get.status}` })
const d2Col = await refused('d2', 'POST', '/collections', { deliveryId: S.s1a.deliveryId, amount: '1.00', paymentMethod: 'Cash' })
check('security', 'Driver d2 cannot collect on d1’s delivery', true, d2Col.refused, { kind: 'true', evidence: `${d2Col.status} ${d2Col.code}` })
const drvDeliver = await refused('d1', 'PATCH', `/deliveries/${S.s1a.deliveryId}/status`, { status: 'OUT_FOR_DELIVERY' })
record('F-delivery', 'Driver changing a delivery to Out for delivery himself', drvDeliver.refused ? 'INFO' : 'INFO', `status ${drvDeliver.status} ${drvDeliver.code ?? ''}`)
const drvFin = await refused('d1', 'GET', '/accounts?pageSize=5')
check('security', 'Driver cannot read finance accounts', true, drvFin.refused, { kind: 'true', evidence: `${drvFin.status}` })
for (const k of ['s1a', 's1c', 's1b']) await status(k, 'OUT_FOR_DELIVERY')
await collect('s1a', 'd1', '50.00'); await delivered('s1a', 'd1')
await collect('s1c', 'd1', '15.00'); await delivered('s1c', 'd1')
await collect('s1b', 'd1', '54.00'); await delivered('s1b', 'd1')
for (const k of ['s1a', 's1c', 's1b']) {
  const d = await dget(S[k].deliveryId)
  check('F-delivery', `${k} delivered and PAID, nothing left at door`, 'DELIVERED/PAID/0.00', `${d.deliveryStatus}/${d.paymentStatus}/${D(d.remainingAtDoor).toFixed(2)}`)
}
const overDone = await call('d1', 'POST', '/collections', { deliveryId: S.s1a.deliveryId, amount: '5.00', paymentMethod: 'Cash', clientMutationId: uid('col-after-paid') })
check('F-delivery', 'Collecting again on a fully paid delivery is refused (no accidental double collection)', '409 DELIVERY_ALREADY_PAID', `${overDone.status} ${overDone.code ?? ''}`)
if (overDone.status < 300) { expectPost(cust('c1'), 'ADVANCE', 0, '5.00', 'Collection on a paid delivery kept as advance'); expectPost(await drvAcc('d1'), 'COLLECTION', '5.00', 0, 'd1 holds the extra 5.00') }
check('C-customer', 'c1 balance: 119.00 shipping charged − 119.00 collected + 50.50 own goods in the shared carton − extra advance', overDone.status < 300 ? '45.50' : '50.50', (await ledgerBalance(cust('c1'))).net.toFixed(2), { kind: 'money' })
const relock = await refused('lebanon1', 'PATCH', `/deliveries/${S.s1a.deliveryId}/status`, { status: 'READY' })
check('F-delivery', 'A delivered delivery cannot be reopened', true, relock.refused, { kind: 'true', evidence: `${relock.status} ${relock.code}` })
saveState()

// ---------- Customer c2: three deliveries, ONE office payment, door collections, partial payment ----------
setSection('F-c2-office-payment')
const c2keys = ['s2a', 's2b', 's2c'].sort((a, b) => S[a].deliveryNumber.localeCompare(S[b].deliveryNumber))
note('F-c2', 'c2 deliveries oldest first (by delivery number)', c2keys.map((k) => `${k}=${S[k].deliveryNumber} due ${S[k].expectCharge}`))
const office = D('50.00')
expectPost(cust('c2'), 'PAYMENT', 0, office, 'c2 pays 50.00 for shipping at the Lebanon office', 'SHIPPING'); expectPost(LB, 'PAYMENT', office, 0, 'Lebanon cashbox receives c2 office payment')
await ok('finance', 'POST', '/payments', { accountId: cust('c2'), amount: '50.00', paymentMethod: 'Cash', cashboxAccountId: LB, appliesTo: 'SHIPPING', clientMutationId: uid('pay-c2-ship') })
let pool = office; const expCredit = {}
for (const k of c2keys) { const take = pool.lt(S[k].expectCharge) ? pool : D(S[k].expectCharge); expCredit[k] = take; pool = pool.minus(take) }
let sumCredit = D(0)
for (const k of c2keys) {
  const d = await dget(S[k].deliveryId)
  sumCredit = sumCredit.plus(d.officeCredit)
  check('3A-allocation', `${k}: office credit allocated oldest first = ${expCredit[k].toFixed(2)}`, expCredit[k].toFixed(2), D(d.officeCredit).toFixed(2), { kind: 'money' })
  check('3A-allocation', `${k}: left at door = due − credit`, D(S[k].expectCharge).minus(expCredit[k]).toFixed(2), D(d.remainingAtDoor).toFixed(2), { kind: 'money' })
}
check('3A-allocation', 'The 50.00 office payment is counted exactly once across the three deliveries', '50.00', sumCredit.toFixed(2), { kind: 'money' })
// Same answer when asked again (deterministic)
const again = await Promise.all(c2keys.map((k) => dget(S[k].deliveryId)))
check('3A-allocation', 'Allocation is the same on a second read', c2keys.map((k) => expCredit[k].toFixed(2)).join(','), again.map((d) => D(d.officeCredit).toFixed(2)).join(','))
// Goods payment at the office must NOT reduce the shipping left at the door.
expectPost(cust('c2'), 'PAYMENT', 0, '300.00', 'c2 pays 300.00 towards goods', 'GOODS'); expectPost(LB, 'PAYMENT', '300.00', 0, 'Lebanon cashbox receives c2 goods payment')
await ok('finance', 'POST', '/payments', { accountId: cust('c2'), amount: '300.00', paymentMethod: 'Cash', cashboxAccountId: LB, appliesTo: 'GOODS', clientMutationId: uid('pay-c2-goods') })
const afterGoods = await Promise.all(c2keys.map((k) => dget(S[k].deliveryId)))
check('3A-allocation', 'A goods payment does not change what is left at the door', c2keys.map((k) => expCredit[k].toFixed(2)).join(','), afterGoods.map((d) => D(d.officeCredit).toFixed(2)).join(','))
// Door: d2 delivers all three; the last one is only partly paid.
await assign(c2keys, 'd2')
for (const k of c2keys) await status(k, 'OUT_FOR_DELIVERY')
const [k1, k2, k3] = c2keys
const left = Object.fromEntries(c2keys.map((k, i) => [k, D(afterGoods[i].remainingAtDoor)]))
const tooMuch = left[k1].plus(1000)
if (left[k1].gt(0)) await collect(k1, 'd2', left[k1].toFixed(2))
await delivered(k1, 'd2')
if (left[k2].gt(0)) await collect(k2, 'd2', left[k2].toFixed(2))
await delivered(k2, 'd2')
const partial = r2(left[k3].div(2))
await collect(k3, 'd2', partial.toFixed(2), { why: '(partial)' }); await delivered(k3, 'd2')
const d3 = await dget(S[k3].deliveryId)
check('F-delivery', `${k3} delivered with partial payment → PARTIAL`, 'PARTIAL', d3.paymentStatus)
check('F-delivery', `${k3} still owes ${left[k3].minus(partial).toFixed(2)} at the door`, left[k3].minus(partial).toFixed(2), D(d3.remainingAtDoor).toFixed(2), { kind: 'money' })
state.c2PartialLeft = left[k3].minus(partial).toFixed(2)
saveState()

// ---------- Customer c3: pays before release; order deposit (the open deposits/advances rule) ----------
setSection('F-c3-before-release')
const blocked = await refused('lebanon1', 'POST', '/deliveries/bulk-assign-driver', { deliveryIds: [S.s3.deliveryId], driverId: DR.d3.id })
check('3A-release', 'Pay-before-release customer: release refused while unpaid', 409, blocked.status, { evidence: blocked.code })
// Order deposit of 100.00 at the Turkey office
expectPost(cust('c3'), 'ADVANCE', 0, '100.00', 'Deposit 100.00 on order o3'); expectPost(state.cb.turkey, 'COLLECTION', '100.00', 0, 'Turkey cashbox receives o3 deposit')
const depCm = uid('dep-o3')
await ok('turkey1', 'POST', `/customer-orders/${state.orders.o3.id}/deposit`, { amount: '100.00', cashboxAccountId: state.cb.turkey, clientMutationId: depCm })
const depReplay = await call('turkey1', 'POST', `/customer-orders/${state.orders.o3.id}/deposit`, { amount: '100.00', cashboxAccountId: state.cb.turkey, clientMutationId: depCm })
check('3A-deposit', 'Retrying the same deposit does not record it twice', 1, await db.ledgerEntry.count({ where: { accountId: cust('c3'), type: 'ADVANCE' } }), { evidence: `replay ${depReplay.status}` })
// Approved deposit rules (25 Nov): the deposit pays order o3's own charges first (shipping 21.00 on s3), and the rest
// (79.00) pays c3's other open charges oldest first: the goods c3 owes from the shared carton (80.80) → 1.80 left.
// Expected by hand: door 0.00, release allowed, invoice remaining 0.00, order o3 PAID, ledger 21 + 80.80 − 100 = 1.80.
const ws3 = await dget(S.s3.deliveryId)
check('3A-deposit', 'Deposit pays its own order first: s3 shipping covered by the deposit', '21.00', D(ws3.depositCredit ?? 0).toFixed(2), { kind: 'money' })
check('3A-deposit', 'Nothing is left to collect at the door for s3', '0.00', D(ws3.remainingAtDoor).toFixed(2), { kind: 'money' })
check('3A-deposit', 'c3 ledger after the deposit: 21.00 + 80.80 − 100.00 = 1.80', '1.80', (await ledgerBalance(cust('c3'))).net.toFixed(2), { kind: 'money' })
const inv3 = await ok('owner', 'POST', '/invoices/preview', { customerId: C.c3.id, shipmentIds: [S.s3.id] })
check('3A-deposit', 'Invoice for s3: paid from deposit 21.00, remaining 0.00', '21.00/0.00', `${inv3.totals.paidDeposit}/${inv3.totals.remaining}`)
const o3pay = (await ok('owner', 'GET', `/customer-orders/${state.orders.o3.id}`))
check('3A-deposit', 'Order o3 is PAID by its deposit', 'PAID', o3pay.paymentStatus)
state.depositRule = { ledgerBalance: (await ledgerBalance(cust('c3'))).net.toFixed(2), doorDue: D(ws3.remainingAtDoor).toFixed(2), depositCredit: D(ws3.depositCredit ?? 0).toFixed(2), invoice: inv3.totals, orderStatus: o3pay.paymentStatus }
note('3A-deposit-rule', 'c3 after deposit 100 (rules approved 25 Nov)', state.depositRule)
await assign(['s3'], 'd3')
await status('s3', 'OUT_FOR_DELIVERY')
const d3s = await dget(S.s3.deliveryId)
check('3A-release', 'Pay-before-release customer whose deposit covers the shipping: released, nothing left at the door', '0.00', D(d3s.remainingAtDoor).toFixed(2), { kind: 'money' })
const dbl = await call('d3', 'POST', '/collections', { deliveryId: S.s3.deliveryId, amount: S.s3.expectCharge, paymentMethod: 'Cash', clientMutationId: uid('col-s3-double') })
check('3A-release', 'Driver cannot collect again what the deposit already paid', '409 DELIVERY_ALREADY_PAID', `${dbl.status} ${dbl.code ?? ''}`)
if (dbl.status < 300) { expectPost(cust('c3'), 'ADVANCE', 0, S.s3.expectCharge, 'Second collection kept as advance'); expectPost(await drvAcc('d3'), 'COLLECTION', S.s3.expectCharge, 0, 'd3 holds the second collection') }
await delivered('s3', 'd3')
saveState()

// ---------- Customer c4: overpays at the door, collected straight into the Lebanon cashbox ----------
setSection('F-c4-overpay')
await assign(['s4'], 'd3'); await status('s4', 'OUT_FOR_DELIVERY')
expectPost(cust('c4'), 'COLLECTION', 0, '60.00', 'c4 door collection', 'SHIPPING'); expectPost(cust('c4'), 'ADVANCE', 0, '20.00', 'c4 overpaid 20.00 → advance'); expectPost(LB, 'COLLECTION', '80.00', 0, 'Lebanon cashbox receives 80.00 from c4')
const noConfirm = await call('lebanon1', 'POST', '/collections', { deliveryId: S.s4.deliveryId, amount: '80.00', paymentMethod: 'Cash', cashboxAccountId: LB, clientMutationId: uid('col-s4-0') })
check('F-delivery', 'Paying 80.00 for 60.00 without confirming the extra as an advance is refused', '422 COLLECTION_EXCEEDS_DUE', `${noConfirm.status} ${noConfirm.code ?? ''}`)
await ok('lebanon1', 'POST', '/collections', { deliveryId: S.s4.deliveryId, amount: '80.00', paymentMethod: 'Cash', cashboxAccountId: LB, confirmAdvance: true, clientMutationId: uid('col-s4') })
await delivered('s4', 'd3')
const d4 = await dget(S.s4.deliveryId)
check('F-delivery', 's4 overpaid: PAID, collected amount stays 60.00 on the delivery', 'PAID/60.00', `${d4.paymentStatus}/${D(d4.amountCollected).toFixed(2)}`)
check('C-customer', 'c4: 303.00 goods + 60.00 shipping − 60.00 − 20.00 advance = 283.00', '283.00', (await ledgerBalance(cust('c4'))).net.toFixed(2), { kind: 'money' })

// ---------- Customer c5: failed, postponed, cancelled, returned ----------
setSection('F-c5-exceptions')
await assign(['s5a', 's5b'], 'd3')
await status('s5a', 'OUT_FOR_DELIVERY')
const noReason = await refused('lebanon1', 'PATCH', `/deliveries/${S.s5a.deliveryId}/status`, { status: 'FAILED' })
check('F-delivery', 'Failed without a reason is refused', true, noReason.refused, { kind: 'true', evidence: `${noReason.status} ${noReason.code}` })
await status('s5a', 'FAILED', { reason: 'Customer not answering the phone' })
const cAfterFail = await refused('d3', 'POST', '/collections', { deliveryId: S.s5a.deliveryId, amount: '11.00', paymentMethod: 'Cash' })
record('F-delivery', 'Collecting on a FAILED delivery', 'INFO', `status ${cAfterFail.status} ${cAfterFail.code ?? ''}`)
if (cAfterFail.status < 300) { expectPost(cust('c5'), 'COLLECTION', 0, '11.00', 'collection on failed', 'SHIPPING'); expectPost(await drvAcc('d3'), 'COLLECTION', '11.00', 0, 'd3 holds') }
await status('s5a', 'RETURNED', { reason: 'Returned to the depot after 2 failed attempts' })
await status('s5b', 'OUT_FOR_DELIVERY')
await status('s5b', 'DELAYED', { reason: 'Road closed' })
const noDate = await refused('lebanon1', 'PATCH', `/deliveries/${S.s5b.deliveryId}/status`, { status: 'RESCHEDULED', reason: 'Customer asked for Friday' })
check('F-delivery', 'Rescheduling without a date is refused', true, noDate.refused, { kind: 'true', evidence: `${noDate.status} ${noDate.code}` })
const fri = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
await status('s5b', 'RESCHEDULED', { reason: 'Customer asked for Friday', rescheduledFor: fri })
await status('s5b', 'OUT_FOR_DELIVERY')
await collect('s5b', 'd3', '11.00'); await delivered('s5b', 'd3')
await status('s5c', 'CANCELLED', { reason: 'Customer cancelled the parcel' })
const colCancel = await refused('lebanon1', 'POST', '/collections', { deliveryId: S.s5c.deliveryId, amount: '11.00', paymentMethod: 'Cash', cashboxAccountId: LB })
check('F-delivery', 'Collecting on a CANCELLED delivery is refused', true, colCancel.refused, { kind: 'true', evidence: `${colCancel.status} ${colCancel.code}` })
const colRet = await refused('lebanon1', 'POST', '/collections', { deliveryId: S.s5a.deliveryId, amount: '11.00', paymentMethod: 'Cash', cashboxAccountId: LB })
check('F-delivery', 'Collecting on a RETURNED delivery is refused', true, colRet.refused, { kind: 'true', evidence: `${colRet.status} ${colRet.code}` })
const bal5 = (await ledgerBalance(cust('c5'))).net
record('DECISION', 'Shipping charge of cancelled / returned parcels stays on the customer', 'OBSERVATION', `c5 balance ${bal5.toFixed(2)} = 33.00 charged − 11.00 paid; the 22.00 for the cancelled and returned parcels has no credit-note path`)
// Exact-balance payment and its retry (network timeout after success)
const cm5 = uid('pay-c5')
expectPost(cust('c5'), 'PAYMENT', 0, bal5, 'c5 settles the full balance at the office', 'SHIPPING'); expectPost(LB, 'PAYMENT', bal5, 0, 'Lebanon cashbox receives c5 settlement')
await ok('finance', 'POST', '/payments', { accountId: cust('c5'), amount: bal5.toFixed(2), paymentMethod: 'Cash', cashboxAccountId: LB, appliesTo: 'SHIPPING', clientMutationId: cm5 })
const retry5 = await call('finance', 'POST', '/payments', { accountId: cust('c5'), amount: bal5.toFixed(2), paymentMethod: 'Cash', cashboxAccountId: LB, appliesTo: 'SHIPPING', clientMutationId: cm5 })
check('6-idempotency', 'Retrying a successful payment after a timeout returns success, not an error', true, retry5.status < 300, { kind: 'true', evidence: `${retry5.status} ${retry5.code ?? ''}` })
check('6-idempotency', 'The retried payment is recorded once', 1, await db.ledgerEntry.count({ where: { accountId: cust('c5'), type: 'PAYMENT' } }))
saveState()

// ---------- double-click / concurrency on customer payments ----------
setSection('6-concurrency')
const same = uid('pay-c4-dbl')
const [p1, p2] = await Promise.all([1, 2].map(() => call('finance', 'POST', '/payments', { accountId: cust('c4'), amount: '10.00', paymentMethod: 'Cash', cashboxAccountId: LB, appliesTo: 'GOODS', clientMutationId: same })))
const nSame = await db.ledgerEntry.count({ where: { clientMutationId: same } })
check('6-concurrency', 'Double-click with the same request id records one payment', 1, nSame, { evidence: `${p1.status}/${p2.status}` })
if (nSame >= 1) { expectPost(cust('c4'), 'PAYMENT', 0, '10.00', 'c4 goods payment 10.00 (double click, one kept)', 'GOODS'); expectPost(LB, 'PAYMENT', '10.00', 0, 'Lebanon cashbox +10.00') }
if (nSame > 1) { expectPost(cust('c4'), 'PAYMENT', 0, '10.00', 'DUPLICATE', 'GOODS'); expectPost(LB, 'PAYMENT', '10.00', 0, 'DUPLICATE') }
// Two different clerks collect at the same time on c2's partly paid delivery: only what is owed may be applied.
const k3left = D(state.c2PartialLeft)
const [x1, x2] = await Promise.all(['lebanon1', 'lebanon2'].map((u) => call(u, 'POST', '/collections', { deliveryId: S[k3].deliveryId, amount: k3left.toFixed(2), paymentMethod: 'Cash', cashboxAccountId: LB, clientMutationId: uid(`col-race-${u}`) })))
note('6-concurrency', 'Simultaneous collections on the same delivery', { a: x1.status, b: x2.status })
const after = await db.delivery.findUnique({ where: { id: S[k3].deliveryId } })
check('6-concurrency', 'Two simultaneous collections never apply more than the amount due', true, D(after.amountCollected).plus(0).lte(D(after.amountDue)), { kind: 'true', evidence: `collected ${after.amountCollected} due ${after.amountDue}` })
const okCount = [x1, x2].filter((x) => x.status < 300).length
check('6-concurrency', 'Two clerks collecting the same remainder: the second is refused as already paid', '1 DELIVERY_ALREADY_PAID', `${okCount} ${[x1, x2].find((x) => x.status >= 300)?.code ?? ''}`)
expectPost(cust('c2'), 'COLLECTION', 0, k3left, 'race: remainder of c2 partial delivery', 'SHIPPING')
if (okCount === 2) expectPost(cust('c2'), 'ADVANCE', 0, k3left, 'race: second collection becomes advance')
state.c2RaceAdvance = okCount === 2 ? k3left.toFixed(2) : '0.00'
expectPost(LB, 'COLLECTION', k3left.times(okCount), 0, `race: Lebanon cashbox receives ${okCount} collection(s)`)
saveState()

// ---------- Driver accounting ----------
setSection('3C-drivers')
const held1 = (await ok('finance', 'GET', `/drivers/${DR.d1.id}/money`))
note('3C', 'd1 money before hand-over', held1)
const expHeld1 = D('119.00').plus(overDone.status < 300 ? '5.00' : 0)
check('3C-driver', 'd1 holds exactly what he collected', expHeld1.toFixed(2), D(held1.cashHeld).toFixed(2), { kind: 'money' })
check('3C-driver', 'd1 earned 3 × 3.00', '9.00', D(held1.earningsOwed).toFixed(2), { kind: 'money' })
// Hand-over with earnings kept and a 5.00 shortage
const recv = expHeld1.minus(9).minus(5)
const main1 = await drvAcc('d1'); const earn1 = await drvAcc('d1', 'DRIVER_EARNINGS')
const noReasonSh = await refused('lebanon1', 'POST', '/handovers', { driverId: DR.d1.id, cashboxAccountId: LB, amountReceived: recv.toFixed(2), earningsApplied: '9.00', shortage: '5.00' })
check('3C-driver', 'A shortage without a reason is refused', true, noReasonSh.refused, { kind: 'true', evidence: `${noReasonSh.status} ${noReasonSh.code}` })
expectPost(main1, 'HANDOVER', 0, recv, 'd1 hands over cash'); expectPost(LB, 'HANDOVER', recv, 0, 'Lebanon cashbox receives d1 cash')
expectPost(main1, 'HANDOVER', 0, '9.00', 'd1 keeps his earnings'); expectPost(earn1, 'DRIVER_EARNING', '9.00', 0, 'd1 earnings paid by keeping cash')
const short1 = await drvAcc('d1', 'DRIVER_SHORTAGE')
expectPost(main1, 'HANDOVER', 0, '5.00', 'd1 shortage taken off his cash'); expectPost(short1 ?? 'pending-shortage-d1', 'SHORTAGE', '5.00', 0, 'd1 owes a 5.00 shortage')
const lebNet = await refused('lebanon1', 'POST', '/handovers', { driverId: DR.d1.id, cashboxAccountId: LB, amountReceived: recv.toFixed(2), earningsApplied: '9.00', shortage: '5.00', shortageReason: 'x short', deductionReason: 'x' })
check('security', 'Lebanon staff cannot net earnings/advances out of a hand-over', true, lebNet.refused, { kind: 'true', evidence: `${lebNet.status} ${lebNet.code}` })
const finNet = await refused('finance', 'POST', '/handovers', { driverId: DR.d1.id, cashboxAccountId: LB, amountReceived: recv.toFixed(2), earningsApplied: '9.00', shortage: '5.00', shortageReason: 'x short', deductionReason: 'x' })
record('security', 'Finance netting earnings/shortage out of a hand-over', 'INFO', `status ${finNet.status} (handovers:net is Owner/Admin only)`)
const ho1 = await ok('owner', 'POST', '/handovers', { driverId: DR.d1.id, cashboxAccountId: LB, amountReceived: recv.toFixed(2), earningsApplied: '9.00', shortage: '5.00', shortageReason: 'Counted 5.00 less than collected', deductionReason: 'Earnings for 3 deliveries', clientMutationId: uid('ho-d1') })
const dupHo = await refused('lebanon2', 'POST', '/handovers', { driverId: DR.d1.id, cashboxAccountId: LB, clientMutationId: uid('ho-d1-dup') })
check('3C-driver', 'A second hand-over with nothing held is refused', true, dupHo.refused, { kind: 'true', evidence: `${dupHo.status} ${dupHo.code}` })
const m1after = await ok('finance', 'GET', `/drivers/${DR.d1.id}/money`)
check('3C-driver', 'd1 after hand-over: holds 0.00, owes 5.00 shortage, earnings 0.00', '0.00/5.00/0.00', `${D(m1after.cashHeld).toFixed(2)}/${D(m1after.shortage).toFixed(2)}/${D(m1after.earningsOwed).toFixed(2)}`)
// d2: full hand-over, then an Admin reversal, then done again
const held2 = D((await ok('finance', 'GET', `/drivers/${DR.d2.id}/money`)).cashHeld)
const main2 = await drvAcc('d2')
expectPost(main2, 'HANDOVER', 0, held2, 'd2 hands over all cash'); expectPost(LB, 'HANDOVER', held2, 0, 'Lebanon cashbox receives d2 cash')
const ho2 = await ok('lebanon2', 'POST', '/handovers', { driverId: DR.d2.id, cashboxAccountId: LB, clientMutationId: uid('ho-d2') })
const hoId = ho2.id ?? ho2.handover?.id
expectPost(main2, 'HANDOVER', held2, 0, 'Reversal of d2 hand-over'); expectPost(LB, 'HANDOVER', 0, held2, 'Reversal takes the cash back out of the cashbox')
const revHo = await call('admin', 'POST', '/reversals', { kind: 'HANDOVER', id: hoId, reason: 'Counted on the wrong cashbox' })
check('C-reversal', 'Admin can reverse a hand-over with a reason', true, revHo.status < 300, { kind: 'true', evidence: `${revHo.status} ${revHo.code ?? ''}` })
check('3C-driver', 'After the reversal d2 holds the cash again', held2.toFixed(2), D((await ok('finance', 'GET', `/drivers/${DR.d2.id}/money`)).cashHeld).toFixed(2), { kind: 'money' })
expectPost(main2, 'HANDOVER', 0, held2, 'd2 hands over again'); expectPost(LB, 'HANDOVER', held2, 0, 'Lebanon cashbox receives d2 cash again')
await ok('lebanon2', 'POST', '/handovers', { driverId: DR.d2.id, cashboxAccountId: LB, clientMutationId: uid('ho-d2b') })
// d3: advance from finance, partial repayment, then hand-over keeping part as advance repayment
const adv3 = await drvAcc('d3', 'DRIVER_ADVANCE')
expectPost(adv3 ?? 'pending-adv-d3', 'ADVANCE', '20.00', 0, 'd3 receives a 20.00 advance'); expectPost(LB, 'ADVANCE', 0, '20.00', 'Lebanon cashbox pays d3 advance')
await ok('finance', 'POST', `/drivers/${DR.d3.id}/advances`, { cashboxAccountId: LB, amount: '20.00', description: 'Fuel advance', clientMutationId: uid('adv-d3') })
const adv3id = await drvAcc('d3', 'DRIVER_ADVANCE')
expectPost(adv3id, 'REPAYMENT', 0, '5.00', 'd3 repays 5.00 in cash'); expectPost(LB, 'REPAYMENT', '5.00', 0, 'Lebanon cashbox receives d3 repayment')
await ok('finance', 'POST', `/drivers/${DR.d3.id}/advance-repayments`, { cashboxAccountId: LB, amount: '5.00', clientMutationId: uid('rep-d3') })
const overRep = await refused('finance', 'POST', `/drivers/${DR.d3.id}/advance-repayments`, { cashboxAccountId: LB, amount: '50.00' })
check('3C-driver', 'Repaying more advance than owed is refused', true, overRep.refused, { kind: 'true', evidence: `${overRep.status} ${overRep.code}` })
const m3 = await ok('finance', 'GET', `/drivers/${DR.d3.id}/money`)
const held3 = D(m3.cashHeld); const main3 = await drvAcc('d3'); const earn3 = await drvAcc('d3', 'DRIVER_EARNINGS')
note('3C', 'd3 money before hand-over', m3)
const advApplied = D('10.00'); const earnApplied = D(m3.earningsOwed)
// Finance review 8 Dec 2026: keeping cash back "as advance repayment" lost the money twice; it is now refused.
const advKeep = await refused('owner', 'POST', '/handovers', { driverId: DR.d3.id, cashboxAccountId: LB, amountReceived: held3.minus(advApplied).minus(earnApplied).toFixed(2), earningsApplied: earnApplied.toFixed(2), advanceApplied: advApplied.toFixed(2), deductionReason: 'Earnings and part of the fuel advance' })
check('3C-driver', 'An advance cannot be cleared by keeping cash back at hand-over', 'ADVANCE_NOT_FROM_HANDOVER', advKeep.code)
expectPost(main3, 'HANDOVER', 0, held3.minus(earnApplied), 'd3 hands over cash'); expectPost(LB, 'HANDOVER', held3.minus(earnApplied), 0, 'Lebanon cashbox receives d3 cash')
expectPost(main3, 'HANDOVER', 0, earnApplied, 'd3 keeps his earnings'); expectPost(earn3, 'DRIVER_EARNING', earnApplied, 0, 'd3 earnings settled')
await ok('owner', 'POST', '/handovers', { driverId: DR.d3.id, cashboxAccountId: LB, amountReceived: held3.minus(earnApplied).toFixed(2), earningsApplied: earnApplied.toFixed(2), deductionReason: 'Earnings kept back', clientMutationId: uid('ho-d3') })
expectPost(adv3id, 'REPAYMENT', 0, advApplied, 'd3 repays 10.00 of the advance in cash'); expectPost(LB, 'REPAYMENT', advApplied, 0, 'Lebanon cashbox receives the advance repayment')
await ok('finance', 'POST', `/drivers/${DR.d3.id}/advance-repayments`, { cashboxAccountId: LB, amount: advApplied.toFixed(2), clientMutationId: uid('rep-d3b') })
const m3b = await ok('finance', 'GET', `/drivers/${DR.d3.id}/money`)
check('3C-driver', 'd3 after hand-over: holds 0.00, advance left 5.00, earnings 0.00', '0.00/5.00/0.00', `${D(m3b.cashHeld).toFixed(2)}/${D(m3b.advanceOutstanding).toFixed(2)}/${D(m3b.earningsOwed).toFixed(2)}`)
// Shortage repayment: is there a way?
record('3C-driver', 'Driver repays a shortage', 'UNSUPPORTED', 'No endpoint settles DRIVER_SHORTAGE (only transfers could move it); decision #6')
saveState()

// ---------- Cashbox lifecycle: expense, transfer, counts ----------
setSection('3D-cashbox')
expectPost(LB, 'EXPENSE', 0, '15.00', 'Lebanon office expense 15.00 (fuel)')
const exp = await call('finance', 'POST', '/expenses', { amount: '15.00', description: 'ACC fuel for van', category: 'DRIVER_COST', office: 'LEBANON', currencyId: state.cur.USD, cashboxAccountId: LB, expenseDate: new Date().toISOString().slice(0, 10), paymentMethod: 'Cash', clientMutationId: uid('exp') })
if (exp.status >= 300) { state.expected.pop(); record('3D-cashbox', 'Expense from Lebanon cashbox', 'INFO', `status ${exp.status} ${exp.code} ${JSON.stringify(exp.body).slice(0, 200)}`) }
expectPost(LB, 'TRANSFER', 0, '100.00', 'Lebanon → Turkey transfer 100.00'); expectPost(state.cb.turkey, 'TRANSFER', '98.00', 0, 'Turkey receives 98.00 (2.00 fee)')
const tr = await call('finance', 'POST', '/transfers', { fromAccountId: LB, toAccountId: state.cb.turkey, amount: '100.00', feeAmount: '2.00', feeDescription: 'Money transfer fee', clientMutationId: uid('tr') })
if (tr.status >= 300) { state.expected.splice(-2, 2); record('3D-cashbox', 'Transfer between cashboxes', 'INFO', `status ${tr.status} ${tr.code}`) }
const tooBig = await refused('finance', 'POST', '/transfers', { fromAccountId: state.cb.turkey, toAccountId: LB, amount: '999999.00' })
check('3D-cashbox', 'A transfer larger than the cash in the box is refused', true, tooBig.refused, { kind: 'true', evidence: `${tooBig.status} ${tooBig.code}` })
// Simultaneous withdrawals that together exceed the cash
const tb = (await ledgerBalance(state.cb.turkey)).net
const half = r2(tb.div(2).plus(1))
const race = await Promise.all([1, 2].map((i) => call('admin', 'POST', '/cash/movements', { kind: 'OWNER_WITHDRAWAL', accountId: state.cb.turkey, amount: half.toFixed(2), person: 'Acc Owner', reason: `Race withdrawal ${i}`, clientMutationId: uid(`wd-${i}`) })))
const wOk = race.filter((r) => r.status < 300).length
note('6-concurrency', 'Two simultaneous withdrawals each just over half the Turkey cash', { cash: tb.toFixed(2), each: half.toFixed(2), statuses: race.map((r) => `${r.status} ${r.code ?? ''}`) })
check('6-concurrency', 'Simultaneous withdrawals cannot take the cashbox below zero', 1, wOk)
for (let i = 0; i < wOk; i++) expectPost(state.cb.turkey, 'CAPITAL_OUT', 0, half, 'Owner withdrawal (race winner)')
check('3D-cashbox', 'Turkey cashbox never negative', true, (await ledgerBalance(state.cb.turkey)).net.gte(0), { kind: 'true', evidence: (await ledgerBalance(state.cb.turkey)).net.toFixed(2) })
// Cash count with a shortage: finance counts, finance cannot approve own count, owner approves
const sys = (await ledgerBalance(LB)).net
const cc = await ok('finance', 'POST', '/cash/counts', { accountId: LB, countedAmount: sys.minus(2).toFixed(2), explanation: 'Two dollars missing at closing', clientMutationId: uid('cc1') })
const ccId = cc.id ?? cc.count?.id
const self = await refused('finance', 'POST', `/cash/counts/${ccId}/decision`, { decision: 'APPROVE', note: 'ok' })
check('3D-cashbox', 'The person who counted cannot approve his own count', true, self.refused, { kind: 'true', evidence: `${self.status} ${self.code}` })
expectPost(LB, 'ADJUSTMENT', 0, '2.00', 'Approved cash count shortage 2.00')
const ownAppr = await refused('owner', 'POST', `/cash/counts/${ccId}/decision`, { decision: 'APPROVE', note: 'Accepted' })
record('security', 'Owner approving a cash count', 'INFO', `status ${ownAppr.status} (finance:approve is not in the Owner role by default)`)
await ok('admin', 'POST', `/cash/counts/${ccId}/decision`, { decision: 'APPROVE', note: 'Accepted' })
check('3D-cashbox', 'Approved count: book balance now equals counted cash', sys.minus(2).toFixed(2), (await ledgerBalance(LB)).net.toFixed(2), { kind: 'money' })
const sys2 = (await ledgerBalance(LB)).net
const cc2 = await ok('finance', 'POST', '/cash/counts', { accountId: LB, countedAmount: sys2.plus(7).toFixed(2), explanation: 'Seven dollars extra?', clientMutationId: uid('cc2') })
await ok('admin', 'POST', `/cash/counts/${cc2.id ?? cc2.count?.id}/decision`, { decision: 'REJECT', note: 'Recount' })
check('3D-cashbox', 'A rejected count does not change the ledger', sys2.toFixed(2), (await ledgerBalance(LB)).net.toFixed(2), { kind: 'money' })
const twiceDecide = await refused('admin', 'POST', `/cash/counts/${ccId}/decision`, { decision: 'REJECT', note: 'again' })
check('3D-cashbox', 'A decided count cannot be decided again', true, twiceDecide.refused, { kind: 'true', evidence: `${twiceDecide.status} ${twiceDecide.code}` })
// Stale count: count, then money moves, then approve
const sys3 = (await ledgerBalance(LB)).net
const cc3 = await ok('finance', 'POST', '/cash/counts', { accountId: LB, countedAmount: sys3.minus(1).toFixed(2), explanation: 'One dollar missing', clientMutationId: uid('cc3') })
expectPost(LB, 'CAPITAL_IN', '40.00', 0, 'Company puts 40.00 in after the count')
await ok('admin', 'POST', '/cash/movements', { kind: 'COMPANY_INJECTION', accountId: LB, amount: '40.00', reason: 'Change float after count', clientMutationId: uid('inj-lb') })
const appr3 = await call('admin', 'POST', `/cash/counts/${cc3.id ?? cc3.count?.id}/decision`, { decision: 'APPROVE', note: 'ok' })
const after3 = (await ledgerBalance(LB)).net
note('3D-cashbox', 'Stale count approval', { countedAt: sys3.minus(1).toFixed(2), movedAfter: '40.00', approve: appr3.status, code: appr3.code, balanceAfter: after3.toFixed(2) })
if (appr3.status < 300) { expectPost(LB, 'ADJUSTMENT', 0, '1.00', 'Stale count difference applied'); record('3D-cashbox', 'Approving a count after cash moved', 'OBSERVATION', `applied the stale −1.00; balance ${after3.toFixed(2)} (= counted ${sys3.minus(1).toFixed(2)} + 40.00 moved since). Correct in this case, but the count is not re-checked.`) }
record('3D-cashbox', 'Cashbox closing / reopening / period lock', 'UNSUPPORTED', 'There is no day/period close: a counted cashbox keeps accepting transactions; back-dating is not blocked by a close.')
const sum = await ok('finance', 'GET', '/cash/summary')
state.cashSummary = sum
saveState()
saveResults('results-04-delivery-money.json')
await db.$disconnect()
