// Screens changed by the finance review (8 Dec 2026): Hand Over (no advance-from-cash field) and the transfer "To" picker.
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { EVIDENCE, accPassword, state } from './lib.mjs'

const BASE = 'http://127.0.0.1:5177'
const out = join(EVIDENCE, 'screens', 'finance-review'); mkdirSync(out, { recursive: true })
const problems = []
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, colorScheme: 'light' })
const page = await ctx.newPage()
page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`))
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) problems.push(`${r.status()} ${r.url()}`) })
await page.goto(`${BASE}/login`)
await page.getByPlaceholder('you@company.local').fill(state.users.finance.email)
await page.locator('input[type="password"]').fill(accPassword())
await page.getByRole('button', { name: /sign in/i }).click()
await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 })
await page.goto(`${BASE}/hand-over`)
await page.waitForLoadState('networkidle').catch(() => {})
await page.waitForTimeout(800)
const text = await page.locator('body').innerText()
console.log('advance field present:', /Advance paid back from this cash/i.test(text))
await page.screenshot({ path: join(out, 'hand-over.png'), fullPage: true })
await page.mouse.wheel(0, 500); await page.waitForTimeout(1200)
await page.screenshot({ path: join(out, 'hand-over-scrolled.png') })
await page.getByRole('button', { name: 'Hand Over', exact: true }).and(page.locator(':not([disabled])')).first().click()
await page.waitForTimeout(900)
const dialog = await page.locator('[role="dialog"]').innerText().catch(() => '')
console.log('dialog mentions Advance Paid Back:', /Advance Paid Back/i.test(dialog), '| keep-back label:', /Keep earnings back/i.test(dialog))
await page.screenshot({ path: join(out, 'hand-over-dialog.png') })
await page.keyboard.press('Escape')
await page.goto(`${BASE}/accounts`)
await page.waitForLoadState('networkidle').catch(() => {})
await page.waitForTimeout(800)
await page.screenshot({ path: join(out, 'accounts.png') })
console.log('problems:', problems)
await browser.close()
