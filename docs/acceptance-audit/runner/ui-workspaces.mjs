// Browser check of the connected department workflows: scan box (Turkey, Lebanon), refund queues (Finance; Owner),
// queue error states, record links. Creates one pending goods return through the API (no money moves).
import { chromium } from '@playwright/test'
import { join } from 'node:path'
import { API, EVIDENCE, accPassword, db, login, state } from './lib.mjs'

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
const scan = async (page, code) => {
  const box = page.locator('input[name="scan"]')
  await box.fill(code)
  await box.press('Enter')
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(600)
  return new URL(page.url()).pathname + new URL(page.url()).search
}

// Turkey: scan a receiving number → drawer; customer link inside the drawer.
{
  const { page, ctx } = await session('turkey1')
  await page.goto(`${BASE}/work/turkey`)
  await page.locator('input[name="scan"]').waitFor()
  console.log('turkey scan receiving →', await scan(page, state.rcv.r1a.number))
  await page.getByText('Goods received in Turkey', { exact: true }).waitFor()
  console.log('drawer customer is a link:', await page.locator('[role="dialog"] a[href^="/customers/"]').count() > 0)
  await shot(page, '70-turkey-scan-opens-receiving')
  await page.goto(`${BASE}/work/turkey`)
  await page.locator('input[name="scan"]').waitFor()
  console.log('turkey scan unknown →', await scan(page, 'NO-SUCH-CODE'), '| toast:', await page.getByText('Nothing found for').count() > 0)
  await ctx.close()
}
// Lebanon: scan a shipment number → shipment page.
{
  const { page, ctx } = await session('lebanon1')
  await page.goto(`${BASE}/work/lebanon`)
  await page.locator('input[name="scan"]').waitFor()
  console.log('lebanon scan shipment →', await scan(page, state.shp.s6.number ?? ''))
  await ctx.close()
}
// Finance: queues, refunds-to-collect (empty after the audit), delivered-unpaid shows a real message.
{
  const { page, ctx } = await session('finance')
  await page.goto(`${BASE}/work/finance?queue=refunds-to-collect`)
  await page.getByText('Merchant refunds to collect').first().waitFor()
  await page.getByText('No merchant refund is outstanding.').waitFor()
  console.log('finance refunds queue: shown, empty message ok; refunds-to-approve visible to finance:', await page.getByText('Refunds to approve').count() > 0)
  await page.goto(`${BASE}/work/finance?queue=delivered-unpaid`)
  await page.waitForLoadState('networkidle'); await page.waitForTimeout(800)
  const alert = page.getByRole('alert')
  console.log('finance delivered-unpaid:', (await alert.count()) ? `error shown: "${(await alert.first().innerText()).slice(0, 90)}"` : (await page.getByText('All done').count() ? 'shows All done' : 'list shown'))
  await shot(page, '71-finance-delivered-unpaid')
  await ctx.close()
}
// Owner: a pending refund appears in "Refunds to approve" with in-place actions (nothing is approved here).
{
  const { token } = await login('turkey1', state.users.turkey1.email)
  const g = await (await fetch(`${API}/receivings/${state.gr.g1}/goods-returns`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ returnedValue: '5.00', reason: 'Screen test — waiting for a decision' }) })).json()
  const { page, ctx } = await session('owner')
  await page.goto(`${BASE}/work/finance?queue=refunds-to-approve`)
  await page.getByText(g.returnNumber).first().waitFor()
  console.log('owner refunds-to-approve shows', g.returnNumber, '| Approve button:', await page.getByRole('button', { name: 'Approve refund' }).count())
  await shot(page, '72-owner-refunds-to-approve')
  await ctx.close()
  const t2 = (await login('owner', state.users.owner.email)).token
  await fetch(`${API}/receivings/goods-returns/${g.id}/physical`, { method: 'POST', headers: { authorization: `Bearer ${(await login('turkey1', state.users.turkey1.email)).token}`, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'CANCELLED', note: 'Screen test cleanup' }) })
  void t2
}
// Tablet widths: finance workspace and deliveries board do not overflow the page.
for (const [w, h] of [[1024, 768], [768, 1024]]) {
  const { page, ctx } = await session('finance', w, h)
  await page.goto(`${BASE}/work/finance`)
  await page.waitForLoadState('networkidle'); await page.waitForTimeout(500)
  console.log(`finance workspace ${w}px overflow:`, await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
  await shot(page, `73-finance-workspace-${w}`)
  await ctx.close()
}
console.log('page errors / 5xx:', errors.length ? errors : 'none')
await browser.close()
await db.$disconnect()
