// Screens changed on 9 Dec 2026: the simpler New Customer Order form, linking received goods to a customer order that
// has no merchant order, parcel numbers that run on per customer, Delete order, and choosing several waiting goods in
// Create Shipment. Acceptance database only (127.0.0.1:5437/ship_erp_acceptance_test).
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { EVIDENCE, accPassword, assertIsolated, call, login, ok, state } from './lib.mjs'

await assertIsolated()
const BASE = 'http://127.0.0.1:5177'
const out = join(EVIDENCE, 'screens', 'orders-2026-12-09'); mkdirSync(out, { recursive: true })
const problems = []
const log = (...a) => console.log(...a)

// A fresh customer with one order and no merchant order, made through the API as the owner.
await login('owner', state.users.owner.email)
const stamp = Date.now().toString(36).slice(-5)
const customer = await ok('owner', 'POST', '/customers', { name: `Acc Orders Check ${stamp}`, phone: '+96170111222', clientMutationId: `ord-c-${stamp}` })
const order = await ok('owner', 'POST', '/customer-orders', { customerId: customer.id, clientMutationId: `ord-o-${stamp}` })
log('order', order.orderNumber, 'description:', JSON.stringify(order.description), 'currency:', order.goodsCurrency?.code)

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, colorScheme: 'light' })
const page = await ctx.newPage()
page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`))
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) problems.push(`${r.status()} ${r.url()}`) })
await page.goto(`${BASE}/login`)
await page.getByPlaceholder('you@company.local').fill(state.users.owner.email)
await page.locator('input[type="password"]').fill(accPassword())
await page.getByRole('button', { name: /sign in/i }).click()
await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 })

// 1. New Customer Order form.
await page.goto(`${BASE}/customer-orders`)
await page.waitForLoadState('networkidle').catch(() => {})
await page.getByRole('button', { name: /new (customer )?order/i }).first().click()
await page.waitForTimeout(700)
const drawer = await page.locator('[role="dialog"]').last().innerText()
log('form: notes field', /\bNotes\b/.test(drawer), '| currency select', /— none —/.test(drawer), '| USD label', /USD/.test(drawer), '| description optional', /Optional/.test(drawer))
await page.screenshot({ path: join(out, '1-new-order-form.png') })
await page.keyboard.press('Escape')

// 2. Receiving Goods: the customer's order shows with "Use this order" although it has no merchant order.
await page.goto(`${BASE}/turkey-receiving`, { waitUntil: 'networkidle' }).catch(() => {})
await page.evaluate(() => localStorage.clear())
await page.getByRole('button', { name: /add goods|receive goods|new receiving/i }).first().click()
await page.waitForTimeout(700)
const picker = page.getByTestId('receiving-customer').locator('input').first()
await picker.fill(customer.name)
await page.waitForTimeout(1200)
await page.getByRole('option', { name: new RegExp(customer.name) }).first().click()
await page.waitForTimeout(1500)
const linkBtn = page.getByTestId(`link-order-${order.orderNumber}`)
log('order visible in receiving:', await linkBtn.isVisible())
await page.screenshot({ path: join(out, '2-receiving-order-without-merchant.png') })
await linkBtn.click()
await page.waitForTimeout(400)
log('linked banner:', await page.getByTestId('linked-customer-order').isVisible())
const parcelsHint = await page.locator('text=/Numbered #\\d+/').first().innerText().catch(() => '')
log('parcel numbering hint:', parcelsHint)
await page.getByTestId('linked-customer-order').scrollIntoViewIfNeeded()
await page.screenshot({ path: join(out, '3-receiving-linked-to-order.png') })
await browser.close()

// 3. Save two entries for that order through the API (3 parcels, then 2) and read the order back.
const merchant = state.merchants.m1.id
const gt = (await ok('owner', 'GET', '/goods-types')).find?.((g) => g.active) ?? (await ok('owner', 'GET', '/goods-types')).data?.[0]
const usd = (await ok('owner', 'GET', '/currencies')).find?.((c) => c.code === 'USD') ?? (await ok('owner', 'GET', '/currencies')).data?.find((c) => c.code === 'USD')
for (const [i, parcels] of [[1, 3], [2, 2]]) {
  await ok('owner', 'POST', '/receivings', { customerId: customer.id, merchantId: merchant, goodsTypeId: gt.id, description: `check ${i}`, parcels, pieces: parcels, weightKg: '5', goodsInvoiceValue: '50', goodsCurrencyId: usd.id, customerOrderId: order.id, clientMutationId: `ord-r${i}-${stamp}` })
}
const detail = await ok('owner', 'GET', `/customer-orders/${order.id}`)
log('order status:', detail.status, '| direct goods:', detail.receivings.map((r) => `${r.receivingNumber} #${r.customerParcelSeq} x${r.parcels}`).join(', '))

const b2 = await chromium.launch()
const p2 = await (await b2.newContext({ viewport: { width: 1366, height: 900 }, colorScheme: 'light' })).newPage()
p2.on('pageerror', (e) => problems.push(`pageerror ${e.message}`))
await p2.goto(`${BASE}/login`)
await p2.getByPlaceholder('you@company.local').fill(state.users.owner.email)
await p2.locator('input[type="password"]').fill(accPassword())
await p2.getByRole('button', { name: /sign in/i }).click()
await p2.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 })
await p2.goto(`${BASE}/customer-orders/${order.id}`)
await p2.waitForLoadState('networkidle').catch(() => {})
await p2.waitForTimeout(800)
log('order page: direct goods section', await p2.getByTestId('order-direct-goods').isVisible(), '| delete button', await p2.getByTestId('delete-order').isVisible())
await p2.screenshot({ path: join(out, '4-order-page.png'), fullPage: true })

// 4. Create Shipment: both waiting entries can be chosen at once.
await p2.goto(`${BASE}/shipments/new`)
await p2.waitForLoadState('networkidle').catch(() => {})
const sp = p2.getByTestId('shipment-customer').locator('input').first()
await sp.fill(customer.name)
await p2.waitForTimeout(1200)
await p2.getByRole('option', { name: new RegExp(customer.name) }).first().click()
await p2.waitForTimeout(1500)
const boxes = p2.getByTestId('pending-goods').getByRole('checkbox')
log('waiting goods listed:', await boxes.count())
await p2.getByRole('button', { name: 'Select all' }).click()
await p2.waitForTimeout(300)
log('create button:', await p2.getByRole('button', { name: /Create \d+ Shipments|Create Shipment/ }).first().innerText())
await p2.screenshot({ path: join(out, '5-create-shipment-multi.png'), fullPage: true })
await p2.getByRole('button', { name: /Create 2 Shipments/ }).click()
await p2.waitForURL((u) => u.pathname === '/shipments', { timeout: 20_000 }).catch(() => problems.push('no redirect after creating shipments'))
const made = await ok('owner', 'GET', `/shipments?customerId=${customer.id}&pageSize=10`)
log('shipments created for the customer:', (made.data ?? made).length, '| order status now:', (await ok('owner', 'GET', `/customer-orders/${order.id}`)).status)

// 5. Delete: an order with goods is refused; an empty one is deleted.
const empty = await ok('owner', 'POST', '/customer-orders', { customerId: customer.id, clientMutationId: `ord-e-${stamp}` })
const delRes = await call('owner', 'DELETE', `/customer-orders/${order.id}`)
log('delete with goods:', delRes.status, delRes.code ?? delRes.body?.error?.code)
await p2.goto(`${BASE}/customer-orders/${empty.id}`)
await p2.waitForLoadState('networkidle').catch(() => {})
await p2.getByTestId('delete-order').click()
await p2.waitForTimeout(300)
await p2.screenshot({ path: join(out, '6-delete-confirm.png') })
await p2.getByRole('button', { name: 'Delete order' }).last().click()
await p2.waitForURL((u) => u.pathname === '/customer-orders', { timeout: 10_000 }).catch(() => problems.push('no redirect after delete'))
log('after delete at:', new URL(p2.url()).pathname)
await b2.close()
console.log('problems:', problems)
process.exit(0)
