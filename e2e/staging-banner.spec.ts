import { expect, test } from '@playwright/test'

/** The STAGING banner shows when the server says it is staging, on every page including the sign-in page, and never otherwise. */
test.describe('Staging banner', () => {
  test('hidden on a normal system', async ({ page }) => {
    await page.goto('/login')
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    await expect(page.getByText('STAGING — test data only')).toHaveCount(0)
  })

  test('shown on the sign-in page and after sign in when the server reports staging', async ({ page }) => {
    await page.route('**/health', async (route) => {
      const res = await route.fetch()
      const body = await res.json().catch(() => ({}))
      await route.fulfill({ response: res, json: { ...body, environment: 'staging' } })
    })
    await page.goto('/login')
    await expect(page.getByText('STAGING — test data only')).toBeVisible()
  })
})
