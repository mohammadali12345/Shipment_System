// Saves screenshots of the audited records, signed in as each role, from the acceptance UI (127.0.0.1:5177 → API 3014).
import { chromium } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EVIDENCE, accPassword, db, state } from './lib.mjs'

const BASE = 'http://127.0.0.1:5177'
const out = join(EVIDENCE, 'screens'); mkdirSync(out, { recursive: true })
const o3 = state.orders.o3.id
const o6 = (await db.customerOrder.findFirst({ where: { customer: { code: 'C-028' } } })).id
const plan = {
  owner: [
    ['01-owner-dashboard', '/'],
    ['02-order-workspace-o3-deposit', `/customer-orders/${o3}/workspace`],
    ['03-order-CO-0006-deposit-money', `/customer-orders/${o6}`],
    ['04-customer-c2-deliveries', `/customers/${state.customers.c2.id}?tab=deliveries`],
    ['05-customer-c3-deliveries', `/customers/${state.customers.c3.id}?tab=deliveries`],
    ['06-shipment-credit-notes', `/shipments/${state.shp.s5a.id}`],
    ['07-customer-c5-statement-tab', `/customers/${state.customers.c5.id}?tab=payments`],
    ['08-goods-returns-g1', `/turkey-receiving?receiving=${state.gr.g1}`],
    ['09-goods-returns-g2-customer-bears', `/turkey-receiving?receiving=${state.gr.g2}`],
    ['10-goods-returns-shared-company-absorbs', `/turkey-receiving?receiving=${state.gr.g3}`],
  ],
  turkey1: [['10-turkey-workspace', '/work/turkey'], ['11-shared-carton-split', `/turkey-receiving?receiving=${state.rcv.shared.id}`], ['12-screen-shared-carton-two-merchants', `/turkey-receiving?receiving=${state.rcv.uiShared.id}`]],
  lebanon1: [['20-lebanon-workspace', '/work/lebanon'], ['21-deliveries-deposit-door', '/deliveries?q=SHP-00032']],
  finance: [['30-finance-workspace', '/work/finance'], ['31-finance-customers-owing', '/work/finance?queue=customers-owing']],
  d3: [['40-driver-my-deliveries', '/deliveries']],
}
const browser = await chromium.launch()
for (const [key, shots] of Object.entries(plan)) {
  const email = (state.users[key] ?? state.drivers[key]).email
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, colorScheme: 'light' })
  const page = await ctx.newPage()
  await page.goto(`${BASE}/login`)
  await page.getByPlaceholder('you@company.local').fill(email)
  await page.locator('input[type="password"]').fill(accPassword())
  await page.getByRole('button', { name: /sign in/i }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 })
  for (const [name, path] of shots) {
    await page.goto(`${BASE}${path}`)
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(1200)
    await page.screenshot({ path: join(out, `${name}.png`), fullPage: true })
    console.log('saved', name)
  }
  await ctx.close()
}
await browser.close()
await db.$disconnect()
