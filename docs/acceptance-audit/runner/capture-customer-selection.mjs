// Screenshots and checks of the customer picker and the Add Goods customer context (6 Dec 2026), as Turkey staff,
// at desktop and tablet sizes: suggestions for similar names, keyboard choice, the orders / goods panel, linking an
// order, the empty and error states, and Create Shipment. Page errors, 5xx and horizontal overflow are reported.
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { EVIDENCE, accPassword, db, state } from './lib.mjs'

const BASE = 'http://127.0.0.1:5177'
const out = join(EVIDENCE, 'screens', 'customer-selection'); mkdirSync(out, { recursive: true })
const sizes = { desktop: { width: 1366, height: 900 }, tablet: { width: 768, height: 1024 } }
const problems = []
const checks = []
const expect = (name, ok, detail = '') => { checks.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`) }

const browser = await chromium.launch()
for (const [size, viewport] of Object.entries(sizes)) {
  const ctx = await browser.newContext({ viewport, colorScheme: 'light' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => problems.push(`${size} pageerror ${e.message}`))
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) problems.push(`${size} ${r.status()} ${r.url()}`) })
  const shot = async (name) => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    if (overflow > 2) problems.push(`${size} ${name}: page is ${overflow}px wider than the screen`)
    await page.screenshot({ path: join(out, `${size}-${name}.png`) })
  }

  await page.goto(`${BASE}/login`)
  await page.getByPlaceholder('you@company.local').fill(state.users.turkey1.email)
  await page.locator('input[type="password"]').fill(accPassword())
  await page.getByRole('button', { name: /sign in/i }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 })

  await page.goto(`${BASE}/turkey-receiving`)
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.getByRole('button', { name: 'Receive Goods' }).first().click()
  const input = page.locator('[data-testid="receiving-customer"] input[role="combobox"]')
  await input.waitFor()
  await input.focus()
  await page.waitForTimeout(700)
  await shot('01-picker-recent')

  // Similar names: all three are offered, each with its own code and phone.
  await input.fill('Zaher Haddad')
  await page.waitForTimeout(900)
  const options = page.getByRole('listbox', { name: 'Customers' }).getByRole('option')
  const texts = await options.allInnerTexts()
  expect(`${size}: similar names all offered`, ['C-030', 'C-031', 'C-032'].every((c) => texts.some((t) => t.includes(c))), texts.map((t) => t.split('\n')[0]).join(' | '))
  expect(`${size}: exact name first`, (texts[0] ?? '').includes('C-030'))
  await shot('02-picker-similar-names')

  // Keyboard: ↓ then ↑ returns to the first, Enter chooses it.
  await input.press('ArrowDown'); await input.press('ArrowUp'); await input.press('Enter')
  await page.locator('.cgc-shell').waitFor({ timeout: 10_000 })
  await page.waitForTimeout(900)
  const panelText = await page.locator('.cgc-shell').innerText()
  expect(`${size}: context lists the customer’s orders`, /Customer’s orders and goods/i.test(panelText))
  expect(`${size}: no money in the context panel`, !/\$|USD|75\.00/.test(panelText))
  await shot('03-context-orders')

  // Link a pending merchant order without leaving the form.
  await page.getByRole('button', { name: 'Use this order' }).first().click()
  const linked = page.locator('[data-testid="linked-merchant-order"]')
  await linked.waitFor({ timeout: 5000 })
  expect(`${size}: linked order banner shown`, (await linked.innerText()).includes('Linked to'))
  await linked.scrollIntoViewIfNeeded()
  await shot('04-order-linked')

  // Goods tab: stages, shared carton, inline weight action.
  await page.locator('.cgc-shell').scrollIntoViewIfNeeded()
  await page.getByRole('tab', { name: /Goods/ }).click()
  await page.waitForTimeout(400)
  const goodsText = await page.locator('.cgc-shell').innerText()
  expect(`${size}: goods stages shown`, /Weight missing/.test(goodsText) && /Waiting for shipment/.test(goodsText))
  expect(`${size}: shared carton marked, other customer’s line hidden`, /Shared carton/.test(goodsText) && !/Sons wallets/.test(goodsText))
  expect(`${size}: weight can be recorded inline`, /Record weight for this entry/.test(goodsText))
  await shot('05-context-goods')

  // Filter inside the panel.
  await page.getByLabel('Filter the customer’s records').fill('BAG-ZH-01')
  await page.waitForTimeout(300)
  const filtered = await page.locator('.cgc-shell').locator('[data-testid^="goods-"]').count()
  expect(`${size}: search narrows the goods to the bag`, filtered === 1, `${filtered} shown`)
  await page.getByLabel('Filter the customer’s records').fill('')

  // Change the customer → empty result state.
  await page.locator('[data-testid="receiving-customer"]').getByRole('button', { name: 'Change' }).click()
  await input.fill('zzzz-nobody')
  await page.waitForTimeout(900)
  expect(`${size}: empty state`, (await page.getByText(/No customer matches/).count()) > 0)
  await shot('06-picker-empty')

  // Error state: the lookup fails, then Try again recovers.
  await page.route('**/api/customers/lookup**', (route) => route.abort())
  await input.fill('Haddad Z')
  await page.getByText('Customers could not be loaded.').waitFor({ timeout: 8000 }).catch(() => {})
  expect(`${size}: error state with retry`, (await page.getByText('Customers could not be loaded.').count()) > 0)
  await shot('07-picker-error')
  await page.unroute('**/api/customers/lookup**')
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.waitForTimeout(1200)
  expect(`${size}: retry recovers`, (await page.getByRole('listbox', { name: 'Customers' }).getByRole('option').count()) > 0)
  await page.keyboard.press('Escape')

  // Shared carton lines use the same picker.
  await page.getByRole('switch').click()
  const line0 = page.locator('[data-testid="receiving-line-0-customer"] input[role="combobox"]')
  await line0.fill('71 333')
  await page.waitForTimeout(900)
  expect(`${size}: shared-carton line finds the customer by phone`, ((await page.getByRole('listbox', { name: 'Customers' }).getByRole('option').allInnerTexts())[0] ?? '').includes('C-031'))
  await shot('08-shared-carton-line-picker')
  await page.keyboard.press('Escape')

  // Create Shipment uses the same picker.
  await page.goto(`${BASE}/shipments/new`)
  await page.waitForLoadState('networkidle').catch(() => {})
  const sInput = page.locator('[data-testid="shipment-customer"] input[role="combobox"]')
  await sInput.fill('C-03')
  await page.waitForTimeout(900)
  expect(`${size}: create shipment picker finds by code`, (await page.getByRole('listbox', { name: 'Customers' }).getByRole('option').count()) >= 3)
  await shot('09-create-shipment-picker')
  await sInput.press('Enter')
  await page.waitForTimeout(800)
  await shot('10-create-shipment-selected')

  await ctx.close()
}
await browser.close()
await db.$disconnect()
console.log(checks.join('\n'))
console.log(problems.length ? `PROBLEMS:\n${problems.join('\n')}` : 'no page errors, no 5xx, no horizontal overflow')
