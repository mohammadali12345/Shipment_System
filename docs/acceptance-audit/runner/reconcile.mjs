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
    const inForce = active.reduce((t, e) => t.plus(e.credit), D(0))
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
      if (D(g.office).plus(g.deposit).gt(D(g.funded).plus(g.commission))) over++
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

const out = { auditStart, statements: statementRows, statementProblems, credit: creditRows, creditProblems, accounts: rows, typeMismatches: typeRows, unexplainedAccounts: unexplained, precisionViolations: prec.n, currencyMismatches: curMix.n, badReversals: revBad.n, deliveries: dels, totals, cash: cashRows }
writeFileSync(join(EVIDENCE, 'reconciliation.json'), JSON.stringify(out, null, 2))
console.table(rows.map((r) => ({ account: r.account, expBal: r.expectedBalance, actBal: r.actualBalance, diff: r.difference })))
if (typeRows.length) console.table(typeRows)
if (creditRows.length) console.table(creditRows)
console.table(statementRows)
console.log({ statementProblems, creditProblems, unexplained, precision: prec.n, currencyMismatch: curMix.n, badReversals: revBad.n, deliveriesOk: dels.filter((d) => d.ok).length + '/' + dels.length })
await db.$disconnect()
