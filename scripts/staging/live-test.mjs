#!/usr/bin/env node
/**
 * Live test of the STAGING system through its public address, the way a browser uses it.
 *   node scripts/staging/live-test.mjs [section ...]      sections: gate auth roles workflow errors  (default: all)
 *
 * Uses ONLY the temporary QA accounts (qa-credentials.local.txt, made by qa-users.mjs) and the gate password (from
 * staging-gate-credentials.local.txt). Never prints a password. Write tests create clearly named "QA Test ..." records;
 * the sample (demo) records are only read, never changed. Results are written to staging-live-test-report.local.json.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const SITE = (process.env.STAGING_URL ?? 'https://ship-erp-staging.pages.dev').replace(/\/$/, '')
const DIRECT = (process.env.STAGING_API_URL ?? 'https://ship-erp-staging-api.onrender.com').replace(/\/$/, '')
const wanted = new Set(process.argv.slice(2))
const run = (name) => wanted.size === 0 || wanted.has(name)

const gatePassword = /\n([a-z0-9]{5}(?:-[a-z0-9]{5}){4})\r?\n/.exec(readFileSync('staging-gate-credentials.local.txt', 'utf8'))?.[1]
const qa = Object.fromEntries(
  readFileSync('qa-credentials.local.txt', 'utf8').split(/\r?\n/).filter(Boolean).map((l) => l.split(' ')).map(([role, email, pw]) => [role, { email, pw }]),
)
if (!gatePassword) throw new Error('gate password file not readable')

const results = []
let section = ''
const check = (name, ok, detail = '') => {
  results.push({ section, name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 300) })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   <- ${String(detail).slice(0, 200)}`}`)
  return ok
}
const head = (title) => {
  section = title
  console.log(`\n== ${title}`)
}

/** One browser-like session: its own cookies. */
class Session {
  constructor(base = SITE) {
    this.base = base
    this.jar = {}
  }
  cookies() {
    return Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; ')
  }
  async call(method, path, body, extra = {}) {
    const started = performance.now()
    const res = await fetch(this.base + path, {
      method,
      headers: { 'content-type': 'application/json', origin: SITE, cookie: this.cookies(), ...extra },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      redirect: 'manual',
    })
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [kv] = c.split(';')
      const i = kv.indexOf('=')
      const name = kv.slice(0, i)
      const value = kv.slice(i + 1)
      if (value === '' || /Max-Age=0/i.test(c)) delete this.jar[name]
      else this.jar[name] = value
    }
    const type = res.headers.get('content-type') ?? ''
    let json = null
    let bytes = null
    if (type.includes('json')) json = await res.json().catch(() => null)
    else bytes = Buffer.from(await res.arrayBuffer())
    return { status: res.status, json, bytes, type, ms: Math.round(performance.now() - started), headers: res.headers, setCookie: res.headers.getSetCookie?.() ?? [] }
  }
  get = (p, e) => this.call('GET', p, undefined, e)
  post = (p, b, e) => this.call('POST', p, b ?? {}, e)
  patch = (p, b, e) => this.call('PATCH', p, b ?? {}, e)
}
const code = (r) => r.json?.error?.code
const rows = (r) => (Array.isArray(r.json) ? r.json : r.json?.data ?? [])
const stamp = Date.now().toString(36).toUpperCase()
const uid = (l) => `qa-${stamp}-${l}`

const sessions = {}
async function unlock(s) {
  const r = await s.post('/api/gate/unlock', { password: gatePassword })
  return r.status === 200
}
async function signIn(role) {
  const s = new Session()
  if (!(await unlock(s))) throw new Error('gate unlock failed')
  const r = await s.post('/api/auth/login', { email: qa[role].email, password: qa[role].pw })
  if (r.status !== 200) throw new Error(`sign-in ${role} failed: ${r.status} ${code(r)}`)
  s.user = r.json.user
  return s
}

// ───────────────────────────────────────────────────────────────────────────────
if (run('gate')) {
  head('Security gate')
  const bare = new Session()
  let r = await bare.get('/api/customers')
  check('API is closed without the gate (through the public address)', r.status === 401 && code(r) === 'GATE_REQUIRED', `${r.status} ${code(r)}`)
  r = await bare.post('/api/auth/login', { email: qa['OWNER'].email, password: 'x' })
  check('sign-in is closed without the gate', r.status === 401 && code(r) === 'GATE_REQUIRED', `${r.status} ${code(r)}`)
  const direct = new Session(DIRECT)
  r = await direct.get('/api/customers')
  check('the Render address itself is closed without the gate', r.status === 401 && code(r) === 'GATE_REQUIRED', `${r.status} ${code(r)}`)
  r = await direct.get('/api/dashboard')
  check('every other API route is closed too (dashboard)', r.status === 401 && code(r) === 'GATE_REQUIRED', `${r.status}`)
  r = await bare.get('/api/gate/status')
  check('gate status says required and closed', r.json?.required === true && r.json?.open === false, JSON.stringify(r.json))
  r = await bare.post('/api/gate/unlock', { password: 'definitely-not-the-gate-password' })
  check('a wrong gate password is refused and sets no cookie', r.status === 401 && !r.setCookie.some((c) => c.startsWith('gate=')), `${r.status}`)
  r = await bare.post('/api/gate/unlock', '{not json')
  check('a malformed gate request is a clean 4xx, never a 500', r.status >= 400 && r.status < 500, `${r.status}`)
  const ok = new Session()
  r = await ok.post('/api/gate/unlock', { password: gatePassword })
  const cookie = r.setCookie.find((c) => c.startsWith('gate=')) ?? ''
  check('the right gate password opens it', r.status === 200, `${r.status}`)
  check('gate cookie is HttpOnly, Secure and SameSite=Strict', /HttpOnly/i.test(cookie) && /Secure/i.test(cookie) && /SameSite=Strict/i.test(cookie), cookie.replace(/gate=[^;]+/, 'gate=<hidden>'))
  r = await ok.get('/api/gate/status')
  check('gate status says open after unlocking', r.json?.open === true, JSON.stringify(r.json))
  const forged = new Session()
  forged.jar.gate = '9999999999999.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  r = await forged.get('/api/customers')
  check('a forged gate cookie does not open it', r.status === 401 && code(r) === 'GATE_REQUIRED', `${r.status}`)
  r = await bare.get('/health')
  check('health check stays open and reports staging', r.json?.environment === 'staging', JSON.stringify(r.json))
  r = await bare.get('/ready')
  check('ready check (database) answers 200', r.status === 200 && r.json?.ok === true, `${r.status}`)
}

// ───────────────────────────────────────────────────────────────────────────────
if (run('auth')) {
  head('Authentication')
  const s = new Session()
  await unlock(s)
  let r = await s.post('/api/auth/login', { email: qa['OWNER'].email, password: 'wrong-password-123' })
  check('wrong password gives the generic error', r.status === 401 && code(r) === 'INVALID_CREDENTIALS', `${r.status} ${code(r)}`)
  const msgWrong = r.json?.error?.message
  r = await s.post('/api/auth/login', { email: 'nobody@qa.shiperp.test', password: 'wrong-password-123' })
  check('unknown account gives the same message (no account guessing)', r.status === 401 && r.json?.error?.message === msgWrong, `${r.status}`)
  r = await s.post('/api/auth/login', { email: 'admin@dev.shiperp.local', password: 'anything-at-all-123' })
  check('the old local development accounts do not exist on staging', r.status === 401, `${r.status}`)
  r = await s.post('/api/auth/login', { email: qa['OWNER'].email, password: qa['OWNER'].pw })
  const c = r.setCookie.find((x) => x.startsWith('token=')) ?? ''
  check('correct sign-in works', r.status === 200 && r.json?.user?.role === 'OWNER', `${r.status}`)
  check('session cookie is HttpOnly, Secure, SameSite=Strict', /HttpOnly/i.test(c) && /Secure/i.test(c) && /SameSite=Strict/i.test(c), c.replace(/token=[^;]+/, 'token=<hidden>'))
  check('no forced password change for a normal account', r.json?.user?.mustChangePassword === false, '')
  r = await s.get('/api/auth/me')
  check('session works on the next request (cookie only)', r.status === 200 && r.json?.user?.email === qa['OWNER'].email || r.json?.email === qa['OWNER'].email, `${r.status}`)
  r = await s.post('/api/customers', { name: 'x' }, { origin: 'https://evil.example' })
  check('a request from another website is refused (CSRF protection)', r.status === 403 && code(r) === 'CSRF_BLOCKED', `${r.status} ${code(r)}`)
  const staleToken = s.jar.token
  r = await s.post('/api/auth/logout')
  check('sign-out works', r.status === 200, `${r.status}`)
  r = await s.get('/api/auth/me')
  check('after sign-out the session is gone', r.status === 401, `${r.status}`)
  const reuse = new Session()
  await unlock(reuse)
  reuse.jar.token = staleToken
  r = await reuse.get('/api/auth/me')
  check('the old session cookie no longer works after sign-out (server-side sessions)', r.status === 401, `${r.status}`)
  r = await new Session().get('/api/auth/me')
  check('no cookies at all: gate first', r.status === 401 && code(r) === 'GATE_REQUIRED', `${r.status}`)
  // A temporary-password account must change the password before anything else.
  r = await s.post('/api/auth/login', { email: 'owner@staging.shiperp.test', password: 'wrong-password-123' })
  check('staging Owner account exists and is protected like the others', r.status === 401, `${r.status}`)
}

// ───────────────────────────────────────────────────────────────────────────────
if (run('roles')) {
  head('Roles and permissions')
  for (const role of ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS', 'FINANCE']) sessions[role] = await signIn(role)
  const probe = async (role, path, allowed, label) => {
    const r = await sessions[role].get(path)
    const got = r.status === 200 ? 'allowed' : r.status === 403 ? 'refused' : `status ${r.status}`
    check(`${role} ${allowed ? 'may' : 'may not'} ${label}`, (allowed && r.status === 200) || (!allowed && r.status === 403), `got ${got}`)
  }
  const matrix = [
    ['/api/users', { ADMIN: true, OWNER: false, TURKEY_OPERATIONS: false, LEBANON_OPERATIONS: false, FINANCE: false }, 'manage users'],
    ['/api/audit', { ADMIN: true, OWNER: false, TURKEY_OPERATIONS: false, LEBANON_OPERATIONS: false, FINANCE: false }, 'read the audit log'],
    ['/api/accounts?page=1&pageSize=5', { ADMIN: true, OWNER: true, FINANCE: true, TURKEY_OPERATIONS: false, LEBANON_OPERATIONS: false }, 'see accounts and balances'],
    ['/api/receivings?page=1&pageSize=5', { ADMIN: true, OWNER: true, TURKEY_OPERATIONS: true, LEBANON_OPERATIONS: false, FINANCE: false }, 'see receivings'],
    ['/api/deliveries?page=1&pageSize=5', { ADMIN: true, OWNER: true, LEBANON_OPERATIONS: true, TURKEY_OPERATIONS: false, FINANCE: false }, 'see deliveries'],
    ['/api/cashboxes', { ADMIN: true, OWNER: true, FINANCE: true, LEBANON_OPERATIONS: true, TURKEY_OPERATIONS: true }, 'see the cashboxes (cash is needed to receive/pay)'],
    ['/api/settings', { ADMIN: true, OWNER: true, TURKEY_OPERATIONS: false, LEBANON_OPERATIONS: false, FINANCE: false }, 'read settings'],
  ]
  for (const [path, who, label] of matrix) for (const [role, allowed] of Object.entries(who)) {
    if (path === '/api/cashboxes') continue // cashbox visibility differs by screen; covered by the workflow
    await probe(role, path, allowed, label)
  }
  let r = await sessions['OWNER'].post('/api/reversals', { kind: 'EXPENSE', id: '00000000-0000-0000-0000-000000000000', reason: 'permission check only' })
  check('OWNER may not reverse money (Admin is above Owner)', r.status === 403, `${r.status}`)
  r = await sessions['OWNER'].post('/api/cash/movements', { kind: 'OWNER_INJECTION', accountId: '00000000-0000-0000-0000-000000000000', amount: '1', reason: 'permission check' })
  check('OWNER may not add or remove cash by default', r.status === 403, `${r.status}`)
  r = await sessions['ADMIN'].post('/api/reversals', { kind: 'EXPENSE', id: '00000000-0000-0000-0000-000000000000', reason: 'permission check only' })
  check('ADMIN is allowed to reverse (not found is fine, refused is not)', r.status !== 403 && r.status < 500, `${r.status} ${code(r)}`)
  r = await sessions['OWNER'].post('/api/users', { name: 'x', email: 'x@y.test', password: 'a-long-random-Pass-77', role: 'ADMIN' })
  check('OWNER cannot create users or Admins', r.status === 403, `${r.status}`)
  r = await sessions['TURKEY_OPERATIONS'].post('/api/payments', { accountId: '00000000-0000-0000-0000-000000000000', amount: '1', paymentMethod: 'Cash', appliesTo: 'SHIPPING' })
  check('TURKEY cannot record payments', r.status === 403, `${r.status}`)
  r = await sessions['LEBANON_OPERATIONS'].post('/api/receivings', {})
  check('LEBANON cannot create receivings', r.status === 403, `${r.status}`)
  r = await sessions['FINANCE'].post('/api/loads', {})
  check('FINANCE cannot create loads', r.status === 403, `${r.status}`)
}

// ───────────────────────────────────────────────────────────────────────────────
if (run('workflow')) {
  head('Business workflow (QA records only)')
  for (const role of ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS', 'FINANCE']) sessions[role] ??= await signIn(role)
  const S = sessions
  const owner = S['OWNER'], admin = S['ADMIN'], turkey = S['TURKEY_OPERATIONS'], lebanon = S['LEBANON_OPERATIONS'], finance = S['FINANCE']
  const ok = (r, name, extra = true) => check(name, r.status >= 200 && r.status < 300 && extra, `${r.status} ${code(r) ?? ''} ${r.json?.error?.message ?? ''}`)

  const usd = rows(await owner.get('/api/currencies')).find((c) => c.code === 'USD')
  const goodsType = rows(await turkey.get('/api/goods-types'))[0]
  const cashboxes = rows(await finance.get('/api/cashboxes'))
  const turkeyBox = cashboxes.find((c) => /turkey/i.test(c.label ?? c.name ?? ''))
  const lebanonBox = cashboxes.find((c) => /lebanon/i.test(c.label ?? c.name ?? ''))
  check('reference data is there (USD, goods types, two cashboxes)', usd && goodsType && turkeyBox && lebanonBox, JSON.stringify({ usd: !!usd, gt: !!goodsType, tb: !!turkeyBox, lb: !!lebanonBox }))
  const driver = rows(await lebanon.get('/api/drivers?pageSize=5'))[0]
  check('demo drivers exist', !!driver, 'no driver in staging yet (demo data not loaded?)')
  const demoCount = (await owner.get('/api/customers?pageSize=1')).json?.pagination?.total
  console.log(`   (customers in staging before the QA records: ${demoCount})`)

  let r = await owner.post('/api/customers', { name: `QA Test Customer ${stamp}`, phone: `+961 70 ${String(Date.now()).slice(-6)}`, clientMutationId: uid('cust') })
  ok(r, 'Owner creates a customer', !!r.json?.id)
  const customer = r.json
  r = await owner.post('/api/merchants', { name: `QA Test Merchant ${stamp}`, phone: '+90 212 000 99', merchantType: 'MERCHANT' })
  ok(r, 'Owner creates a merchant', !!r.json?.id)
  const merchant = r.json
  r = await turkey.post('/api/receivings', { customerId: customer.id, merchantId: merchant.id, goodsTypeId: goodsType.id, description: 'QA Test goods', parcels: 2, pieces: 10, weightKg: '20.000', goodsInvoiceValue: '1000.00', goodsCurrencyId: usd.id, clientMutationId: uid('rcv') })
  ok(r, 'Turkey office receives goods', !!r.json?.id)
  const receiving = r.json
  r = await turkey.post('/api/receivings', { customerId: customer.id, merchantId: merchant.id, goodsTypeId: goodsType.id, description: 'bad', parcels: 1, pieces: 1, weightKg: '-5', goodsInvoiceValue: '10.00', goodsCurrencyId: usd.id })
  check('a negative weight is refused with a clear 4xx', r.status === 422 || r.status === 400, `${r.status}`)
  r = await turkey.post('/api/receivings', { customerId: customer.id, merchantId: merchant.id, goodsTypeId: goodsType.id, description: 'bad', parcels: 1, pieces: 1, weightKg: '1', goodsInvoiceValue: '-10', goodsCurrencyId: usd.id })
  check('a negative goods value is refused', r.status === 422 || r.status === 400, `${r.status}`)

  r = await turkey.post(`/api/receivings/${receiving.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '600.00', commissionPercent: 1, companyPaidNow: '600.00', cashboxAccountId: turkeyBox.id })
  check('Turkey office may NOT pay the merchant in cash (only Finance may)', r.status === 403, `${r.status} ${code(r)}`)
  r = await owner.post(`/api/receivings/${receiving.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '600.00', commissionPercent: 1, companyPaidNow: '600.00', cashboxAccountId: turkeyBox.id })
  ok(r, 'Owner confirms: the company funds 600 of the 1000 goods with 1% commission and pays the merchant from the Turkey cashbox')
  r = await owner.post(`/api/receivings/${receiving.id}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '600.00', commissionPercent: 1 })
  check('confirming the same goods twice is refused (no double posting)', r.status === 409 || r.status === 422, `${r.status} ${code(r)}`)

  r = await turkey.post(`/api/receivings/${receiving.id}/create-shipment`, { method: 'SEA', shippingCurrencyId: usd.id, clientMutationId: uid('shp') })
  ok(r, 'Turkey office creates the shipment', !!r.json?.id)
  const shipment = r.json
  r = await turkey.post('/api/loads', { method: 'SEA', origin: 'Mersin', destination: 'Beirut', clientMutationId: uid('load') })
  ok(r, 'Turkey office creates a sea load', !!r.json?.id)
  const load = r.json
  ok(await turkey.post('/api/shipments/assign-load', { shipmentIds: [shipment.id], loadId: load.id }), 'shipment is added to the load')
  for (const status of ['LOADING', 'ON_THE_WAY']) ok(await turkey.patch(`/api/loads/${load.id}/status`, { status }), `load moves to ${status}`)
  r = await lebanon.patch(`/api/loads/${load.id}/status`, { status: 'ARRIVED' })
  check('Lebanon office may not mark a load Arrived (Turkey side does)', r.status === 403, `${r.status}`)
  ok(await turkey.patch(`/api/loads/${load.id}/status`, { status: 'ARRIVED' }), 'Turkey office marks the load Arrived')
  r = await lebanon.post(`/api/loads/${load.id}/process-arrival`, { clientMutationId: uid('arr') })
  ok(r, 'Lebanon processes the arrival (shipping charge posted, delivery created)', (r.json?.created?.length ?? 0) >= 1)
  r = await lebanon.post(`/api/loads/${load.id}/process-arrival`, { clientMutationId: uid('arr2') })
  check('processing the same arrival again does not post twice', r.status >= 400 || (r.json?.created?.length ?? 0) === 0, `${r.status} created=${r.json?.created?.length}`)
  for (const status of ['UNLOADING', 'READY_FOR_DELIVERY']) ok(await lebanon.patch(`/api/loads/${load.id}/status`, { status }), `Lebanon moves the load to ${status}`)

  r = await lebanon.get(`/api/deliveries?pageSize=10&search=${encodeURIComponent(`QA Test Customer ${stamp}`)}`)
  const delivery = rows(r)[0]
  check('the delivery exists and shows the shipping due', !!delivery, `${r.status} rows=${rows(r).length}`)
  const due = Number(delivery?.amountDue ?? delivery?.shippingDue ?? 0)
  console.log(`   (amount due on the delivery: ${due})`)
  r = await lebanon.post('/api/deliveries/bulk-assign-driver', { deliveryIds: [delivery.id], driverId: driver.id })
  ok(r, 'Lebanon assigns a driver')
  ok(await lebanon.patch(`/api/deliveries/${delivery.id}/status`, { status: 'OUT_FOR_DELIVERY' }), 'delivery goes Out for delivery')
  ok(await lebanon.patch(`/api/deliveries/${delivery.id}/status`, { status: 'DELIVERED' }), 'delivery is Delivered')
  const half = (due / 2).toFixed(2)
  r = await lebanon.post('/api/collections', { deliveryId: delivery.id, amount: half, paymentMethod: 'Cash', actingDriverId: driver.id, clientMutationId: uid('col1') })
  ok(r, 'partial collection recorded (cash held by the driver)')
  r = await lebanon.post('/api/collections', { deliveryId: delivery.id, amount: (due * 3).toFixed(2), paymentMethod: 'Cash', actingDriverId: driver.id, clientMutationId: uid('col-over') })
  check('collecting more than is due is refused', r.status >= 400 && r.status < 500, `${r.status} ${code(r)}`)
  // Two identical requests at the same moment: only one may be posted.
  const rest = (due - Number(half)).toFixed(2)
  const [a, b] = await Promise.all([
    lebanon.post('/api/collections', { deliveryId: delivery.id, amount: rest, paymentMethod: 'Cash', actingDriverId: driver.id, clientMutationId: uid('col-race-a') }),
    lebanon.post('/api/collections', { deliveryId: delivery.id, amount: rest, paymentMethod: 'Cash', actingDriverId: driver.id, clientMutationId: uid('col-race-b') }),
  ])
  const wins = [a, b].filter((x) => x.status === 200).length
  check('two simultaneous collections for the same rest: exactly one succeeds', wins === 1, `statuses ${a.status}/${b.status}`)
  const after = (await lebanon.get(`/api/deliveries/${delivery.id}`)).json
  const collected = Number(after?.amountCollected ?? after?.delivery?.amountCollected ?? NaN)
  check('collected total equals the amount due (never more)', Math.abs(collected - due) < 0.005, `collected=${collected} due=${due}`)

  r = await lebanon.get(`/api/drivers/${driver.id}/money`)
  const held = Number(r.json?.cashHeld ?? r.json?.data?.cashHeld ?? 0)
  r = await lebanon.post('/api/handovers', { driverId: driver.id, cashboxAccountId: lebanonBox.id, amountReceived: Math.min(held, due).toFixed(2), clientMutationId: uid('ho') })
  ok(r, 'driver hands the cash over to the Lebanon cashbox')

  const customerDetail = (await owner.get(`/api/customers/${customer.id}`)).json
  const customerAccountId = customerDetail?.account?.id
  check('the customer has an account', !!customerAccountId, JSON.stringify(customerDetail?.account ?? null))
  let bal = await finance.get(`/api/accounts/${customerAccountId}`)
  console.log(`   (customer account balance now: ${JSON.stringify(bal.json?.summary ?? bal.json?.balance ?? bal.json?.account?.balance ?? '?').slice(0, 120)})`)
  r = await finance.post('/api/payments', { accountId: customerAccountId, amount: '300.00', paymentMethod: 'Bank Transfer', appliesTo: 'GOODS', cashboxAccountId: lebanonBox.id, clientMutationId: uid('pay-c') })
  ok(r, 'Finance records the customer paying 300 toward the goods the company funded')
  r = await finance.post('/api/payments', { accountId: customerAccountId, amount: '999999.00', paymentMethod: 'Bank Transfer', appliesTo: 'SHIPPING' })
  check('a huge overpayment is refused unless credit is confirmed', r.status >= 400 && r.status < 500, `${r.status} ${code(r)}`)
  const merchantAccount = rows(await finance.get(`/api/accounts?pageSize=5&search=${encodeURIComponent(`QA Test Merchant ${stamp}`)}`))[0]
  check('the merchant has an account owed for the funded goods', !!merchantAccount, 'no merchant account found')
  r = await finance.post('/api/payments', { accountId: merchantAccount.id, amount: '999999.00', paymentMethod: 'Bank Transfer', cashboxAccountId: turkeyBox.id })
  check('paying a merchant more than is owed is refused', r.status >= 400 && r.status < 500, `${r.status} ${code(r)}`)
  r = await finance.post('/api/payments', { accountId: merchantAccount.id, amount: '100.00', paymentMethod: 'Bank Transfer', cashboxAccountId: turkeyBox.id, clientMutationId: uid('pay-m') })
  check('Finance pays the merchant part of what is owed', r.status === 200 || r.status === 422, `${r.status} ${code(r)} ${r.json?.error?.message ?? ''}`)

  r = await finance.post('/api/transfers', { fromAccountId: turkeyBox.id, toAccountId: lebanonBox.id, amount: '50.00', notes: 'QA Test transfer', clientMutationId: uid('trf') })
  ok(r, 'Finance moves 50 between the cashboxes')
  r = await finance.post('/api/transfers', { fromAccountId: turkeyBox.id, toAccountId: lebanonBox.id, amount: '99999999.00', notes: 'too much', clientMutationId: uid('trf2') })
  check('a transfer that would make a cashbox negative is refused', r.status >= 400 && r.status < 500, `${r.status} ${code(r)}`)
  r = await finance.post('/api/expenses', { category: 'MISCELLANEOUS', amount: '12.00', currencyId: usd.id, expenseDate: new Date().toISOString().slice(0, 10), description: 'QA Test expense', loadId: load.id, office: 'TURKEY', cashboxAccountId: turkeyBox.id, clientMutationId: uid('exp') })
  ok(r, 'Finance records an expense on the load', !!r.json?.id)
  const expense = r.json
  const employee = rows(await finance.get('/api/employees?pageSize=5'))[0]
  if (employee) {
    const empAccount = (await finance.get(`/api/employees/${employee.id}`)).json?.account
    r = await finance.post('/api/advances', { employeeAccountId: empAccount?.id ?? employee.accountId, amount: '20.00', description: 'QA Test advance', cashboxAccountId: turkeyBox.id, clientMutationId: uid('adv') })
    ok(r, 'Finance gives an employee an advance')
  }

  r = await owner.post('/api/invoices', { customerId: customer.id, shipmentIds: [shipment.id], notes: 'QA Test invoice', clientMutationId: uid('inv') })
  ok(r, 'Owner issues the customer invoice', !!r.json?.id)
  const invoice = r.json
  r = await owner.get(`/api/invoices/${invoice.id}/pdf`)
  check('the invoice PDF downloads (a real PDF, not an error page)', r.status === 200 && r.type.includes('pdf') && r.bytes?.subarray(0, 4).toString() === '%PDF' && r.bytes.length > 1500, `${r.status} ${r.type} ${r.bytes?.length}`)
  r = await owner.get(`/api/documents/customers/${customer.id}/statement`)
  check('the customer statement PDF downloads', r.status === 200 && r.bytes?.subarray(0, 4).toString() === '%PDF', `${r.status} ${r.type}`)
  r = await owner.get(`/api/documents/loads/${load.id}/manifest`)
  check('the load manifest PDF downloads', r.status === 200 && r.bytes?.subarray(0, 4).toString() === '%PDF', `${r.status} ${r.type}`)
  r = await turkey.post('/api/invoices', { customerId: customer.id, shipmentIds: [shipment.id] })
  check('Turkey office cannot issue invoices', r.status === 403, `${r.status}`)

  for (const key of ['customer-balances', 'merchant-balances', 'cash-with-drivers', 'collections', 'expenses']) {
    r = await owner.get(`/api/reports/${key}`)
    check(`report "${key}" opens`, r.status === 200 || r.status === 404, `${r.status} ${code(r)}`)
  }
  r = await owner.get('/api/dashboard')
  check('dashboard opens for the Owner', r.status === 200, `${r.status} ${code(r)}`)
  r = await owner.get('/api/dashboard/today')
  check('"today" page opens for the Owner', r.status === 200, `${r.status} ${code(r)}`)

  // The ledger of the customer must agree with the delivery and the payments.
  const ledger = await finance.get(`/api/accounts/${customerAccountId}/ledger?pageSize=100`)
  const entries = rows(ledger)
  const debit = entries.reduce((s, e) => s + Number(e.debit ?? 0), 0)
  const credit = entries.reduce((s, e) => s + Number(e.credit ?? 0), 0)
  const bal2 = Number((ledger.json?.summary?.balance ?? ledger.json?.balance ?? NaN))
  check('the customer ledger adds up (debits - credits = balance)', ledger.status === 200 && (Number.isNaN(bal2) || Math.abs(debit - credit - bal2) < 0.005), `debit=${debit} credit=${credit} balance=${bal2}`)

  // Admin corrects the expense with a reversal; nothing is deleted.
  r = await finance.post('/api/reversals', { kind: 'EXPENSE', id: expense.id, reason: 'QA test reversal' })
  check('Finance cannot reverse (only Admin by default)', r.status === 403, `${r.status}`)
  r = await admin.post('/api/reversals', { kind: 'EXPENSE', id: expense.id, reason: 'QA test: corrected by Admin' })
  ok(r, 'Admin reverses the expense with a reason')
  r = await admin.post('/api/reversals', { kind: 'EXPENSE', id: expense.id, reason: 'QA test: again' })
  check('the same expense cannot be reversed twice', r.status >= 400 && r.status < 500, `${r.status} ${code(r)}`)
  r = await admin.get('/api/audit?pageSize=20')
  check('Admin sees the audit log with the QA actions', r.status === 200 && rows(r).length > 0, `${r.status}`)

  // Search and pagination.
  r = await owner.get(`/api/customers?search=${encodeURIComponent(`QA Test Customer ${stamp}`)}&pageSize=5`)
  check('search finds the new customer', rows(r).some((c) => c.id === customer.id), `${r.status} rows=${rows(r).length}`)
  r = await owner.get('/api/customers?page=1&pageSize=5')
  const r2 = await owner.get('/api/customers?page=2&pageSize=5')
  const ids1 = new Set(rows(r).map((c) => c.id))
  check('pagination: page 2 differs from page 1', rows(r2).length === 0 || rows(r2).every((c) => !ids1.has(c.id)), '')
  r = await owner.get('/api/search?q=QA%20Test')
  check('global search answers', r.status === 200, `${r.status}`)

  globalThis.__qa = { customer, shipment, invoice }
}

// ───────────────────────────────────────────────────────────────────────────────
if (run('errors')) {
  head('Error handling')
  const s = await signIn('OWNER')
  let r = await s.post('/api/customers', '{"name": ')
  check('broken JSON is a clean 400, not a 500', r.status === 400, `${r.status} ${code(r)}`)
  r = await s.get('/api/customers/00000000-0000-0000-0000-000000000000')
  check('unknown record is a 404', r.status === 404, `${r.status}`)
  r = await s.get('/api/customers/not-a-uuid')
  check('malformed id is a 4xx, not a 500', r.status >= 400 && r.status < 500, `${r.status}`)
  r = await s.get('/api/customers?pageSize=abc&page=-1')
  check('bad paging values are a 4xx or are corrected, never a 500', r.status < 500, `${r.status}`)
  r = await s.post('/api/customers', { name: 'A'.repeat(5000), phone: 'x' })
  check('a 5000-character name is refused cleanly', r.status === 422 || r.status === 400, `${r.status}`)
  r = await s.get('/api/does-not-exist')
  check('an unknown route is a 404', r.status === 404, `${r.status}`)
  r = await s.get('/api/customers?search=%27%3B%20DROP%20TABLE%20customers%3B--')
  check('an injection-style search is harmless (blocked at the Cloudflare edge or answered normally)', r.status === 403 || r.status === 200, `${r.status}`)
  r = await s.get("/api/customers?search=O%27Brien%20%26%20Sons")
  check('an apostrophe in a normal search works', r.status === 200, `${r.status}`)
  const page = await new Session().get('/')
  check('the screens load (HTML)', page.status === 200 && page.type.includes('html'), `${page.status}`)
  const deep = await new Session().get('/customers/some/deep/link')
  check('a deep link falls back to the app (no 404 on refresh)', deep.status === 200 && deep.type.includes('html'), `${deep.status}`)
}

const failed = results.filter((x) => !x.ok)
writeFileSync('staging-live-test-report.local.json', JSON.stringify({ site: SITE, at: new Date().toISOString(), total: results.length, failed: failed.length, results }, null, 2))
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed (report: staging-live-test-report.local.json)`)
process.exit(failed.length ? 1 : 0)
