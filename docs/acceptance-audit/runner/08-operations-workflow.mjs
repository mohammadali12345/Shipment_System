// Phase 08 — operations workflow (3 Dec 2026): transfer fees on payments and deposits (customer-borne and
// company-borne, with reversal), additional goods costs (single and shared cartons, Turkey sees the payment status
// only), collection instructions and the driver card, depot counts and the weight lock after arrival. Every expected
// posting is declared by hand (expectPost) before the action; reconcile.mjs then checks the ledger independently.
import { D, assertIsolated, call, check, db, expectPost, login, ok, saveResults, saveState, setSection, state, uid } from './lib.mjs'

await assertIsolated()
for (const k of Object.keys(state.users)) await login(k, state.users[k].email)
for (const k of Object.keys(state.drivers)) await login(k, state.drivers[k].email)
const C = state.customers; const LB = state.cb.lebanon; const TK = state.cb.turkey; const USD = state.cur.USD
const cust = (k) => C[k].accounts.USD

// ─── Transfer fees on customer payments ──────────────────────────────────────
setSection('8-transfer-fees')
// Customer-borne: credited 100.00, the cashbox receives 97.00, a separate 3.00 "Transfer fee" is charged.
expectPost(cust('c4'), 'PAYMENT', 0, '100.00', 'c4 sends 100.00 by money transfer')
expectPost(LB, 'PAYMENT', '97.00', 0, 'Lebanon cashbox receives 97.00 after the fee')
expectPost(cust('c4'), 'ADDITIONAL_FEE', '3.00', 0, 'Transfer fee charged to c4 (customer bore it)')
const p1 = await ok('finance', 'POST', '/payments', { accountId: cust('c4'), amount: '100.00', paymentMethod: 'Money Transfer', cashboxAccountId: LB, appliesTo: 'SHIPPING', allowCredit: true, transferFee: '3.00', feeBorneBy: 'CUSTOMER', clientMutationId: uid('fee-cust') })
check('8-fee', 'A customer-borne fee is no company expense', 0, await db.expense.count({ where: { sourceType: 'PaymentTransferFee', sourceId: p1.id } }))
// Company-borne: credited 60.00, the cashbox receives 58.00, the company absorbs 2.00 (non-cash expense, no ledger leg).
expectPost(cust('c4'), 'PAYMENT', 0, '60.00', 'c4 sends 60.00; the company bears the fee')
expectPost(LB, 'PAYMENT', '58.00', 0, 'Lebanon cashbox receives 58.00')
const p2 = await ok('finance', 'POST', '/payments', { accountId: cust('c4'), amount: '60.00', paymentMethod: 'Money Transfer', cashboxAccountId: LB, appliesTo: 'SHIPPING', allowCredit: true, transferFee: '2.00', feeBorneBy: 'COMPANY', clientMutationId: uid('fee-co') })
const loss = await db.expense.findFirst({ where: { sourceType: 'PaymentTransferFee', sourceId: p2.id } })
check('8-fee', 'A company-borne fee is a 2.00 non-cash company expense', '2.00 nonCash', `${D(loss?.amount ?? 0).toFixed(2)} ${loss?.nonCash ? 'nonCash' : 'cash'}`)
check('8-fee', 'A company-borne fee charges the customer nothing', 0, await db.ledgerEntry.count({ where: { referenceType: 'MANUAL', referenceId: p2.id, type: 'ADDITIONAL_FEE' } }))
const noBearer = await call('finance', 'POST', '/payments', { accountId: cust('c4'), amount: '10.00', paymentMethod: 'Money Transfer', cashboxAccountId: LB, appliesTo: 'SHIPPING', allowCredit: true, transferFee: '1.00' })
check('8-fee', 'A fee without saying who bore it is refused', '422 FEE_BEARER_REQUIRED', `${noBearer.status} ${noBearer.code ?? ''}`)
const tooBig = await call('finance', 'POST', '/payments', { accountId: cust('c4'), amount: '10.00', paymentMethod: 'Money Transfer', cashboxAccountId: LB, appliesTo: 'SHIPPING', allowCredit: true, transferFee: '10.00', feeBorneBy: 'COMPANY' })
check('8-fee', 'A fee equal to the amount is refused', '422 INVALID_FEE', `${tooBig.status} ${tooBig.code ?? ''}`)
// Reverse the company-borne payment: the legs are mirrored and the company expense is voided.
expectPost(cust('c4'), 'PAYMENT', '60.00', 0, 'Reversal of the 60.00 transfer (bank returned it)')
expectPost(LB, 'PAYMENT', 0, '58.00', 'Reversal of the 58.00 received')
await ok('admin', 'POST', '/reversals', { kind: 'LEDGER_ENTRY', id: p2.id, reason: 'Bank returned the transfer' })
check('8-fee', 'Reversing the payment voids the company fee expense', true, Boolean((await db.expense.findUnique({ where: { id: loss.id } })).reversedAt))

// Deposits with a fee (new order o8 for c4)
const o8 = await ok('turkey1', 'POST', '/customer-orders', { customerId: C.c4.id, description: 'ACC transfer-fee deposit', goodsCurrencyId: USD })
state.orders.o8 = { id: o8.id, number: o8.orderNumber, customer: 'c4' }
expectPost(cust('c4'), 'ADVANCE', 0, '50.00', 'Deposit 50.00 on o8 by money transfer')
expectPost(TK, 'COLLECTION', '48.00', 0, 'Turkey cashbox receives 48.00 after the fee')
expectPost(cust('c4'), 'ADDITIONAL_FEE', '2.00', 0, 'Deposit transfer fee charged to c4')
await ok('turkey1', 'POST', `/customer-orders/${o8.id}/deposit`, { amount: '50.00', cashboxAccountId: TK, transferFee: '2.00', feeBorneBy: 'CUSTOMER', clientMutationId: uid('dep-fee-c') })
expectPost(cust('c4'), 'ADVANCE', 0, '30.00', 'Deposit 30.00 on o8; the company bears the fee')
expectPost(TK, 'COLLECTION', '28.50', 0, 'Turkey cashbox receives 28.50')
await ok('turkey1', 'POST', `/customer-orders/${o8.id}/deposit`, { amount: '30.00', cashboxAccountId: TK, transferFee: '1.50', feeBorneBy: 'COMPANY', clientMutationId: uid('dep-fee-co') })
const depLeg = await db.ledgerEntry.findFirst({ where: { accountId: cust('c4'), referenceType: 'MANUAL', referenceId: o8.id, type: 'ADVANCE', credit: '30.00' } })
const depLoss = await db.expense.findFirst({ where: { sourceType: 'DepositTransferFee', sourceId: depLeg.id } })
check('8-fee', 'The deposit fee the company bore is a 1.50 company expense', '1.50', D(depLoss?.amount ?? 0).toFixed(2))
expectPost(cust('c4'), 'ADVANCE', '30.00', 0, 'Reversal of the 30.00 deposit')
expectPost(TK, 'COLLECTION', 0, '28.50', 'Reversal of the 28.50 received')
await ok('admin', 'POST', '/reversals', { kind: 'ORDER_DEPOSIT', id: depLeg.id, reason: 'Transfer cancelled by the bank' })
check('8-fee', 'Reversing the deposit voids its company fee expense', true, Boolean((await db.expense.findUnique({ where: { id: depLoss.id } })).reversedAt))
check('8-fee', 'The order deposit is back to 50.00', '50.00', D((await db.customerOrder.findUnique({ where: { id: o8.id } })).depositCollected).toFixed(2))

// ─── Additional goods costs ──────────────────────────────────────────────────
setSection('8-goods-costs')
const ids = Object.values(C).map((c) => c.id)
const funded = await db.receiving.findMany({ where: { customerId: { in: ids }, goodsResponsibility: 'COMPANY_ADVANCES', goodsPostedAt: { not: null }, goodsCurrencyId: USD }, include: { lines: true }, orderBy: { receivingNumber: 'asc' } })
const single = funded.find((r) => new Set(r.lines.map((l) => l.customerId)).size <= 1)
if (single) {
  const custKey = Object.keys(C).find((k) => C[k].id === (single.lines[0]?.customerId ?? single.customerId))
  const merchantAcc = await db.account.findFirst({ where: { type: 'MERCHANT', merchantId: single.lines[0]?.merchantId ?? single.merchantId, currencyId: USD } })
  expectPost(cust(custKey), 'GOODS_CHARGE', '25.00', 0, `Extra goods cost on ${single.receivingNumber} charged to ${custKey} (no commission)`, 'GOODS')
  expectPost(merchantAcc.id, 'GOODS_CHARGE', '25.00', 0, `Merchant owed the extra 25.00 on ${single.receivingNumber}`)
  const key = uid('gca')
  const adj = await ok('turkey1', 'POST', `/goods-costs/receiving/${single.id}`, { amount: '25.00', reason: 'Final merchant invoice higher', reference: 'INV-ACC-8', clientMutationId: key })
  await ok('turkey1', 'POST', `/goods-costs/receiving/${single.id}`, { amount: '25.00', reason: 'Final merchant invoice higher', reference: 'INV-ACC-8', clientMutationId: key })
  check('8-gca', 'A double-click records the extra cost once', 1, await db.goodsCostAdjustment.count({ where: { clientMutationId: key } }))
  const noReason = await call('turkey1', 'POST', `/goods-costs/receiving/${single.id}`, { amount: '5.00', reason: '' })
  check('8-gca', 'An extra cost needs a reason', true, noReason.status >= 400)
  const fin = await ok('finance', 'GET', `/customer-money/${C[custKey].id}`)
  const tr = await ok('turkey1', 'GET', `/customer-money/${C[custKey].id}`)
  check('8-gca', 'Finance sees amounts; Turkey sees the payment status only', 'true false', `${fin.amountsVisible} ${tr.amountsVisible}`)
  check('8-gca', 'Turkey\'s view carries no amount', '[]', JSON.stringify(Object.keys(tr.currencies[0] ?? {}).filter((k) => !['currencyId', 'currency', 'status'].includes(k))))
  state.gca = { single: { receivingId: single.id, adjustmentId: adj.id, customer: custKey } }
} else check('8-gca', 'A company-funded single-customer carton exists', 'found', 'none')
const shared = funded.find((r) => new Set(r.lines.map((l) => l.customerId)).size > 1)
if (shared) {
  const noLine = await call('turkey1', 'POST', `/goods-costs/receiving/${shared.id}`, { amount: '7.00', reason: 'Packing surcharge' })
  check('8-gca', 'On a shared carton the line must be chosen (no cross-charging)', '422 LINE_REQUIRED', `${noLine.status} ${noLine.code ?? ''}`)
  const line = shared.lines[shared.lines.length - 1]
  const lineKey = Object.keys(C).find((k) => C[k].id === line.customerId)
  const otherKey = Object.keys(C).find((k) => C[k].id === shared.lines.find((l) => l.customerId !== line.customerId).customerId)
  const merchantAcc = await db.account.findFirst({ where: { type: 'MERCHANT', merchantId: line.merchantId ?? shared.merchantId, currencyId: USD } })
  const otherBefore = (await db.ledgerEntry.findMany({ where: { accountId: cust(otherKey) } })).length
  expectPost(cust(lineKey), 'GOODS_CHARGE', '7.00', 0, `Extra cost on ${shared.receivingNumber}, ${lineKey}'s own line`, 'GOODS')
  expectPost(merchantAcc.id, 'GOODS_CHARGE', '7.00', 0, `Merchant owed 7.00 on ${shared.receivingNumber}`)
  await ok('turkey1', 'POST', `/goods-costs/receiving/${shared.id}`, { amount: '7.00', reason: 'Packing surcharge', receivingLineId: line.id, clientMutationId: uid('gca-shared') })
  check('8-gca', 'The other customer of the shared carton is not charged', otherBefore, (await db.ledgerEntry.findMany({ where: { accountId: cust(otherKey) } })).length)
} else check('8-gca', 'Shared company-funded carton (optional in this data set)', 'skipped', 'skipped')

// ─── Collection instruction and the driver card ─────────────────────────────
setSection('8-collection')
let dl = await db.delivery.findFirst({ where: { customerId: { in: ids }, driverId: { not: null }, deliveryStatus: { in: ['ASSIGNED', 'READY', 'RESCHEDULED'] } } })
if (!dl) {
  // Earlier phases settle every delivery: plan one that is still open for driver d1 (no money moves on assignment).
  const ready = await db.delivery.findFirst({ where: { customerId: { in: ids }, driverId: null, deliveryStatus: 'READY' }, include: { load: true } })
  if (ready?.load && ready.load.status !== 'READY_FOR_DELIVERY') {
    // Finish unloading its load (status steps only, no money moves).
    if (ready.load.status === 'ARRIVED') await ok('lebanon1', 'PATCH', `/loads/${ready.load.id}/status`, { status: 'UNLOADING' })
    await ok('lebanon1', 'PATCH', `/loads/${ready.load.id}/status`, { status: 'READY_FOR_DELIVERY' })
  }
  if (ready) { await ok('lebanon1', 'POST', `/deliveries/${ready.id}/assign-driver`, { driverId: state.drivers.d1.id, reason: 'Audit phase 08' }); dl = await db.delivery.findUnique({ where: { id: ready.id } }) }
}
if (dl) {
  const drvKey = Object.keys(state.drivers).find((k) => state.drivers[k].id === dl.driverId)
  const lebNone = await call('lebanon1', 'PUT', `/deliveries/${dl.id}/collection-instruction`, { instruction: 'NONE_ON_ACCOUNT', reason: 'Trusted customer' })
  check('8-collect', 'Lebanon staff cannot waive the collection (needs customers:override)', true, lebNone.status === 403 || lebNone.status === 422)
  await ok('admin', 'PUT', `/deliveries/${dl.id}/collection-instruction`, { instruction: 'NONE_ON_ACCOUNT', reason: 'Owner approved: stays on account' })
  if (drvKey) {
    const card = await ok(drvKey, 'GET', `/deliveries/${dl.id}`)
    check('8-collect', 'The driver sees one amount: nothing to collect, stays on account', '0.00 NONE_ON_ACCOUNT', `${card.driverCard?.toCollect} ${card.driverCard?.instruction}`)
    const leaked = ['collection', 'officeCredit', 'goodsCost', 'commission', 'driverAmount'].filter((k) => k in card)
    check('8-collect', 'The driver view carries no internal money fields', '[]', JSON.stringify(leaked))
    const drvSet = await call(drvKey, 'PUT', `/deliveries/${dl.id}/collection-instruction`, { instruction: 'FULL' })
    check('8-collect', 'A driver cannot change what is collected', 403, drvSet.status)
  }
  check('8-collect', 'The instruction moved no money', 0, await db.ledgerEntry.count({ where: { referenceType: 'DELIVERY', referenceId: dl.id, createdAt: { gte: new Date(Date.now() - 60_000) } } }))
  await ok('admin', 'PUT', `/deliveries/${dl.id}/collection-instruction`, { instruction: null, reason: 'Back to the default' })
} else check('8-collect', 'An assigned open delivery exists', 'found', 'none')

// ─── Depot counts and the weight lock ───────────────────────────────────────
setSection('8-depot')
const loads = await ok('lebanon1', 'GET', '/depot/loads')
const rows = loads.data ?? loads
let bad = 0
for (const l of rows) {
  const c = l.counts
  if (c.verifiedParcels + c.remainingParcels + c.missingParcels > c.expectedParcels + c.unexpected) bad++
  if (l.verificationState === 'VERIFIED' && (c.remainingParcels > 0 || c.openIssues > 0)) bad++
}
check('8-depot', 'Depot counts never show more verified than expected, and VERIFIED means nothing left or open', 0, bad)
const turkeyDepot = await call('turkey1', 'POST', `/depot/loads/${rows[0]?.id ?? '00000000-0000-0000-0000-000000000000'}/complete`)
check('8-depot', 'Turkey staff cannot complete a depot verification', true, turkeyDepot.status >= 400)
const arrived = await db.shipment.findFirst({ where: { customerId: { in: ids }, load: { arrivalProcessedAt: { not: null } } } })
if (arrived) {
  const w = await call('turkey1', 'POST', `/shipment-weight/${arrived.id}`, { weightKg: String(D(arrived.weightKg).plus(1)), reason: 'Re-weighed' })
  check('8-weight', 'The weight of an arrived shipment cannot be changed (credit note or fee instead)', true, w.status === 409 || w.status === 422)
}

saveState()
saveResults('results-08-operations-workflow.json')
