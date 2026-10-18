import { expect, test } from '@playwright/test'
import { e2ePassword } from './credentials'
const email = process.env.E2E_OWNER_EMAIL ?? 'owner@dev.shiperp.local'
const password = e2ePassword()

test.describe('ERP smoke flow', () => {
  test('login, dashboard, customer export download', async ({ page }) => {
    const consoleErrors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })
    page.on('pageerror', (err) => consoleErrors.push(err.message))

    await page.goto('/login')
    await page.getByPlaceholder('you@company.local').fill(email)
    await page.locator('input[type="password"]').fill(password)
    await page.getByRole('button', { name: /sign in/i }).click()

    await expect(page).toHaveURL(/\/(\?.*)?$/)
    await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible({ timeout: 20_000 })

    await page.goto('/customers')
    await expect(page.getByRole('button', { name: /^Export$/i })).toBeVisible()

    const [exportResponse] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes('/exports/customers') && r.status() === 200,
        { timeout: 45_000 },
      ),
      page.getByRole('button', { name: /^Export$/i }).click(),
    ])
    expect(exportResponse.ok()).toBeTruthy()
    const disposition = exportResponse.headers()['content-disposition'] ?? ''
    expect(disposition).toMatch(/Customers-Export/i)
    expect(disposition).toMatch(/\.xlsx/i)
    const contentLength = Number(exportResponse.headers()['content-length'] ?? 0)
    const body = await exportResponse.body()
    expect(Math.max(contentLength, body.byteLength)).toBeGreaterThan(100)

    const criticalErrors = consoleErrors.filter(
      (e) => !e.includes('favicon') && !e.includes('404'),
    )
    expect(criticalErrors).toEqual([])
  })
})
