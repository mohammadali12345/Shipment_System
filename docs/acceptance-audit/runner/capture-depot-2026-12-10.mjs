// Depot workspace (10 Dec 2026) worked through the screens as depot staff, then as supervisor: plan a driver before
// arrival, mark arrived, count 27 of 277, escalate, resolve, assign, prepare a batch, hand over exact cartons, receive
// goods back with their condition. Acceptance database only (127.0.0.1:5437/ship_erp_acceptance_test).
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { EVIDENCE, accPassword, assertIsolated, db, login, ok, state } from './lib.mjs'

await assertIsolated()
const BASE = 'http://127.0.0.1:5177'
const out = join(EVIDENCE, 'screens', 'depot-2026-12-10'); mkdirSync(out, { recursive: true })
const problems = []
const log = (...a) => console.log(...a)
for (const k of ['owner', 'turkey1', 'lebanon1']) await login(k, state.users[k].email)

// A load on the way, two days late: 27 cartons for one customer and 250 for another.
const stamp = Date.now().toString(36).slice(-5)
const load = await ok('turkey1', 'POST', '/loads', { method: 'LAND', origin: 'Mersin', destination: 'Beirut', clientMutationId: `dep-l-${stamp}` })
const ships = []
for (const [name, parcels] of [['Small', 27], ['Large', 250]]) {
  const c = await ok('owner', 'POST', '/customers', { name: `Acc Depot ${name} ${stamp}`, phone: '+96170111222', address: 'Hamra Street, building 4', areaId: state.areas.Beirut, landShippingRatePerKg: '2.00', clientMutationId: `dep-c-${name}-${stamp}` })
  const r = await ok('turkey1', 'POST', '/receivings', { customerId: c.id, merchantId: state.merchants.m1.id, goodsTypeId: state.goodsTypes[0].id, goodsCurrencyId: state.cur.USD, parcels, pieces: parcels, weightKg: String(parcels), goodsInvoiceValue: '300.00', description: 'Shirts', clientMutationId: `dep-r-${name}-${stamp}` })
  ships.push(await ok('turkey1', 'POST', `/receivings/${r.id}/create-shipment`, { method: 'LAND', shippingCurrencyId: state.cur.USD, clientMutationId: `dep-s-${name}-${stamp}` }))
}
await ok('turkey1', 'POST', '/shipments/assign-load', { shipmentIds: ships.map((s) => s.id), loadId: load.id })
for (const status of ['LOADING', 'ON_THE_WAY']) await ok('turkey1', 'PATCH', `/loads/${load.id}/status`, { status })
await db.load.update({ where: { id: load.id }, data: { estimatedArrivalDate: new Date(Date.now() - 2 * 86400000) } })
log('load', load.loadNumber, ships.map((s) => s.shipmentNumber).join(' '))

const browser = await chromium.launch()
async function signIn(key, viewport = { width: 1440, height: 950 }) {
  const ctx = await browser.newContext({ viewport, colorScheme: 'light' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => problems.push(`${key} pageerror ${e.message}`))
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('/auth/')) problems.push(`${key} ${r.status()} ${r.url()}`) })
  await page.goto(`${BASE}/login`)
  await page.getByPlaceholder('you@company.local').fill(state.users[key].email)
  await page.locator('input[type="password"]').fill(accPassword())
  await page.getByRole('button', { name: /sign in/i }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 })
  return page
}
const shot = async (page, name) => { await page.waitForTimeout(700); await page.screenshot({ path: join(out, `${name}.png`) }) }
const loadUrl = `${BASE}/depot?tab=loads&load=${load.id}`
const p = await signIn('lebanon1')
const btn = (name, scope = p) => scope.getByRole('button', { name, exact: true })
const dialog = (page = p) => page.getByRole('dialog').last()
const closed = (page = p) => page.getByRole('dialog').waitFor({ state: 'detached', timeout: 20_000 })
const counts = async (page = p) => (await page.getByRole('group', { name: 'Carton counts' }).innerText()).replace(/\s+/g, ' ')

// 1–2. The late load is visible before it arrives; a driver is planned; it is marked arrived and counted.
await p.goto(loadUrl); await btn('Mark arrived').waitFor(); await shot(p, '1-load-before-arrival')
await p.getByLabel('Select all').check(); await btn(/^Plan driver/).click()
await dialog().getByText('Suggested').first().waitFor(); await shot(p, '2-plan-driver-suggestions')
const driverName = (await dialog().getByRole('radio').first().innerText()).split('\n')[0]
await dialog().getByRole('radio').first().click(); await btn('Plan Driver', dialog()).click(); await closed()
await p.getByText(`${driverName} (planned)`).first().waitFor()
await btn('Mark arrived').click(); await btn('Start Unloading').waitFor({ timeout: 30_000 })
for (const [s, n] of [[ships[0], 27], [ships[1], 0]]) {
  await p.getByRole('row', { name: new RegExp(s.shipmentNumber) }).getByRole('button', { name: 'Count' }).click()
  await dialog().getByLabel('Cartons counted').fill(String(n)); await btn('Save count', dialog()).click(); await closed()
}
await btn('Escalate').waitFor()
log('counts:', await counts()); log('staff can verify:', await btn('Complete verification').count(), '| can resolve:', await btn('Resolve').count())
await btn('Escalate').click(); await p.getByText('With supervisor', { exact: true }).waitFor(); await shot(p, '3-count-27-of-277')
await btn('Start Unloading').click(); await btn('Mark Ready for Delivery').click(); await btn('Mark Ready for Delivery').waitFor({ state: 'detached' })
await p.getByRole('checkbox', { name: 'Select all' }).check(); await btn(/^Assign driver/).click()
await dialog().getByRole('radio', { name: new RegExp(driverName) }).click(); await btn('Assign Driver', dialog()).click(); await closed()

// 4–5. Customer search, driver card, batch and handover of the exact cartons.
await p.goto(`${BASE}/depot?tab=customers`); await p.getByPlaceholder(/Customer name, code/).fill(ships[0].shipmentNumber)
await p.getByRole('region', { name: new RegExp(`Acc Depot Small ${stamp}`) }).waitFor(); await shot(p, '4-customer-search')
await p.goto(`${BASE}/depot?tab=drivers`); await p.getByPlaceholder(/Driver, area/).fill(stamp)
const card = p.getByRole('region', { name: `Driver ${driverName}` })
const small = await db.delivery.findFirstOrThrow({ where: { shipmentId: ships[0].id } })
await card.getByRole('checkbox', { name: `Select ${small.deliveryNumber}`, exact: true }).check(); await shot(p, '5-driver-board')
await btn('Prepare batch', card).click()
const batchRow = card.getByText(`In DB-`, { exact: false }).first(); await batchRow.waitFor()
const batchNo = (await batchRow.innerText()).replace('In ', '')
await card.locator('div').filter({ hasText: batchNo }).getByRole('button', { name: 'Hand over batch' }).last().click()
await dialog().getByRole('checkbox').check(); await shot(p, '6-handover-cartons')
await btn(/^Hand over 27/, dialog()).click(); await closed(); await card.getByText('With the driver', { exact: true }).first().waitFor()
const line = await db.depotBatchLine.findFirstOrThrow({ where: { deliveryId: small.id } })
log('cartons recorded:', line.cartons.length, line.cartons[0], '-', line.cartons.at(-1))

// 6. Goes out, fails, comes back damaged.
for (const body of [{ status: 'OUT_FOR_DELIVERY' }, { status: 'FAILED', reason: 'Customer not home' }]) await ok('lebanon1', 'PATCH', `/deliveries/${small.id}/status`, body)
await p.goto(`${BASE}/depot?tab=returns`)
await p.getByRole('listitem').filter({ hasText: small.deliveryNumber }).getByRole('button', { name: 'Receive back' }).click()
await dialog().getByLabel('Condition').selectOption('DAMAGED'); await dialog().getByLabel(/Why they came back/).fill('Boxes are wet'); await shot(p, '7-receive-back')
await btn('Receive back', dialog()).click(); await closed(); await p.getByText('Boxes are wet').first().waitFor(); await shot(p, '8-returns-history')
for (const status of ['pending', 'dispatched', 'late', 'failed', 'returned', 'delivered']) { await p.goto(`${BASE}/depot?tab=deliveries&status=${status}`); await p.waitForLoadState('networkidle') }
await p.goto(`${BASE}/depot?tab=deliveries&status=failed`); await shot(p, '9-deliveries-failed')
await p.goto(`${BASE}/depot`); await p.getByRole('region', { name: 'Work for today' }).waitFor(); await shot(p, '10-today')

// 7. No costs or profit on the load page for depot staff.
await p.goto(`${BASE}/loads/${load.id}`); await p.getByText('Load Metrics').waitFor(); await p.waitForTimeout(1000)
log('staff sees profit:', await p.getByText(/Profitab|^Profit$|Shipping Income/).count()); await shot(p, '11-load-page-staff')

// 8. Supervisor: resolves, gives the load to a worker, verifies.
const s = await signIn('owner'); await s.goto(loadUrl); await btn('Resolve', s).first().waitFor(); await shot(s, '12-supervisor')
log('verify disabled with discrepancies:', await btn('Complete verification', s).isDisabled())
await s.getByLabel('Given to').selectOption(state.users.lebanon1.id); await s.getByText('Load given to the depot worker.').first().waitFor()
while (await btn('Resolve', s).count()) {
  const n = await btn('Resolve', s).count()
  await btn('Resolve', s).first().click(); await dialog(s).getByRole('textbox').fill('Supplier will send the rest'); await btn('Confirm', dialog(s)).click(); await closed(s)
  await s.waitForFunction((x) => [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Resolve').length < x, n)
}
await btn('Complete verification', s).click(); await s.getByText(/^Verified by/).waitFor(); await s.getByText(/Who did what/).click(); await s.getByText(/Who did what/).scrollIntoViewIfNeeded(); await shot(s, '13-verified-history')
await s.goto(`${BASE}/loads/${load.id}`); await s.getByText('Load Metrics').waitFor(); await s.waitForTimeout(1000); log('owner sees profit:', await s.getByText(/Profitab|^Profit$|Shipping Income/).count())

// Phone size.
const m = await signIn('lebanon1', { width: 390, height: 844 })
for (const tab of ['today', 'loads', 'customers', 'drivers', 'deliveries', 'returns']) {
  await m.goto(`${BASE}/depot?tab=${tab}`); await m.waitForLoadState('networkidle'); await shot(m, `phone-${tab}`)
  const over = await m.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  if (over > 1) problems.push(`phone ${tab}: page is ${over}px too wide`)
}
log('problems:', problems.length ? problems : 'none')
await browser.close(); await db.$disconnect()
