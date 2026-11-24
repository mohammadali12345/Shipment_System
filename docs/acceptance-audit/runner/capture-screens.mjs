// Saves screenshots of the audited records, signed in as each role, from the acceptance UI (127.0.0.1:5177 → API 3014).
import { chromium } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EVIDENCE, accPassword, db, state } from './lib.mjs'

const BASE = 'http://127.0.0.1:5177'
const out = join(EVIDENCE, 'screens'); mkdirSync(out, { recursive: true })
const order = await db.customerOrder.findFirst({ where: { customer: { code: 'C-030' } } })
const c030 = state.customers.ui.id
const load = await db.load.findFirst({ where: { loadNumber: 'SEA-0004' } })
const plan = {
  owner: [['01-owner-dashboard', '/'], ['02-order-workspace-CO', `/customer-orders/${order.id}/workspace`], ['03-customer-C030', `/customers/${c030}`], ['04-customer-c2-deliveries', `/customers/${state.customers.c2.id}?tab=deliveries`]],
  turkey1: [['10-turkey-workspace', '/work/turkey'], ['11-load-SEA-0004', `/loads/${load.id}`]],
  lebanon1: [['20-lebanon-workspace', '/work/lebanon'], ['21-lebanon-with-drivers', '/work/lebanon?queue=out']],
  finance: [['30-finance-workspace', '/work/finance'], ['31-finance-customers-owing', '/work/finance?queue=customers-owing'], ['32-cash-summary', '/cash-control']],
  d1: [['40-driver-my-deliveries', '/deliveries']],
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
