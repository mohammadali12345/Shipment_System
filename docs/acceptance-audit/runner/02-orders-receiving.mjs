// Phase 02 — customer orders, merchant orders (Step B, operational part) and Turkey receiving (Step C).
import { assertIsolated, call, check, db, login, note, ok, record, refused, saveResults, saveState, setSection, state, uid } from './lib.mjs'

await assertIsolated()
for (const k of Object.keys(state.users)) await login(k, state.users[k].email)
for (const k of Object.keys(state.drivers)) await login(k, state.drivers[k].email)
const USD = state.cur.USD
const GT = state.goodsTypes[0].id
const C = state.customers; const M = state.merchants
const list = (b) => (Array.isArray(b) ? b : b?.data ?? [])

// ---------- customer orders ----------
setSection('A-orders')
state.orders = state.orders ?? {}
for (const [key, cust, desc] of [['o1', 'c1', 'Winter clothes'], ['o2', 'c2', 'Phone + textiles + kitchen set'], ['o3', 'c3', 'Laptop'], ['o4', 'c4', 'Curtains'], ['o5', 'c5', 'Small orders']]) {
  if (state.orders[key]) continue
  const o = await ok('turkey1', 'POST', '/customer-orders', { customerId: C[cust].id, description: `ACC ${desc}`, goodsCurrencyId: USD })
  state.orders[key] = { id: o.id, number: o.orderNumber ?? o.number, customer: cust }
  const back = await ok('turkey1', 'GET', `/customer-orders/${o.id}`)
  check('A-order', `${key} linked to ${cust}`, C[cust].id, back.customerId ?? back.customer?.id)
  check('A-order', `${key} has an order number`, true, Boolean(back.orderNumber ?? back.number), { kind: 'true', evidence: back.orderNumber ?? back.number })
  check('A-order', `${key} starts in a draft/open status`, true, Boolean(back.status), { kind: 'true', evidence: back.status })
}
const badOrder = await refused('turkey1', 'POST', '/customer-orders', { customerId: '00000000-0000-0000-0000-000000000000', goodsCurrencyId: USD })
check('A-order', 'Order for a non-existent customer is refused', true, badOrder.refused, { kind: 'true', evidence: `${badOrder.status} ${badOrder.code}` })
const lebOrder = await refused('lebanon1', 'POST', '/customer-orders', { customerId: C.c1.id, goodsCurrencyId: USD })
check('security', 'Lebanon staff cannot create customer orders', true, lebOrder.refused, { kind: 'true', evidence: `${lebOrder.status}` })

// ---------- merchant orders ----------
setSection('B-merchant-orders')
state.mos = state.mos ?? {}
const moDefs = [
  // key, order, merchant, expected goods value (informational)
  ['mo1', 'o1', 'm1'], // one customer, one merchant
  ['mo2a', 'o2', 'm1'], ['mo2b', 'o2', 'm2'], ['mo2c', 'o2', 'm3'], // one customer, three merchants
  ['mo3', 'o3', 'm2'],
  ['mo4', 'o4', 'm1'], // m1 serves c1, c2, c4 (several customers, same merchant)
  ['mo5', 'o5', 'm3'],
]
for (const [key, o, m] of moDefs) {
  if (state.mos[key]) continue
  const mo = await ok('turkey1', 'POST', '/customer-orders/merchant-orders', { customerOrderId: state.orders[o].id, merchantId: M[m].id, goodsCurrencyId: USD })
  state.mos[key] = { id: mo.id, order: o, merchant: m }
}
saveState()

// ---------- Step C: Turkey receiving ----------
setSection('C-receiving')
state.rcv = state.rcv ?? {}
const base = (cust, m, mo) => ({ customerId: C[cust].id, merchantId: M[m].id, merchantOrderId: state.mos[mo]?.id, goodsTypeId: GT, goodsCurrencyId: USD, parcels: 1, pieces: 1 })

// Validation
const v = []
v.push(['missing customer', await refused('turkey1', 'POST', '/receivings', { merchantId: M.m1.id, goodsTypeId: GT, goodsCurrencyId: USD, parcels: 1, pieces: 1 })])
v.push(['negative weight', await refused('turkey1', 'POST', '/receivings', { ...base('c1', 'm1', 'mo1'), weightKg: '-3' })])
v.push(['text weight', await refused('turkey1', 'POST', '/receivings', { ...base('c1', 'm1', 'mo1'), weightKg: 'ten' })])
v.push(['zero parcels', await refused('turkey1', 'POST', '/receivings', { ...base('c1', 'm1', 'mo1'), parcels: 0 })])
v.push(['negative goods value', await refused('turkey1', 'POST', '/receivings', { ...base('c1', 'm1', 'mo1'), goodsInvoiceValue: '-50' })])
v.push(['absurd weight 100000kg', await refused('turkey1', 'POST', '/receivings', { ...base('c1', 'm1', 'mo1'), weightKg: '100000' })])
for (const [n, r] of v) check('C-receiving', `Rejects ${n}`, true, r.refused, { kind: 'true', evidence: `${r.status} ${r.code ?? ''}` })
for (const r of v.map(([, r]) => r).filter((r) => !r.refused && r.body?.id)) state.rcvStray = [...(state.rcvStray ?? []), r.body.id]

// Wrong customer/merchant-order combination: c2's merchant order used for c1.
const cross = await call('turkey1', 'POST', '/receivings', { ...base('c1', 'm1', 'mo2a'), weightKg: '1', goodsInvoiceValue: '10.00', clientMutationId: uid('cross') })
record('C-receiving', 'Receiving for customer c1 linked to customer c2’s merchant order', cross.status < 300 ? 'OBSERVATION' : 'PASS', `status ${cross.status} ${cross.code ?? ''} — ${cross.status < 300 ? 'ALLOWED by the server (open decision #2)' : 'refused'}`)
if (cross.status < 300) state.rcvStray = [...(state.rcvStray ?? []), cross.body.id]
// Wrong merchant for merchant order (mo1 is m1; send m2)
const wrongMerchant = await call('turkey1', 'POST', '/receivings', { ...base('c1', 'm2', 'mo1'), weightKg: '1', goodsInvoiceValue: '10.00', clientMutationId: uid('wm') })
check('C-receiving', 'Merchant order of merchant m1 cannot be linked to goods from merchant m2', true, wrongMerchant.status >= 400, { kind: 'true', evidence: `${wrongMerchant.status} ${wrongMerchant.code ?? ''}` })
if (wrongMerchant.status < 300) state.rcvStray = [...(state.rcvStray ?? []), wrongMerchant.body.id]

const R = async (key, body) => {
  if (state.rcv[key]) return state.rcv[key]
  const r = await ok(body.__as ?? 'turkey1', 'POST', '/receivings', { ...body, __as: undefined, clientMutationId: uid(`rcv-${key}`) })
  state.rcv[key] = { id: r.id, number: r.receivingNumber ?? r.number }
  saveState()
  return state.rcv[key]
}
// c1: one merchant, two parcels arriving separately, weights known at receiving.
await R('r1a', { ...base('c1', 'm1', 'mo1'), weightKg: '10', goodsInvoiceValue: '200.00', description: 'ACC coats' })
await R('r1b', { ...base('c1', 'm1', 'mo1'), weightKg: '6', goodsInvoiceValue: '120.00', description: 'ACC boots', __as: 'turkey2' })
// c2: three merchants; weights missing at receiving (confirmed later in bulk). Partial: m3 not received yet.
await R('r2a', { ...base('c2', 'm1', 'mo2a'), goodsInvoiceValue: '150.00', description: 'ACC textiles' })
await R('r2b', { ...base('c2', 'm2', 'mo2b'), goodsInvoiceValue: '600.00', description: 'ACC phone', __as: 'turkey2' })
// c3: laptop, weight known.
await R('r3', { ...base('c3', 'm2', 'mo3'), weightKg: '3', goodsInvoiceValue: '900.00', description: 'ACC laptop' })
// c5: three small parcels (failed / cancelled / returned outcomes later)
await R('r5a', { ...base('c5', 'm3', 'mo5'), weightKg: '2', goodsInvoiceValue: '40.00', description: 'ACC small 1' })
await R('r5b', { ...base('c5', 'm3', 'mo5'), weightKg: '2', goodsInvoiceValue: '40.00', description: 'ACC small 2' })
await R('r5c', { ...base('c5', 'm3', 'mo5'), weightKg: '2', goodsInvoiceValue: '40.00', description: 'ACC small 3' })
// Shared receiving: one carton from m1 holding goods for c4 (curtains) and c1 (scarf) — multi-customer.
if (!state.rcv.shared) {
  // The lines are the full split; the header carries the batch totals (15 kg, 350.00).
  const r = await ok('turkey1', 'POST', '/receivings', { ...base('c4', 'm1', 'mo4'), weightKg: '15', goodsInvoiceValue: '350.00', description: 'ACC shared carton',
    lines: [
      { customerId: C.c4.id, goodsTypeId: GT, parcels: 1, pieces: 1, weightKg: '12', goodsInvoiceValue: '300.00', goodsCurrencyId: USD, description: 'ACC curtains for c4' },
      { customerId: C.c1.id, goodsTypeId: GT, parcels: 1, pieces: 1, weightKg: '3', goodsInvoiceValue: '50.00', goodsCurrencyId: USD, description: 'ACC scarf for c1' },
    ],
    clientMutationId: uid('rcv-shared') })
  state.rcv.shared = { id: r.id, number: r.receivingNumber }
}
saveState()

// Replay protection on receiving
const cm = uid('rcv-replay')
const a = await ok('turkey1', 'POST', '/receivings', { ...base('c3', 'm2', 'mo3'), weightKg: '1', goodsInvoiceValue: '5.00', description: 'ACC replay', clientMutationId: cm })
const b = await call('turkey1', 'POST', '/receivings', { ...base('c3', 'm2', 'mo3'), weightKg: '1', goodsInvoiceValue: '5.00', description: 'ACC replay', clientMutationId: cm })
check('C-receiving', 'Replayed receiving (same clientMutationId) does not create a second entry', a.id, b.body?.id, { evidence: `replay ${b.status}` })
state.rcv.replay = { id: a.id }

// Shared receiving detail: lines per customer
const sh = await ok('turkey1', 'GET', `/receivings/${state.rcv.shared.id}`)
const lines = sh.lines ?? []
check('C-receiving', 'Shared receiving holds a line for each customer', 2, new Set([sh.customerId, ...lines.map((l) => l.customerId)]).size, { evidence: JSON.stringify(lines.map((l) => ({ c: l.customerId, w: l.weightKg }))) })
state.rcv.shared.lines = lines.map((l) => ({ id: l.id, customerId: l.customerId, weightKg: l.weightKg }))

// Bulk weight confirmation with one already weighed (r1a) → per-entry results
const bulk = await ok('turkey2', 'POST', '/receivings/bulk/confirm-weight', { items: [{ id: state.rcv.r2a.id, weightKg: '8' }, { id: state.rcv.r2b.id, weightKg: '1.5' }, { id: state.rcv.r1a.id, weightKg: '99' }] })
const res = Object.fromEntries((bulk.results ?? bulk.data ?? bulk).map((x) => [x.id, x]))
check('C-receiving', 'Bulk weight: r2a confirmed', true, res[state.rcv.r2a.id]?.ok, { kind: 'true' })
check('C-receiving', 'Bulk weight: r2b confirmed', true, res[state.rcv.r2b.id]?.ok, { kind: 'true' })
check('C-receiving', 'Bulk weight: already-weighed r1a refused, weight unchanged', false, res[state.rcv.r1a.id]?.ok, { evidence: res[state.rcv.r1a.id]?.code ?? res[state.rcv.r1a.id]?.message })
const r1a = await db.receiving.findUnique({ where: { id: state.rcv.r1a.id } })
check('C-receiving', 'r1a weight still 10 kg after refused bulk', '10', String(Number(r1a.weightKg)))
// Duplicate confirmation of the same weight
const again = await ok('turkey1', 'POST', '/receivings/bulk/confirm-weight', { items: [{ id: state.rcv.r2a.id, weightKg: '80' }] })
const againRow = (again.results ?? again.data ?? again)[0]
check('C-receiving', 'Second weight confirmation is refused (no silent overwrite)', false, againRow?.ok, { evidence: againRow?.code ?? againRow?.message })
const r2a = await db.receiving.findUnique({ where: { id: state.rcv.r2a.id } })
check('C-receiving', 'r2a weight stays 8 kg', '8', String(Number(r2a.weightKg)))
// Wrong weight correction path: single confirm-weight on an already weighed entry
const fix = await call('turkey1', 'PATCH', `/receivings/${state.rcv.r2b.id}/confirm-weight`, { weightKg: '2.5' })
record('C-receiving', 'Correcting a confirmed weight (1.5 → 2.5) through confirm-weight', 'INFO', `status ${fix.status} ${fix.code ?? ''}`)
const r2b = await db.receiving.findUnique({ where: { id: state.rcv.r2b.id } })
state.rcv.r2b.weightKg = String(Number(r2b.weightKg))
note('C-receiving', 'r2b weight after correction attempt', state.rcv.r2b.weightKg)
// Shared receiving per-line weights via confirm-weight is already given at creation (12 + 3).
// Lebanon cannot receive or confirm
const lr = await refused('lebanon1', 'POST', '/receivings/bulk/confirm-weight', { items: [{ id: state.rcv.r5a.id, weightKg: '3' }] })
check('security', 'Lebanon staff cannot confirm Turkey weights', true, lr.refused, { kind: 'true', evidence: `${lr.status}` })

// Receiving status values
for (const k of ['r1a', 'r2a', 'r3', 'shared']) {
  const row = await db.receiving.findUnique({ where: { id: state.rcv[k].id } })
  state.rcv[k].status = row.status
  note('C-receiving', `${k} status`, { status: row.status, weightKg: String(row.weightKg), customerId: row.customerId, merchantOrderId: row.merchantOrderId })
}
// Every receiving belongs to the right customer + merchant order
const expectLink = { r1a: ['c1', 'mo1'], r1b: ['c1', 'mo1'], r2a: ['c2', 'mo2a'], r2b: ['c2', 'mo2b'], r3: ['c3', 'mo3'], r5a: ['c5', 'mo5'], r5b: ['c5', 'mo5'], r5c: ['c5', 'mo5'], shared: ['c4', 'mo4'] }
for (const [k, [c, mo]] of Object.entries(expectLink)) {
  const row = await db.receiving.findUnique({ where: { id: state.rcv[k].id } })
  check('C-receiving', `${k} belongs to ${c} and ${mo}`, `${C[c].id}/${state.mos[mo].id}`, `${row.customerId}/${row.merchantOrderId}`)
}
// Partial receiving visible: o2 has mo2c (m3) with nothing received
const ws = await ok('owner', 'GET', `/customer-orders/${state.orders.o2.id}/workspace`)
const mo2c = (ws.merchantOrders ?? []).find((m) => m.id === state.mos.mo2c.id)
check('C-receiving', 'Order o2 shows merchant m3 with nothing received (partial order)', 0, (mo2c?.receivings ?? []).length)
saveState()
saveResults('results-02-orders-receiving.json')
await db.$disconnect()
