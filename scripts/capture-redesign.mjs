/**
 * Full-resolution screenshots of the redesigned app, light and dark, desktop / tablet / phone.
 * ISOLATED STACK ONLY: refuses anything but http://127.0.0.1:5175 (screens) backed by the test database.
 *
 * Usage (from the project root, isolated stack running):
 *   node scripts/capture-redesign.mjs [--routes=/,/shipments] [--sizes=desktop,mobile] [--themes=light,dark] [--out=docs/redesign/screenshots]
 * The test account password is read from the git-ignored .env.isolated (SEED_PASSWORD) and never printed.
 */
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.CAPTURE_BASE ?? 'http://127.0.0.1:5175'
// Only the isolated test screens (5175) or a local rehearsal copy (5176) — never the real app.
if (!['http://127.0.0.1:5175', 'http://127.0.0.1:5176'].includes(BASE)) throw new Error(`Refused: ${BASE} is not an isolated stack.`)
const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : fallback
}

const env = Object.fromEntries(
  fs.readFileSync('.env.isolated', 'utf8').split(/\r?\n/).filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
)
const password = env.SEED_PASSWORD
if (!password) throw new Error('SEED_PASSWORD missing from .env.isolated')
const email = process.env.CAPTURE_EMAIL ?? 'owner@dev.shiperp.local'

const ALL_ROUTES = [
  ['dashboard', '/'],
  ['receivings', '/turkey-receiving'],
  ['shipments', '/shipments'],
  ['shipment-new', '/shipments/new'],
  ['loads', '/loads'],
  ['lebanon-arrival', '/lebanon-arrival'],
  ['warehouse-distribution', '/warehouse-distribution'],
  ['deliveries', '/deliveries'],
  ['drivers', '/drivers'],
  ['customers', '/customers'],
  ['merchants', '/merchants'],
  ['merchant-payables', '/merchant-payables'],
  ['debts', '/debts'],
  ['money', '/money'],
  ['accounts', '/accounts'],
  ['cashboxes', '/cashboxes'],
  ['cashbox-daily', '/cashboxes/daily'],
  ['hand-over', '/hand-over'],
  ['expenses', '/expenses'],
  ['settlements', '/settlements'],
  ['data-checks', '/data-checks'],
  ['reports', '/reports'],
  ['employees', '/employees'],
  ['settings', '/settings'],
  ['import-center', '/import-center'],
  ['audit', '/audit'],
  ['system-flow', '/system-flow'],
]
const SIZES = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 820, height: 1180 },
  mobile: { width: 390, height: 844 },
}

const wantRoutes = arg('routes', '')
const slug = (p) => p.replace(/^\//, '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, 'detail').replace(/\//g, '-') || 'dashboard'
const routes = wantRoutes
  ? wantRoutes.split(',').map((p) => ALL_ROUTES.find(([, r]) => r === p) ?? [slug(p), p])
  : ALL_ROUTES
const withLogin = arg('login', '0') === '1'
const sizes = arg('sizes', 'desktop,mobile').split(',')
const themes = arg('themes', 'light,dark').split(',')
const outDir = arg('out', 'docs/redesign/screenshots')
const fullPage = arg('full', '1') === '1'
fs.mkdirSync(outDir, { recursive: true })

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: SIZES.desktop, deviceScaleFactor: 1 })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(`${page.url()} :: ${e.message}`))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`${page.url()} :: console ${m.text()}`)
})

if (withLogin) {
  for (const theme of themes) {
    for (const sizeName of sizes) {
      await page.evaluate((t) => localStorage.setItem('ship-erp-theme', t), theme).catch(() => {})
      await page.setViewportSize(SIZES[sizeName])
      await page.goto(`${BASE}/login`)
      await page.evaluate((t) => localStorage.setItem('ship-erp-theme', t), theme)
      await page.reload()
      await page.waitForTimeout(1200)
      const file = path.join(outDir, `login-${sizeName}-${theme}.png`)
      await page.screenshot({ path: file, fullPage: false })
      process.stdout.write(`saved ${file}
`)
    }
  }
}

await page.goto(`${BASE}/login`)
await page.getByPlaceholder('you@company.local').fill(email)
await page.locator('input[type="password"]').fill(password)
await page.getByRole('button', { name: /sign in/i }).click()
await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 })

for (const theme of themes) {
  await page.evaluate((t) => localStorage.setItem('ship-erp-theme', t), theme)
  for (const sizeName of sizes) {
    await page.setViewportSize(SIZES[sizeName])
    for (const [name, route] of routes) {
      await page.goto(`${BASE}${route}`)
      await page.waitForLoadState('networkidle').catch(() => {})
      await page.waitForTimeout(1600)
      const file = path.join(outDir, `${name}-${sizeName}-${theme}.png`)
      await page.screenshot({ path: file, fullPage })
      process.stdout.write(`saved ${file}\n`)
    }
  }
}
await page.evaluate(() => localStorage.setItem('ship-erp-theme', 'system'))
await browser.close()
if (errors.length) {
  console.log(`\n${errors.length} browser error(s):`)
  for (const e of [...new Set(errors)].slice(0, 40)) console.log(' -', e)
}
