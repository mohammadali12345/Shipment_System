import { expect, test } from '@playwright/test'
import { e2ePassword } from './credentials'
import fs from 'node:fs/promises'
import path from 'node:path'

/**
 * Developer-only visual capture harness (not part of the functional suite).
 * Run with: VISUAL_CAPTURE=1 VISUAL_TAG=before npx playwright test e2e/visual-capture.spec.ts
 */
const enabled = process.env.VISUAL_CAPTURE === '1'
const tag = process.env.VISUAL_TAG ?? 'current'
const email = process.env.E2E_OWNER_EMAIL ?? 'owner@dev.shiperp.local'
const password = e2ePassword()

const ROUTES: { name: string; path: string }[] = [
  { name: 'dashboard', path: '/' },
  { name: 'system-flow', path: '/system-flow' },
  { name: 'customers', path: '/customers' },
  { name: 'turkey-receiving', path: '/turkey-receiving' },
  { name: 'shipments', path: '/shipments' },
  { name: 'loads', path: '/loads' },
  { name: 'lebanon-arrival', path: '/lebanon-arrival' },
  { name: 'drivers', path: '/drivers' },
  { name: 'deliveries', path: '/deliveries' },
  { name: 'accounts', path: '/accounts' },
  { name: 'expenses', path: '/expenses' },
  { name: 'settlements', path: '/settlements' },
  { name: 'employees', path: '/employees' },
  { name: 'merchants', path: '/merchants' },
  { name: 'reports', path: '/reports' },
  { name: 'settings', path: '/settings' },
]

const VIEWPORTS = [
  { label: '1440', width: 1440, height: 900 },
  { label: '390', width: 390, height: 844 },
]

test.describe('visual capture', () => {
  test.skip(!enabled, 'Set VISUAL_CAPTURE=1 to capture screenshots.')

  test('capture major routes', async ({ page }) => {
    const outDir = path.join('visual', tag)
    await fs.mkdir(outDir, { recursive: true })

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/login')
    await page.getByPlaceholder('you@company.local').fill(email)
    await page.locator('input[type="password"]').fill(password)
    await page.getByRole('button', { name: /sign in/i }).click()
    await expect(page).not.toHaveURL(/\/login/i, { timeout: 30_000 })

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      for (const route of ROUTES) {
        await page.goto(route.path)
        await page.waitForTimeout(1200)
        await page.screenshot({
          path: path.join(outDir, `${route.name}-${vp.label}.png`),
          fullPage: false,
        })
      }
    }

    // Login screen (logged out view)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/login')
    await page.evaluate(() => sessionStorage.clear())
    await page.goto('/login')
    await page.waitForTimeout(800)
    await page.screenshot({ path: path.join(outDir, 'login-1440.png') })
  })
})
