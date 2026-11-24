// Phase 01 — environment proof, staff/drivers/merchants, customer registration (Step A).
import { assertIsolated, call, check, db, login, note, ok, password, record, refused, saveResults, saveState, setSection, state, uid } from './lib.mjs'

const iso = await assertIsolated()
setSection('00-isolation')
note('00-isolation', 'Connected database verified before any write', iso)
await login('seedOwner', 'owner@dev.shiperp.local')
await login('seedAdmin', 'admin@dev.shiperp.local')

const list = (b) => (Array.isArray(b) ? b : b?.data ?? [])
const areas = list(await ok('seedOwner', 'GET', '/areas'))
const currencies = list(await ok('seedOwner', 'GET', '/currencies'))
state.areas = Object.fromEntries(areas.map((a) => [a.name, a.id]))
state.cur = Object.fromEntries(currencies.map((c) => [c.code, c.id]))
state.goodsTypes = list(await ok('seedOwner', 'GET', '/goods-types')).map((g) => ({ id: g.id, name: g.name }))
const A = areas.map((a) => a.id)

// ---------- staff ----------
setSection('01-staff')
const pw = password()
const staff = [
  ['owner', 'Acc Owner Nadim', 'OWNER'], ['admin', 'Acc Admin Rana', 'ADMIN'],
  ['turkey1', 'Acc Turkey Emre', 'TURKEY_OPERATIONS'], ['turkey2', 'Acc Turkey Selin', 'TURKEY_OPERATIONS'],
  ['lebanon1', 'Acc Lebanon Karim', 'LEBANON_OPERATIONS'], ['lebanon2', 'Acc Lebanon Maya', 'LEBANON_OPERATIONS'],
  ['finance', 'Acc Finance Hadi', 'FINANCE'],
]
state.users = state.users ?? {}
for (const [key, name, role] of staff) {
  const email = `acc.${key}@audit.test`
  if (!state.users[key]) {
    const u = await ok('seedAdmin', 'POST', '/users', { name, email, password: pw, role })
    state.users[key] = { id: u.id, email, role }
  }
  await login(key, email)
}
// Only Admin manages user accounts (documented rule); the Owner is refused.
const esc = await refused('owner', 'POST', '/users', { name: 'Acc Escalation', email: `acc.esc.${Date.now()}@audit.test`, password: pw, role: 'TURKEY_OPERATIONS' })
check('security', 'Owner cannot manage user accounts (Admin-only rule)', true, esc.refused, { kind: 'true', evidence: `${esc.status} ${esc.code}` })
const esc2 = await refused('finance', 'POST', '/users', { name: 'Acc Escalation', email: `acc.esc2.${Date.now()}@audit.test`, password: pw, role: 'ADMIN' })
check('security', 'Finance cannot create users', true, esc2.refused, { kind: 'true', evidence: `${esc2.status}` })

// ---------- drivers (each with a DRIVER login) ----------
setSection('01-drivers')
state.drivers = state.drivers ?? {}
const driverDefs = [['d1', 'Acc Driver Fadi', [A[0], A[1]]], ['d2', 'Acc Driver Joe', [A[1], A[2]]], ['d3', 'Acc Driver Ali', [A[2] ?? A[0]]]]
for (const [key, name, areaIds] of driverDefs) {
  if (!state.drivers[key]) {
    const d = await ok('lebanon1', 'POST', '/drivers', { name, phone: `+96170${String(100000 + Object.keys(state.drivers).length * 7).slice(-6)}`, areaIds, defaultDeliveryEarning: '3.00' })
      .catch(async () => ok('owner', 'POST', '/drivers', { name, phone: `+96170${String(200000 + Object.keys(state.drivers).length * 7).slice(-6)}`, areaIds, defaultDeliveryEarning: '3.00' }))
    const email = `acc.${key}@audit.test`
    const u = await ok('admin', 'POST', '/users', { name, email, password: pw, role: 'DRIVER', driverId: d.id })
    state.drivers[key] = { id: d.id, code: d.code, userId: u.id, email }
  }
  await login(key, state.drivers[key].email)
}

// ---------- merchants ----------
setSection('01-merchants')
state.merchants = state.merchants ?? {}
for (const [key, name] of [['m1', 'Acc Merchant Istanbul Textiles'], ['m2', 'Acc Merchant Bursa Electronics'], ['m3', 'Acc Merchant Izmir Home']]) {
  if (!state.merchants[key]) {
    const m = await ok('turkey1', 'POST', '/merchants', { name, phone: '+905321112233', merchantType: 'MERCHANT' })
    state.merchants[key] = { id: m.id, code: m.code, name }
  }
}
const lebMerchant = await refused('lebanon1', 'POST', '/merchants', { name: 'Acc Should Fail' })
check('security', 'Lebanon staff cannot create merchants', true, lebMerchant.refused, { kind: 'true', evidence: `${lebMerchant.status}` })

// ---------- Step A: customer registration ----------
setSection('A-customers')
const v = []
v.push(['missing name', await refused('turkey1', 'POST', '/customers', { phone: '+96170123456' })])
v.push(['missing phone', await refused('turkey1', 'POST', '/customers', { name: 'Acc No Phone' })])
v.push(['invalid phone', await refused('turkey1', 'POST', '/customers', { name: 'Acc Bad Phone', phone: 'abc' })])
v.push(['negative rate', await refused('turkey1', 'POST', '/customers', { name: 'Acc Bad Rate', phone: '+96170123457', seaShippingRatePerKg: '-1' })])
v.push(['bad area id', await refused('turkey1', 'POST', '/customers', { name: 'Acc Bad Area', phone: '+96170123458', areaId: 'not-a-uuid' })])
v.push(['bad enum', await refused('turkey1', 'POST', '/customers', { name: 'Acc Bad Rule', phone: '+96170123459', paymentRule: 'WHATEVER' })])
v.push(['3 decimals money', await refused('turkey1', 'POST', '/customers', { name: 'Acc Bad Limit', phone: '+96170123450', creditLimit: '10.005' })])
for (const [n, r] of v) check('A-customer', `Rejects ${n}`, true, r.refused, { kind: 'true', evidence: `${r.status} ${r.code ?? ''}` })
const leb = await refused('lebanon1', 'POST', '/customers', { name: 'Acc Lebanon Creates', phone: '+96170123451' })
record('A-customer', 'Lebanon staff creating a customer', leb.status < 300 ? 'INFO' : 'INFO', `status ${leb.status} (${leb.status < 300 ? 'allowed' : 'refused'})`)
if (leb.status < 300) state.extraCustomers = [...(state.extraCustomers ?? []), leb.body.id]
const drv = await refused('d1', 'POST', '/customers', { name: 'Acc Driver Creates', phone: '+96170123452' })
check('security', 'Driver cannot create customers', true, drv.refused, { kind: 'true', evidence: `${drv.status}` })

state.customers = state.customers ?? {}
const custDefs = [
  // key, name, phone, area, rule, sea rate, air rate, credit limit, story
  ['c1', 'Acc Customer Layla Haddad', '+96171300001', A[0], 'PAY_ON_DELIVERY', '5.00', '9.00', undefined, 'Pays everything on delivery'],
  ['c2', 'Acc Customer Omar Khalil', '+96171300002', A[1], 'PARTIAL_ALLOWED', '4.50', '8.50', '500.00', 'Buys from 3 merchants, pays partially, 3 deliveries'],
  ['c3', 'Acc Customer Rima Saad', '+96171300003', A[2] ?? A[0], 'PAY_BEFORE_RELEASE', '6.00', '10.00', undefined, 'Pays at the office before delivery; deposit customer'],
  ['c4', 'Acc Customer Tarek Nassar', '+96171300004', A[0], 'PAY_LATER', '5.00', '9.00', '1000.00', 'Credit customer; overpays at the door'],
  ['c5', 'Acc Customer Hiba Fares', '+96171300005', A[1], 'PAY_ON_DELIVERY', '5.50', '9.50', undefined, 'Failed / cancelled / returned deliveries'],
]
for (const [key, name, phone, areaId, paymentRule, sea, air, creditLimit, story] of custDefs) {
  if (!state.customers[key]) {
    const c = await ok('turkey1', 'POST', '/customers', { name, phone, address: 'Fictional street 1, Beirut', areaId, seaShippingRatePerKg: sea, airShippingRatePerKg: air, notes: `ACCEPTANCE TEST — ${story}`, clientMutationId: uid(`cust-${key}`) })
    // Payment rules and credit limits are set by management, not by Turkey staff.
    const t = await refused('turkey1', 'PATCH', `/customers/${c.id}`, { paymentRule: paymentRule === 'PAY_ON_DELIVERY' ? 'PAY_LATER' : paymentRule, creditLimit })
    check('security', `Turkey staff cannot set payment rule/credit limit (${key})`, true, t.refused, { kind: 'true', evidence: `${t.status} ${t.code ?? ''}` })
    await ok('owner', 'PATCH', `/customers/${c.id}`, { paymentRule, ...(creditLimit ? { creditLimit } : {}) })
    state.customers[key] = { id: c.id, code: c.code, name, phone, paymentRule, sea, air }
  }
}
// Idempotency: the same clientMutationId must not create a second customer.
const cmid = uid('cust-dup')
const first = await ok('turkey1', 'POST', '/customers', { name: 'Acc Customer Replay', phone: '+96171300009', clientMutationId: cmid })
const replay = await call('turkey1', 'POST', '/customers', { name: 'Acc Customer Replay', phone: '+96171300009', clientMutationId: cmid })
check('A-customer', 'Replaying a create with the same clientMutationId returns the same customer', first.id, replay.body?.id, { evidence: `replay status ${replay.status}` })
state.replayCustomer = first.id
// Duplicate detection (phone)
const dup = await call('turkey1', 'GET', `/customers/duplicate-check?phone=${encodeURIComponent('+96171300001')}&name=${encodeURIComponent('Acc Customer Layla Haddad')}`)
const dupHit = JSON.stringify(dup.body).includes(state.customers.c1.id)
check('A-customer', 'Duplicate check finds the existing customer by phone/name', true, dupHit, { kind: 'true', evidence: JSON.stringify(dup.body).slice(0, 200) })
const dupCreate = await call('turkey1', 'POST', '/customers', { name: 'Acc Customer Layla Haddad', phone: '+96171300001' })
record('A-customer', 'Creating an exact duplicate (same name + phone)', dupCreate.status < 300 ? 'OBSERVATION' : 'PASS', `status ${dupCreate.status} ${dupCreate.code ?? ''} — ${dupCreate.status < 300 ? 'allowed (warning only in UI)' : 'refused'}`)
if (dupCreate.status < 300) state.dupCustomer = dupCreate.body.id

// Search by name, phone, code
for (const [label, q] of [['name', 'Layla Haddad'], ['phone', '71300001'], ['code', state.customers.c1.code]]) {
  const r = await ok('turkey1', 'GET', `/customers?search=${encodeURIComponent(q)}&pageSize=10`)
  check('A-customer', `Search customer by ${label}`, true, list(r).some((c) => c.id === state.customers.c1.id), { kind: 'true', evidence: q })
}
// Edit
const edited = await ok('turkey2', 'PATCH', `/customers/${state.customers.c1.id}`, { address: 'Fictional street 2, Achrafieh' })
check('A-customer', 'Edit customer address', 'Fictional street 2, Achrafieh', edited.address)
const drvEdit = await refused('d1', 'PATCH', `/customers/${state.customers.c1.id}`, { address: 'hack' })
check('security', 'Driver cannot edit customers', true, drvEdit.refused, { kind: 'true', evidence: `${drvEdit.status}` })
// Customer accounts exist in USD
for (const [k, c] of Object.entries(state.customers)) {
  const accs = await db.account.findMany({ where: { customerId: c.id }, include: { currency: true } })
  c.accounts = Object.fromEntries(accs.map((a) => [a.currency.code, a.id]))
  check('A-customer', `${k} has a customer account`, true, accs.length >= 1, { kind: 'true', evidence: accs.map((a) => a.currency.code).join(',') })
}
for (const [k, m] of Object.entries(state.merchants)) {
  const accs = await db.account.findMany({ where: { merchantId: m.id }, include: { currency: true } })
  m.accounts = Object.fromEntries(accs.map((a) => [a.currency.code, a.id]))
}
for (const [k, d] of Object.entries(state.drivers)) {
  const accs = await db.account.findMany({ where: { driverId: d.id }, include: { currency: true } })
  d.accounts = Object.fromEntries(accs.map((a) => [`${a.purpose}:${a.currency.code}`, a.id]))
}
saveState()
saveResults('results-01-people.json')
await db.$disconnect()
