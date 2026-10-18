import { expect, test } from '@playwright/test'
import { e2ePassword } from './credentials'

const email = process.env.E2E_OWNER_EMAIL ?? 'owner@dev.shiperp.local'
const password = e2ePassword()

async function login(page: import('@playwright/test').Page) {
  await page.goto('/login')
  await page.getByPlaceholder('you@company.local').fill(email)
  await page.locator('input[type="password"]').fill(password)
  await page.getByRole('button', { name: /sign in/i }).click()
  await expect(page).not.toHaveURL(/\/login/i, { timeout: 30_000 })
}

test.describe('System Flow', () => {
  test('route, sidebar, node details, views, and playback', async ({ page }) => {
    const apiMutations: string[] = []
    page.on('request', (req) => {
      const method = req.method()
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && req.url().includes('/api/')) {
        // Allow auth login only
        if (!req.url().includes('/api/auth/login') && !req.url().includes('/api/auth/logout')) {
          apiMutations.push(`${method} ${req.url()}`)
        }
      }
    })

    await login(page)

    await page.getByRole('link', { name: 'Settings', exact: true }).click()
    await page.getByRole('link', { name: 'How It Works', exact: true }).click()
    await expect(page).toHaveURL(/\/system-flow/)
    await expect(page.getByTestId('system-flow-page')).toBeVisible()
    await expect(page.getByTestId('flow-canvas')).toBeVisible()

    // Default selection shows details
    const details = page.locator('.sf-details-desktop [data-testid="flow-details"]')
    await expect(details).toBeVisible()
    await expect(details.getByRole('heading', { level: 2, name: 'Customer' })).toBeVisible()

    // Select another node
    await page.getByTestId('flow-node-shipment').click()
    await expect(details.getByRole('heading', { level: 2, name: 'Shipment' })).toBeVisible()
    await expect(details.getByText(/Generates shipment number/i).first()).toBeVisible()

    // View filters
    await page.getByTestId('flow-view-finance').click()
    await expect(page.getByTestId('flow-node-ledger')).toBeVisible()
    await expect(page.getByTestId('flow-node-receiving')).toHaveCount(0)

    await page.getByTestId('flow-view-full').click()
    await expect(page.getByTestId('flow-node-receiving')).toBeVisible()

    // Playback
    await page.getByRole('button', { name: /Play Workflow/i }).click()
    await expect(page.getByRole('button', { name: /^Pause$/i })).toBeVisible({ timeout: 5_000 })
    await page.getByRole('button', { name: /^Pause$/i }).click()
    await page.getByRole('button', { name: /Restart/i }).click()
    await expect(details.getByRole('heading', { level: 2, name: 'Customer' })).toBeVisible({
      timeout: 8_000,
    })

    // Reduced-motion friendly: page still usable
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.getByTestId('flow-node-collection').click()
    await expect(details.getByRole('heading', { level: 2, name: 'Collection' })).toBeVisible()
    await expect(details.getByText(/shipping receivable/i).first()).toBeVisible()

    // Resize for responsive smoke
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByTestId('system-flow-page')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByTestId('flow-node-delivery').click({ force: false })
    await expect(page.getByRole('dialog', { name: /Stage details/i })).toBeVisible({ timeout: 8_000 })
    await expect(page.getByRole('dialog').getByRole('heading', { level: 2, name: 'Delivery' })).toBeVisible()

    expect(apiMutations).toEqual([])
  })
})
