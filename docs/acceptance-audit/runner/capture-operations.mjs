// Screenshots of the 3 Dec 2026 operations screens, per role, at desktop / tablet / phone sizes, from the acceptance UI
// (127.0.0.1:5177 → API 3014). Page errors and failed API calls are logged so a broken screen fails visibly.
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { EVIDENCE, accPassword, db, state } from './lib.mjs'

const BASE = 'http://127.0.0.1:5177'
const out = join(EVIDENCE, 'screens', 'operations'); mkdirSync(out, { recursive: true })
const load = await db.load.findFirst({ where: { shipments: { some: { customerId: { in: Object.values(state.customers).map((c) => c.id) } } } }, orderBy: { createdAt: 'desc' } })
const sizes = { desktop: { width: 1366, height: 900 }, tablet: { width: 768, height: 1024 }, phone: { width: 375, height: 812 } }
const plan = [
  ['owner', 'desktop', [['01-depot', '/depot'], ['02-load-transport', `/loads/${load.id}`], ['03-deliveries', '/deliveries']]],
  ['lebanon1', 'tablet', [['10-depot-tablet', '/depot'], ['11-deliveries-tablet', '/deliveries']]],
  ['turkey1', 'desktop', [['20-receiving-goods-cost', `/turkey-receiving?receiving=${state.gca?.single?.receivingId ?? ''}`]]],
  ['finance', 'desktop', [['30-customer-c4', `/customers/${state.customers.c4.id}`]]],
  ['d1', 'phone', [['40-driver-cards-phone', '/deliveries']]],
]
const problems = []
const browser = await chromium.launch()
for (const [key, size, shots] of plan) {
  const email = (state.users[key] ?? state.drivers[key]).email
  const ctx = await browser.newContext({ viewport: sizes[size], colorScheme: 'light', ...(size === 'phone' ? { isMobile: true, hasTouch: true } : {}) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => problems.push(`${key} pageerror ${e.message}`))
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) problems.push(`${key} ${r.status()} ${r.url()}`) })
  await page.goto(`${BASE}/login`)
  await page.getByPlaceholder('you@company.local').fill(email)
  await page.locator('input[type="password"]').fill(accPassword())
  await page.getByRole('button', { name: /sign in/i }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 })
  for (const [name, path] of shots) {
    await page.goto(`${BASE}${path}`)
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(1200)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    if (overflow > 2) problems.push(`${key} ${name}: page is ${overflow}px wider than the screen`)
    const text = await page.evaluate(() => document.body.innerText)
    await page.screenshot({ path: join(out, `${name}.png`), fullPage: true })
    console.log('saved', name, size, `| ${text.replace(/\s+/g, ' ').slice(0, 160)}`)
  }
  await ctx.close()
}
await browser.close()
await db.$disconnect()
console.log(problems.length ? `PROBLEMS:\n${problems.join('\n')}` : 'no page errors, no 5xx, no horizontal overflow')
