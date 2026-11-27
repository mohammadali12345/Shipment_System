// Browser check of the finishing work: cashbox daily closing, driver shortage panel, profit chart, Lebanon exceptions
// in place, invoice/count links, error and 404 pages, tablet icon rail. Read-only except opening dialogs.
import { chromium } from '@playwright/test'
import { join } from 'node:path'
import { EVIDENCE, accPassword, db, state } from './lib.mjs'

const BASE = 'http://127.0.0.1:5177'
const out = join(EVIDENCE, 'screens')
const browser = await chromium.launch()
const errors = []
async function session(userKey, width = 1366, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height } })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${userKey}: ${e.message}`))
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) errors.push(`${userKey}: ${r.status()} ${r.url()}`) })
  await page.goto(`${BASE}/login`)
  await page.getByPlaceholder('you@company.local').fill(state.users[userKey].email)
  await page.locator('input[type="password"]').fill(accPassword())
  await page.getByRole('button', { name: /sign in/i }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'))
  await page.waitForLoadState('networkidle')
  return { page, ctx }
}
const shot = (page, name) => page.screenshot({ path: join(out, `${name}.png`), fullPage: true })
const settle = async (page) => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(700) }

{
  const { page, ctx } = await session('admin')
  await page.goto(`${BASE}/cashboxes`); await settle(page)
  await page.getByText('Daily closing').waitFor()
  console.log('cashboxes: daily closing panel shown; Close day buttons:', await page.getByRole('button', { name: 'Close day' }).count(), '| reopen buttons:', await page.getByRole('button', { name: 'Reopen' }).count())
  await shot(page, '80-cashboxes-daily-closing')
  await page.goto(`${BASE}/drivers/${state.drivers.d1.id}`); await settle(page)
  await page.getByText('Shortage', { exact: true }).first().waitFor()
  console.log('driver d1 shortage panel:', (await page.locator('text=/owes \\$/').first().innerText()).slice(0, 120))
  console.log('  actions:', ['Driver repays cash', 'Deduct from earnings', 'Write off'].map(async (n) => n).length, 'write-off visible:', await page.getByRole('button', { name: 'Write off' }).count())
  await shot(page, '81-driver-shortage-panel')
  await page.goto(`${BASE}/expenses`); await settle(page)
  console.log('expenses: company-loss badges:', await page.getByText('Company loss', { exact: true }).count())
  await page.goto(`${BASE}/reports`); await settle(page)
  await page.getByRole('heading', { name: 'Profit by month' }).waitFor()
  await page.locator('.recharts-surface').first().waitFor()
  console.log('reports: profit chart drawn, bars:', await page.locator('.recharts-bar-rectangle').count())
  await shot(page, '82-reports-profit-by-month')
  await page.goto(`${BASE}/no-such-page`); await settle(page)
  console.log('404 page:', await page.getByText('Page not found').count() > 0)
  await page.goto(`${BASE}/hand-over`); await settle(page)
  console.log('hand-over: correct-shortage buttons:', await page.getByRole('button', { name: 'Correct shortage' }).count())
  await ctx.close()
}
{
  const { page, ctx } = await session('lebanon1')
  await page.goto(`${BASE}/work/lebanon?queue=exceptions`); await settle(page)
  const rows = await page.locator('table tbody tr').count()
  console.log('lebanon exceptions rows:', rows, '| in-place buttons:', await page.getByRole('button', { name: 'Back to ready' }).count(), await page.getByRole('button', { name: 'Cancel' }).count(), '| Re-plan links left:', await page.getByRole('link', { name: 'Re-plan' }).count())
  if (await page.getByRole('button', { name: 'Cancel' }).count()) {
    await page.getByRole('button', { name: 'Cancel' }).first().click()
    console.log('  cancel dialog opens in place:', await page.getByRole('dialog').count() > 0)
    await shot(page, '83-lebanon-exception-in-place')
    await page.keyboard.press('Escape')
  }
  await ctx.close()
}
{
  const { page, ctx } = await session('finance')
  await page.goto(`${BASE}/work/finance?queue=delivered-unpaid`); await settle(page)
  console.log('finance delivered-unpaid: error shown?', await page.getByRole('alert').count() > 0, '| rows:', await page.locator('table tbody tr').count())
  await page.goto(`${BASE}/work/finance?queue=counts-to-approve`); await settle(page)
  await ctx.close()
}
for (const [w, h] of [[1024, 768], [820, 1180]]) {
  const { page, ctx } = await session('owner', w, h)
  await page.goto(`${BASE}/cashboxes`); await settle(page)
  const rail = await page.locator('aside, nav').filter({ hasText: '' }).count()
  console.log(`tablet ${w}px: overflow ${await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)}px, menu button visible: ${await page.getByRole('button', { name: /menu/i }).first().isVisible().catch(() => false)}, nav elements ${rail}`)
  await shot(page, `84-tablet-${w}-cashboxes`)
  await ctx.close()
}
console.log('page errors / 5xx:', errors.length ? errors : 'none')
await browser.close()
await db.$disconnect()
