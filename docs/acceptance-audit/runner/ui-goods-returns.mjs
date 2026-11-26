// Browser check of the goods-returns panel (owner): record a return through the screen, see the role-gated actions,
// reject the refund (posts nothing), and confirm on-screen refusals. Screenshots go to evidence/screens.
import { chromium } from '@playwright/test'
import { join } from 'node:path'
import { EVIDENCE, accPassword, db, ledgerBalance, state } from './lib.mjs'

const BASE = 'http://127.0.0.1:5177'
const out = join(EVIDENCE, 'screens')
const c6 = state.customers.c6.accounts.USD
const before = (await ledgerBalance(c6)).net.toFixed(2)
const browser = await chromium.launch()
const page = await (await browser.newContext({ viewport: { width: 1366, height: 1000 } })).newPage()
await page.goto(`${BASE}/login`)
await page.getByPlaceholder('you@company.local').fill(state.users.owner.email)
await page.locator('input[type="password"]').fill(accPassword())
await page.getByRole('button', { name: /sign in/i }).click()
await page.waitForURL((u) => !u.pathname.startsWith('/login'))
await page.goto(`${BASE}/turkey-receiving?receiving=${state.gr.g1}`)
await page.getByText('Goods returns to the merchant').waitFor()
const panelText = async () => page.locator('div', { has: page.getByText('Goods returns to the merchant', { exact: true }) }).last().innerText()
console.log('--- panel before\n' + await panelText())
// Over-return through the screen: 300 − 100 approved = 200 left.
await page.getByRole('button', { name: 'Record a return' }).click()
await page.locator('input[name="amount"]').fill('200.01')
await page.locator('textarea[name="reason"]').fill('Screen test — too much')
await page.getByRole('button', { name: 'Save' }).click()
const err = await page.getByRole('alert').innerText()
console.log('over-return message:', err)
await page.locator('input[name="amount"]').fill('10.00')
await page.locator('textarea[name="reason"]').fill('Screen test — one scarf returned')
await page.getByRole('button', { name: 'Save' }).click()
await page.getByText('Refund waiting for Admin/Owner approval').waitFor()
await page.screenshot({ path: join(out, '50-ui-goods-return-recorded.png'), fullPage: true })
await page.getByRole('button', { name: 'Reject' }).click()
await page.locator('textarea[name="reason"]').fill('Scarf was worn, no refund')
await page.getByRole('button', { name: 'Save' }).click()
await page.getByText('Refund rejected').waitFor()
const drawer = page.locator('[role="dialog"]').first()
await drawer.evaluate((el) => { const s = el.querySelector('[class*="overflow"]') ?? el; s.scrollTop = s.scrollHeight })
await page.screenshot({ path: join(out, '51-ui-goods-return-rejected.png'), fullPage: true })
console.log('--- panel after\n' + await panelText())
const after = (await ledgerBalance(c6)).net.toFixed(2)
console.log('c6 balance before/after (must be equal):', before, after)
await browser.close()
await db.$disconnect()
