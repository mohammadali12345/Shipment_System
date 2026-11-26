// Browser check of the Customer 360 additions (Owner and Turkey staff): Returns & credits, Timeline, shared cartons
// in Goods received, receiving drawer in place, unused credit. Desktop 1366 and tablet 1024/768. Screens → evidence.
import { chromium } from '@playwright/test'
import { join } from 'node:path'
import { EVIDENCE, accPassword, db, state } from './lib.mjs'

const BASE = 'http://127.0.0.1:5177'
const out = join(EVIDENCE, 'screens')
const C = state.customers
const browser = await chromium.launch()
const errors = []
async function session(userKey, width, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height } })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${userKey}@${width}: ${e.message}`))
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) errors.push(`${userKey}@${width}: ${r.status()} ${r.url()}`) })
  await page.goto(`${BASE}/login`)
  await page.getByPlaceholder('you@company.local').fill(state.users[userKey].email)
  await page.locator('input[type="password"]').fill(accPassword())
  await page.getByRole('button', { name: /sign in/i }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'))
  await page.waitForLoadState('networkidle') // the app redirects once after sign-in
  return { page, ctx }
}
const shot = (page, name) => page.screenshot({ path: join(out, `${name}.png`), fullPage: true })

{
  const { page, ctx } = await session('owner', 1366)
  // c6: goods returns (G1, G2) and unused credit?
  await page.goto(`${BASE}/customers/${C.c6.id}?tab=returns`)
  await page.getByText('Goods returns and refunds').waitFor()
  await page.getByText('GR-0001').first().waitFor()
  console.log('c6 returns:', (await page.locator('li', { hasText: 'GR-0002' }).first().innerText()).replace(/\n+/g, ' | '))
  await shot(page, '60-c360-c6-returns-credits')
  await page.getByRole('button', { name: 'Open return' }).first().click()
  await page.getByText('Goods returns to the merchant').waitFor()
  console.log('drawer opened in place, url:', new URL(page.url()).pathname + new URL(page.url()).search)
  await page.keyboard.press('Escape')
  // c5: credit notes
  await page.goto(`${BASE}/customers/${C.c5.id}?tab=returns`)
  await page.getByText(/CN-\d+/).first().waitFor()
  console.log('c5 credit notes:', await page.getByText(/CN-\d+/).count())
  await shot(page, '61-c360-c5-credit-notes')
  // c6 timeline, money filter
  await page.goto(`${BASE}/customers/${C.c6.id}?tab=timeline`)
  await page.getByRole('tab', { name: 'Everything' }).waitFor()
  await page.locator('ol li ul li').first().waitFor()
  console.log('c6 timeline events (all):', await page.locator('ol li ul li').count())
  await page.getByRole('tab', { name: 'Money' }).click()
  console.log('c6 timeline events (money):', await page.locator('ol li ul li').count())
  await shot(page, '62-c360-c6-timeline-money')
  // c4 goods received: shared carton badge, unused credit on overview (c5 has credit)
  await page.goto(`${BASE}/customers/${C.c4.id}?tab=receivings`)
  await page.getByText('Shared carton').first().waitFor()
  console.log('c4 shared badges:', await page.getByText('Shared carton').count())
  await page.goto(`${BASE}/customers/${C.c5.id}`)
  await page.getByText('Money Overview').waitFor()
  await page.getByText('Credit available on the account').waitFor({ timeout: 10_000 }).catch(() => {})
  const credit = page.getByText('Credit available on the account')
  console.log('c5 unused credit shown:', await credit.count() ? (await credit.innerText()).replace(/\s+/g, ' ') : 'no')
  await shot(page, '63-c360-c5-overview-credit')
  await ctx.close()
}
for (const [w, h] of [[1024, 768], [768, 1024]]) {
  const { page, ctx } = await session('owner', w, h)
  await page.goto(`${BASE}/customers/${C.c6.id}?tab=timeline`)
  try { await page.locator('ol li ul li').first().waitFor({ timeout: 20_000 }) } catch { await shot(page, `64-c360-timeline-tablet-${w}-FAILED`); console.log(`tablet ${w}: timeline not visible`); console.log((await page.locator('main').innerText()).slice(0, 600)); await ctx.close(); continue }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  console.log(`tablet ${w}x${h}: horizontal page overflow ${overflow}px`)
  await shot(page, `64-c360-timeline-tablet-${w}`)
  await ctx.close()
}
{
  const { page, ctx } = await session('turkey1', 1366)
  await page.goto(`${BASE}/customers/${C.c6.id}?tab=timeline`)
  try { await page.locator('ol li ul li').first().waitFor({ timeout: 20_000 }) } catch { await shot(page, '65-c360-turkey-FAILED'); console.log('turkey main:', (await page.locator('main').innerText()).slice(0, 800)) }
  const money = await page.getByRole('tab', { name: 'Money' })
  await money.click()
  console.log('turkey sees money events:', await page.locator('ol li ul li').count())
  await ctx.close()
}
console.log('page errors / 5xx:', errors.length ? errors : 'none')
await browser.close()
await db.$disconnect()
