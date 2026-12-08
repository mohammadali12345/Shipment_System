// Independent reconciliation: the expected ledger (declared before each action, computed by hand) against the
// ledger table, per account and per entry type, plus balances, per-currency totals, deliveries and cashboxes.
import { writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { D, EVIDENCE, ROOT as ROOT_DIR, assertIsolated, db, state } from './lib.mjs'

await assertIsolated()
const journal = readFileSync(join(EVIDENCE, 'journal.ndjson'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
const auditStart = new Date(journal[0].at)

// Resolve placeholders for driver sub-accounts created lazily.
const resolve = async (id) => {
  const m = /^pending-(earnings|shortage|adv)-(d\d)$/.exec(id)
  if (!m) return id
  const purpose = { earnings: 'DRIVER_EARNINGS', shortage: 'DRIVER_SHORTAGE', adv: 'DRIVER_ADVANCE' }[m[1]]
  return (await db.account.findFirst({ where: { driverId: state.drivers[m[2]].id, purpose } }))?.id ?? id
}
const expected = []
for (const e of state.expected) expected.push({ ...e, accountId: await resolve(e.accountId) })

// Names for every account
const label = {}
for (const [k, c] of Object.entries(state.customers)) for (const [cur, id] of Object.entries(c.accounts)) label[id] = `customer ${k} ${c.name.replace('Acc Customer ', '')} (${cur})`
for (const [k, m] of Object.entries(state.merchants)) { const a = await db.account.findFirst({ where: { merchantId: m.id } }); if (a) label[a.id] = `merchant ${k} ${m.name.replace('Acc Merchant ', '')}` }
for (const [k, d] of Object.entries(state.drivers)) for (const a of await db.account.findMany({ where: { driverId: d.id } })) label[a.id] = `driver ${k} ${a.purpose}`
label[state.cb.turkey] = 'cashbox Turkey (USD)'; label[state.cb.lebanon] = 'cashbox Lebanon (USD)'

const accounts = [...new Set([...expected.map((e) => e.accountId), ...Object.keys(label)])]
const rows = []; const typeRows = []
let unexplained = 0
for (const id of accounts) {
  const all = await db.ledgerEntry.findMany({ where: { accountId: id } })
  const before = all.filter((e) => e.createdAt < auditStart)
  const during = all.filter((e) => e.createdAt >= auditStart)
  const opening = before.reduce((s, e) => s.plus(e.debit).minus(e.credit), D(0))
  const exp = expected.filter((e) => e.accountId === id)
  const expNet = exp.reduce((s, e) => s.plus(e.debit).minus(e.credit), D(0))
  const actNet = during.reduce((s, e) => s.plus(e.debit).minus(e.credit), D(0))
  const diff = actNet.minus(expNet)
  if (!diff.isZero()) unexplained++
  rows.push({ account: label[id] ?? id, opening: opening.toFixed(2), expectedMovement: expNet.toFixed(2), actualMovement: actNet.toFixed(2), expectedBalance: opening.plus(expNet).toFixed(2), actualBalance: opening.plus(actNet).toFixed(2), difference: diff.toFixed(2), entries: during.length, expectedEntries: exp.length })
  // per type
  const types = new Set([...exp.map((e) => e.type), ...during.map((e) => e.type)])
  for (const t of types) {
    const ed = exp.filter((e) => e.type === t).reduce((s, e) => s.plus(e.debit), D(0)); const ec = exp.filter((e) => e.type === t).reduce((s, e) => s.plus(e.credit), D(0))
    const ad = during.filter((e) => e.type === t).reduce((s, e) => s.plus(e.debit), D(0)); const ac = during.filter((e) => e.type === t).reduce((s, e) => s.plus(e.credit), D(0))
    if (!ed.equals(ad) || !ec.equals(ac)) typeRows.push({ account: label[id] ?? id, type: t, expectedDebit: ed.toFixed(2), actualDebit: ad.toFixed(2), expectedCredit: ec.toFixed(2), actualCredit: ac.toFixed(2) })
  }
}

// Precision: no amount with more than 2 decimals anywhere in the audit period
const [prec] = await db.$queryRaw`select count(*)::int n from ledger_entries where created_at >= ${auditStart} and (debit <> round(debit, 2) or credit <> round(credit, 2) or (debit > 0 and credit > 0) or debit < 0 or credit < 0)`
// Currency: every entry's currency equals its account currency
const [curMix] = await db.$queryRaw`select count(*)::int n from ledger_entries l join accounts a on a.id = l.account_id where l.currency_id <> a.currency_id`
// Every reversal mirrors its original exactly
const [revBad] = await db.$queryRaw`select count(*)::int n from ledger_entries r join ledger_entries o on o.id = r.reverses_entry_id where r.debit <> o.credit or r.credit <> o.debit or r.account_id <> o.account_id or r.type <> o.type`

// Deliveries: due, collected, office credit, status — recomputed independently
const dels = []
for (const [k, s] of Object.entries(state.shp)) {
  const d = await db.delivery.findUnique({ where: { id: s.deliveryId } })
  const cols = await db.ledgerEntry.findMany({ where: { referenceType: 'COLLECTION', type: 'COLLECTION', account: { customerId: state.customers[s.customer].id }, referenceId: { in: (await db.collection.findMany({ where: { deliveryId: d.id } })).map((c) => c.id) } } })
  const revs = await db.ledgerEntry.findMany({ where: { reversesEntryId: { in: cols.map((c) => c.id) } } })
  const applied = [...cols, ...revs].reduce((x, e) => x.plus(e.credit).minus(e.debit), D(0))
  dels.push({ shipment: k, delivery: d.deliveryNumber, customer: s.customer, status: d.deliveryStatus, due: D(d.amountDue).toFixed(2), expectedDue: s.expectCharge, collectedOnDelivery: D(d.amountCollected).toFixed(2), collectedPerLedger: applied.toFixed(2), paymentStatus: d.paymentStatus, ok: D(d.amountDue).equals(s.expectCharge) && D(d.amountCollected).equals(applied) })
}

// Totals per currency for audit-period entries, by account type (single-sided ledger: shows flows, not a trial balance)
const totals = await db.$queryRaw`select a.type::text, c.code, sum(l.debit)::text debit, sum(l.credit)::text credit from ledger_entries l join accounts a on a.id = l.account_id join currencies c on c.id = l.currency_id where l.created_at >= ${auditStart} group by 1, 2 order by 1, 2`

// Cash conservation: every cashbox movement is explained by an expected posting
const cashRows = rows.filter((r) => r.account.startsWith('cashbox'))

// Deposits / customer credit (approved rules, 25 Nov): recompute through the application's allocation and check it
// independently against the ledger: (1) credit is conserved — applied + unused = credit in force, never more;
// (2) no charge is covered twice — on every delivery collected + office + deposit ≤ amount due, and on every goods
// item office + deposit ≤ funded + commission.
const creditRows = []
let creditProblems = 0
{
  const { allocateCustomerCredit } = await import(pathToFileURL(join(ROOT_DIR, 'server', 'src', 'services', 'customer', 'customerCredit.ts')).href)
  const custIds = Object.values(state.customers).map((c) => c.id)
  const alloc = await allocateCustomerCredit(db, custIds)
  for (const [k, c] of Object.entries(state.customers)) {
    const accId = c.accounts.USD
    const active = await db.ledgerEntry.findMany({ where: { accountId: accId, type: 'ADVANCE', reversalId: null, reversesEntryId: null } })
    // Credit in force = deposits and overpayments not reversed + office money no delivery / goods item could take.
    const inForce = active.reduce((t, e) => t.plus(e.credit), D(0)).plus(D(alloc.officeLeftover.get(`${c.id}|${state.cur.USD}`) ?? 0)).plus(D(alloc.creditNoteExcess.get(`${c.id}|${state.cur.USD}`) ?? 0))
    const dels = await db.delivery.findMany({ where: { customerId: c.id } })
    let applied = D(0); let over = 0
    for (const dl of dels) {
      const x = alloc.byDelivery.get(dl.id)
      if (!x) continue
      applied = applied.plus(x.deposit)
      if (D(dl.amountCollected).plus(x.office).plus(x.deposit).gt(D(dl.amountDue))) over++
    }
    for (const g of alloc.byGoods.values()) {
      if (g.customerId !== c.id) continue
      applied = applied.plus(g.deposit)
      if (D(g.office).plus(g.deposit).plus(D(g.refunded ?? 0)).gt(D(g.funded).plus(g.commission))) over++
    }
    for (const dl of dels) applied = applied.plus(D(alloc.closedSettled.get(dl.id) ?? 0))
    for (const f of alloc.byFee.values()) {
      if (f.customerId !== c.id) continue
      applied = applied.plus(f.deposit)
      if (D(f.deposit).gt(D(f.amount))) over++
    }
    const unused = D(alloc.unused.get(`${c.id}|${state.cur.USD}`) ?? 0)
    const ok = applied.plus(unused).equals(inForce) && over === 0
    if (!ok) creditProblems++
    creditRows.push({ customer: k, creditInForce: inForce.toFixed(2), applied: applied.toFixed(2), unused: unused.toFixed(2), overCovered: over, ok })
  }
}

// Statements (D11): each customer's statement closing balance must equal the ledger balance.
const statementRows = []
{
  const { getCustomerStatementData } = await import(pathToFileURL(join(ROOT_DIR, 'server', 'src', 'services', 'export', 'exportService.ts')).href)
  for (const [k, c] of Object.entries(state.customers)) {
    const { sections } = await getCustomerStatementData(db, c.id, {})
    const ledger = (await db.ledgerEntry.findMany({ where: { accountId: c.accounts.USD } })).reduce((t, e) => t.plus(e.debit).minus(e.credit), D(0))
    const closing = sections[0]?.closingBalance ?? '0.00'
    statementRows.push({ customer: k, statementClosing: closing, ledger: ledger.toFixed(2), ok: D(closing).equals(ledger) })
  }
}
const statementProblems = statementRows.filter((r) => !r.ok).length

// Orders (owner decision 25 Nov 2026): an order's remaining must equal what is still open on its own charges — door
// amounts of its deliveries, its goods and its fees — after collections, office payments and deposits. Orders holding a
// cancelled / returned delivery are listed separately: that charge is not eligible for credit (credit-note decision).
const orderRows = []
{
  const { allocateCustomerCredit, leftAtDoor } = await import(pathToFileURL(join(ROOT_DIR, 'server', 'src', 'services', 'customer', 'customerCredit.ts')).href)
  const { computeOrderPayments } = await import(pathToFileURL(join(ROOT_DIR, 'server', 'src', 'services', 'operations', 'orderPayment.ts')).href)
  const orders = await db.customerOrder.findMany({ where: { customerId: { in: Object.values(state.customers).map((c) => c.id) } }, select: { id: true, orderNumber: true, customerId: true } })
  const alloc = await allocateCustomerCredit(db, [...new Set(orders.map((o) => o.customerId))])
  const pay = await computeOrderPayments(db, orders.map((o) => o.id))
  for (const o of orders) {
    const ships = await db.shipment.findMany({
      where: { OR: [{ customerOrderId: o.id }, { receiving: { merchantOrder: { customerOrderId: o.id } } }, { receivingLine: { receiving: { merchantOrder: { customerOrderId: o.id } } } }], customerId: o.customerId },
      select: { id: true, delivery: true },
    })
    const closed = ships.filter((x) => x.delivery && ['CANCELLED', 'RETURNED'].includes(x.delivery.deliveryStatus)).length
    let open = D(0)
    for (const x of ships) {
      if (!x.delivery) continue
      if (['CANCELLED', 'RETURNED'].includes(x.delivery.deliveryStatus)) {
        // Still charged (no credit note yet): open = due − collected − office money that settled it.
        open = open.plus(D(x.delivery.amountDue).minus(x.delivery.amountCollected).minus(D(alloc.byDelivery.get(x.delivery.id)?.credited ?? 0)).minus(D(alloc.closedSettled.get(x.delivery.id) ?? 0)))
      } else open = open.plus(leftAtDoor(x.delivery, alloc.byDelivery.get(x.delivery.id)))
    }
    for (const g of alloc.byGoods.values()) if (g.orderId === o.id) open = open.plus(D(g.funded).plus(g.commission).minus(D(g.refunded ?? 0)).minus(g.office).minus(g.deposit))
    for (const f of alloc.byFee.values()) if (f.orderId === o.id) open = open.plus(D(f.amount).minus(f.deposit))
    const line = pay.get(o.id)?.byCurrency[0]
    const remaining = D(line?.remaining ?? 0)
    orderRows.push({ order: o.orderNumber, remaining: remaining.toFixed(2), openOnCharges: open.toFixed(2), cancelledOrReturned: closed, ok: remaining.equals(open) })
  }
}
const orderProblems = orderRows.filter((r) => r.ok === false).length

// Goods returns (owner decisions 26 Nov 2026), recomputed independently from the return rows and the ledger table:
//  - the approved refund is the funded share (approved × funded / value, D4) and never more than was funded;
//  - the value approved / returned on the same goods never exceeds their value;
//  - every settlement in force has exactly its postings: customer credits = goods + commission (the return's own
//    customer only), and a merchant deduction (that merchant only) or a cashbox cash-in of the goods amount;
//    a company write-off has customer credits only; reversed settlements are fully mirrored;
//  - the status agrees with what is settled; nothing is credited without a settlement (rule 6).
const goodsReturnRows = []
{
  const all = await db.goodsReturn.findMany({ include: { settlements: true } })
  const byBasis = new Map()
  for (const g of all) {
    const k = `${g.receivingId}|${g.receivingLineId ?? ''}`
    const live = g.physicalStatus !== 'CANCELLED' && g.refundStatus !== 'REJECTED'
    const b = byBasis.get(k) ?? { value: D(g.basisValue), funded: D(g.basisFunded), used: D(0), refunded: D(0) }
    if (live) { b.used = b.used.plus(D(g.approvedValue ?? g.returnedValue)); b.refunded = b.refunded.plus(D(g.refundGoods ?? 0)) }
    byBasis.set(k, b)
    const problems = []
    if (g.refundGoods != null) {
      const share = D(g.approvedValue).times(g.basisFunded).div(g.basisValue)
      if (D(g.refundGoods).minus(share).abs().gt('0.01')) problems.push(`refund ${D(g.refundGoods).toFixed(2)} is not the funded share ${share.toFixed(4)}`)
    }
    let settledGoods = D(0)
    for (const st of g.settlements) {
      const es = await db.ledgerEntry.findMany({ where: { referenceType: 'GOODS_RETURN', referenceId: st.id }, include: { account: true } })
      const mirrors = await db.ledgerEntry.findMany({ where: { reversesEntryId: { in: es.map((e) => e.id) } } })
      const custCredit = es.filter((e) => e.account.type === 'CUSTOMER').reduce((t, e) => t.plus(e.credit).minus(e.debit), D(0))
      if (es.some((e) => e.account.type === 'CUSTOMER' && e.account.customerId !== g.customerId)) problems.push(`${st.settlementNumber} credits another customer`)
      if (!custCredit.equals(D(st.goodsAmount).plus(st.commissionAmount))) problems.push(`${st.settlementNumber} customer credit ${custCredit.toFixed(2)} ≠ ${D(st.goodsAmount).plus(st.commissionAmount).toFixed(2)}`)
      const merchantSide = es.filter((e) => e.account.type === 'MERCHANT')
      const cashSide = es.filter((e) => e.account.type === 'INTERNAL')
      if (st.method === 'MERCHANT_DEDUCTION' && !(merchantSide.length === 1 && merchantSide[0].account.merchantId === g.merchantId && D(merchantSide[0].credit).equals(st.goodsAmount) && cashSide.length === 0)) problems.push(`${st.settlementNumber} deduction postings wrong`)
      if (st.method === 'MERCHANT_CASH' && !(cashSide.length === 1 && cashSide[0].accountId === st.cashboxAccountId && D(cashSide[0].debit).equals(st.goodsAmount) && merchantSide.length === 0)) problems.push(`${st.settlementNumber} cash postings wrong`)
      if (st.method === 'COMPANY_WRITE_OFF' && (merchantSide.length || cashSide.length)) problems.push(`${st.settlementNumber} write-off moved merchant or cash`)
      if (st.reversedAt ? mirrors.length !== es.length : mirrors.length !== 0) problems.push(`${st.settlementNumber} reversal mirrors ${mirrors.length}/${es.length}`)
      if (!st.reversedAt) settledGoods = settledGoods.plus(st.goodsAmount)
    }
    if (g.refundGoods == null && g.settlements.length) problems.push('settled without an approved refund')
    if (g.refundGoods != null && settledGoods.gt(g.refundGoods)) problems.push('settled more than the refund')
    const expectStatus = g.refundGoods == null ? null
      : g.closedAt ? null
      : settledGoods.gte(g.refundGoods) && settledGoods.gt(0) ? 'SETTLED' : settledGoods.gt(0) ? 'PARTLY_SETTLED' : 'APPROVED'
    if (expectStatus && g.refundStatus !== expectStatus) problems.push(`status ${g.refundStatus}, expected ${expectStatus}`)
    goodsReturnRows.push({ ret: g.returnNumber, physical: g.physicalStatus, refund: g.refundStatus, approved: g.approvedValue ? D(g.approvedValue).toFixed(2) : '-', refundGoods: g.refundGoods ? D(g.refundGoods).toFixed(2) : '-', settledGoods: settledGoods.toFixed(2), ok: problems.length === 0, problems: problems.join('; ') })
  }
  for (const [k, b] of byBasis) {
    if (b.used.gt(b.value) || b.refunded.gt(b.funded)) goodsReturnRows.push({ ret: `basis ${k}`, ok: false, problems: `returned ${b.used.toFixed(2)} of ${b.value.toFixed(2)}, refunded ${b.refunded.toFixed(2)} of funded ${b.funded.toFixed(2)}` })
  }
  // No customer goods-refund credit exists without a settlement.
  const orphan = await db.ledgerEntry.count({ where: { referenceType: 'GOODS_RETURN', referenceId: { notIn: (await db.goodsReturnSettlement.findMany({ select: { id: true } })).map((x) => x.id) } } })
  if (orphan) goodsReturnRows.push({ ret: 'orphan postings', ok: false, problems: `${orphan} GOODS_RETURN entries without a settlement` })
}
const goodsReturnProblems = goodsReturnRows.filter((r) => !r.ok).length

// Financial completeness (owner decisions 27 Nov 2026), recomputed independently:
//  - every company-loss expense matches its source: a cash-count shortage (= −difference), a driver write-off (= its
//    amount) or a goods-refund write-off (= its goods amount); it is voided exactly when its source was reversed;
//  - every approved count with a shortage has exactly one loss expense; no loss expense posts to the ledger;
//  - every day-close snapshot equals the ledger: opening = balance before the day, closing = opening + in − out, and
//    closing = the counted amount of its count.
// Transfer fee of one payment / deposit, recomputed from its own legs: customer credit − cashbox debit.
async function transferGap(kind, customerLegId) {
  const leg = await db.ledgerEntry.findUnique({ where: { id: customerLegId }, include: { reversedByEntry: true } })
  if (!leg) return null
  if (kind === 'PaymentTransferFee') {
    const cash = await db.ledgerEntry.findMany({ where: { referenceType: 'MANUAL', referenceId: leg.id, type: 'PAYMENT', account: { type: 'INTERNAL' }, reversesEntryId: null } })
    return { cashLegs: cash.length, gap: D(leg.credit).minus(cash.reduce((t, x) => t.plus(x.debit), D(0))), reversed: Boolean(leg.reversedByEntry), feeRef: leg.id, accountId: leg.accountId, occurredAt: leg.occurredAt }
  }
  const same = { referenceType: 'MANUAL', referenceId: leg.referenceId, occurredAt: leg.occurredAt, reversesEntryId: null }
  const cust = await db.ledgerEntry.findMany({ where: { ...same, account: { type: 'CUSTOMER' }, type: { in: ['ADVANCE', 'COLLECTION'] } } })
  const cash = await db.ledgerEntry.findMany({ where: { ...same, account: { type: 'INTERNAL' }, type: 'COLLECTION' } })
  return { cashLegs: cash.length, gap: cust.reduce((t, x) => t.plus(x.credit), D(0)).minus(cash.reduce((t, x) => t.plus(x.debit), D(0))), reversed: Boolean(leg.reversedByEntry), feeRef: leg.referenceId, accountId: leg.accountId, occurredAt: leg.occurredAt }
}

const lossRows = []
{
  const losses = await db.expense.findMany({ where: { nonCash: true } })
  for (const e of losses) {
    const problems = []
    let expected = null; let sourceReversed = false
    if (e.sourceType === 'CashCount') {
      const c = await db.cashCount.findUnique({ where: { id: e.sourceId } })
      expected = c ? D(c.difference).negated() : null
    } else if (e.sourceType === 'DriverShortageAction') {
      const a = await db.driverShortageAction.findUnique({ where: { id: e.sourceId } })
      expected = a ? D(a.amount) : null; sourceReversed = Boolean(a?.reversedAt)
    } else if (e.sourceType === 'GoodsReturnSettlement') {
      const st = await db.goodsReturnSettlement.findUnique({ where: { id: e.sourceId } })
      expected = st ? D(st.goodsAmount) : null; sourceReversed = Boolean(st?.reversedAt)
    } else if (e.sourceType === 'Transfer') {
      // Cashbox-to-cashbox transfer fee (8 Dec 2026): sent − received is the fee; cancelled with the transfer.
      const t = await db.transfer.findUnique({ where: { id: e.sourceId } })
      expected = t ? D(t.feeAmount) : null
      sourceReversed = (await db.ledgerEntry.count({ where: { referenceType: 'TRANSFER', referenceId: e.sourceId, reversalId: { not: null } } })) > 0
    } else if (e.sourceType === 'PaymentTransferFee' || e.sourceType === 'DepositTransferFee') {
      // The fee the company absorbed = what the customer was credited − what reached the cashbox.
      const f = await transferGap(e.sourceType, e.sourceId)
      expected = f ? f.gap : null; sourceReversed = Boolean(f?.reversed)
    }
    if (expected === null) problems.push('source missing')
    else if (!expected.equals(D(e.amount))) problems.push(`amount ${D(e.amount).toFixed(2)} ≠ source ${expected.toFixed(2)}`)
    if (sourceReversed !== Boolean(e.reversedAt)) problems.push(`voided ${Boolean(e.reversedAt)} but source reversed ${sourceReversed}`)
    if (await db.ledgerEntry.count({ where: { referenceType: 'EXPENSE', referenceId: e.id } })) problems.push('loss expense posted to the ledger')
    lossRows.push({ expense: e.expenseNumber, category: e.category, amount: D(e.amount).toFixed(2), ok: problems.length === 0, problems: problems.join('; ') })
  }
  const shortCounts = await db.cashCount.findMany({ where: { status: 'APPROVED', difference: { lt: 0 } } })
  for (const c of shortCounts) {
    const n = losses.filter((e) => e.sourceType === 'CashCount' && e.sourceId === c.id).length
    if (n !== 1) lossRows.push({ expense: `count ${c.countNumber}`, ok: false, problems: `${n} loss expenses for an approved shortage` })
  }
  const closes = await db.cashboxDayClose.findMany()
  for (const cl of closes) {
    const day = cl.businessDate.toISOString().slice(0, 10)
    // Business-day bounds (Asia/Beirut) computed independently of the application.
    const offsetMin = (at) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Beirut', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(at).map((x) => [x.type, x.value])); return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(at.getTime() / 60000) * 60000) / 60000 }
    const startOf = (d) => { const g = Date.parse(`${d}T00:00:00Z`); return new Date(g - offsetMin(new Date(g)) * 60000) }
    const start = startOf(day); const end = startOf(new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10))
    const sum = async (where) => { const a = await db.ledgerEntry.aggregate({ where: { accountId: cl.accountId, ...where }, _sum: { debit: true, credit: true } }); return { in: D(a._sum.debit ?? 0), out: D(a._sum.credit ?? 0) } }
    const before = await sum({ occurredAt: { lt: start } }); const within = await sum({ occurredAt: { gte: start, lt: end } })
    const opening = before.in.minus(before.out); const closing = opening.plus(within.in).minus(within.out)
    const count = await db.cashCount.findUnique({ where: { id: cl.countId } })
    const problems = []
    if (!cl.reopenedAt) {
      if (!opening.equals(D(cl.openingBalance))) problems.push(`opening ${D(cl.openingBalance).toFixed(2)} ≠ ledger ${opening.toFixed(2)}`)
      if (!closing.equals(D(cl.closingBalance))) problems.push(`closing ${D(cl.closingBalance).toFixed(2)} ≠ ledger ${closing.toFixed(2)}`)
    }
    if (!count || !D(count.countedAmount).equals(D(cl.closingBalance))) problems.push('closing ≠ counted amount')
    lossRows.push({ expense: `day close ${day}${cl.reopenedAt ? ' (reopened)' : ''}`, amount: D(cl.closingBalance).toFixed(2), ok: problems.length === 0, problems: problems.join('; ') })
  }
}
const financialProblems = lossRows.filter((r) => !r.ok).length

// Operations workflow (3 Dec 2026), recomputed independently from the rows and the ledger table:
//  - transfer fees: every customer payment / deposit whose cashbox received less than the customer was credited has
//    the gap exactly once — either a customer ADDITIONAL_FEE "Transfer fee" or a company loss expense, never both;
//  - additional goods costs: each one in force has exactly two legs of its amount (its line's customer, as goods, and
//    one of the carton's merchants); a reversed one is fully mirrored; no customer of a shared carton is charged
//    another customer's extra;
//  - door collections: no collection is zero or negative, and no delivery collected more than its amount due.
const opsRows = []
{
  const custLegs = await db.ledgerEntry.findMany({ where: { createdAt: { gte: auditStart }, account: { type: 'CUSTOMER' }, referenceType: 'MANUAL', reversesEntryId: null, credit: { gt: 0 }, OR: [{ type: 'PAYMENT', referenceId: null }, { type: 'ADVANCE', referenceId: { not: null } }] } })
  const seenDeposit = new Set()
  for (const leg of custLegs) {
    const kind = leg.type === 'PAYMENT' ? 'PaymentTransferFee' : 'DepositTransferFee'
    if (kind === 'DepositTransferFee') { const k = `${leg.referenceId}|${leg.occurredAt.toISOString()}`; if (seenDeposit.has(k)) continue; seenDeposit.add(k) }
    const f = await transferGap(kind, leg.id)
    if (!f || f.cashLegs === 0 || f.gap.isZero()) continue // credited without a cashbox (e.g. by bank) or no fee
    const fees = await db.ledgerEntry.findMany({ where: { accountId: f.accountId, type: 'ADDITIONAL_FEE', referenceType: 'MANUAL', referenceId: f.feeRef, ...(kind === 'DepositTransferFee' ? { occurredAt: f.occurredAt } : {}), reversesEntryId: null } })
    const losses = await db.expense.findMany({ where: { nonCash: true, sourceType: kind, sourceId: leg.id } })
    const feeAmt = fees.reduce((t, x) => t.plus(x.debit), D(0)); const lossAmt = losses.reduce((t, x) => t.plus(x.amount), D(0))
    const problems = []
    if (fees.length && losses.length) problems.push('fee counted twice (customer fee and company expense)')
    if (!feeAmt.plus(lossAmt).equals(f.gap)) problems.push(`gap ${f.gap.toFixed(2)} ≠ fee ${feeAmt.toFixed(2)} + company ${lossAmt.toFixed(2)}`)
    opsRows.push({ check: `${kind} ${leg.entryNumber}`, amount: f.gap.toFixed(2), borneBy: fees.length ? 'CUSTOMER' : 'COMPANY', ok: problems.length === 0, problems: problems.join('; ') })
  }
  for (const a0 of await db.goodsCostAdjustment.findMany({ where: { createdAt: { gte: auditStart } } })) {
    const a = { ...a0, receiving: await db.receiving.findUnique({ where: { id: a0.receivingId }, include: { lines: true } }) }
    const legs = await db.ledgerEntry.findMany({ where: { referenceType: 'MANUAL', referenceId: a.id, type: 'GOODS_CHARGE', reversesEntryId: null }, include: { account: true } })
    const mirrors = await db.ledgerEntry.count({ where: { reversesEntryId: { in: legs.map((x) => x.id) } } })
    const cust = legs.filter((x) => x.account.type === 'CUSTOMER'); const merch = legs.filter((x) => x.account.type === 'MERCHANT')
    const merchants = new Set([a.receiving.merchantId, ...a.receiving.lines.map((l) => l.merchantId).filter(Boolean)])
    const lineCustomer = a.receivingLineId ? a.receiving.lines.find((l) => l.id === a.receivingLineId)?.customerId : a.receiving.customerId
    const problems = []
    if (cust.length !== 1 || merch.length !== 1) problems.push(`legs ${cust.length} customer / ${merch.length} merchant`)
    if (cust[0] && (cust[0].account.customerId !== lineCustomer || !D(cust[0].debit).equals(a.amount) || cust[0].appliesTo !== 'GOODS')) problems.push('customer leg wrong (customer, amount or goods)')
    if (merch[0] && (!merchants.has(merch[0].account.merchantId) || !D(merch[0].debit).equals(a.amount))) problems.push('merchant leg wrong')
    if (a.reversedAt ? mirrors !== legs.length : mirrors !== 0) problems.push(`reversal mirrors ${mirrors}/${legs.length}`)
    opsRows.push({ check: `goods cost ${a.adjustmentNumber}`, amount: D(a.amount).toFixed(2), borneBy: a.reversedAt ? 'reversed' : 'customer', ok: problems.length === 0, problems: problems.join('; ') })
  }
  const [badCol] = await db.$queryRaw`select count(*)::int n from collections where amount <= 0`
  const [overCol] = await db.$queryRaw`select count(*)::int n from deliveries where amount_collected > amount_due or amount_collected < 0`
  opsRows.push({ check: 'door collections', amount: '-', borneBy: '-', ok: badCol.n === 0 && overCol.n === 0, problems: badCol.n || overCol.n ? `${badCol.n} non-positive collections, ${overCol.n} deliveries over-collected` : '' })
}
const opsProblems = opsRows.filter((r) => !r.ok).length

const out = { auditStart, operations: opsRows, opsProblems, financial: lossRows, financialProblems, goodsReturns: goodsReturnRows, goodsReturnProblems, orders: orderRows, orderProblems, statements: statementRows, statementProblems, credit: creditRows, creditProblems, accounts: rows, typeMismatches: typeRows, unexplainedAccounts: unexplained, precisionViolations: prec.n, currencyMismatches: curMix.n, badReversals: revBad.n, deliveries: dels, totals, cash: cashRows }
writeFileSync(join(EVIDENCE, 'reconciliation.json'), JSON.stringify(out, null, 2))
console.table(rows.map((r) => ({ account: r.account, expBal: r.expectedBalance, actBal: r.actualBalance, diff: r.difference })))
if (typeRows.length) console.table(typeRows)
if (creditRows.length) console.table(creditRows)
console.table(statementRows)
console.table(orderRows)
if (goodsReturnRows.length) console.table(goodsReturnRows)
if (lossRows.length) console.table(lossRows)
if (opsRows.length) console.table(opsRows)
console.log({ opsProblems, financialProblems, goodsReturnProblems, orderProblems, statementProblems, creditProblems, unexplained, precision: prec.n, currencyMismatch: curMix.n, badReversals: revBad.n, deliveriesOk: dels.filter((d) => d.ok).length + '/' + dels.length })
await db.$disconnect()
