import { expect, test, type Page } from '@playwright/test'

/**
 * The staging gate screen. The server answers are simulated here (the isolated test stack is not a staging system), so
 * this proves what the person sees: nothing of the system until the password is accepted, clear errors, and that an
 * unreachable server never locks anybody out of a normal system.
 */
async function gateRequired(page: Page) {
  let open = false
  await page.route((u) => u.pathname === '/api/gate/status', (route) => route.fulfill({ json: { required: true, open } }))
  await page.route((u) => u.pathname === '/api/gate/unlock', async (route) => {
    const body = route.request().postDataJSON() as { password?: string }
    if (body.password === 'the-right-gate-password') {
      open = true
      await route.fulfill({ json: { ok: true } })
    } else if (body.password === 'too-many') {
      await route.fulfill({ status: 429, json: { error: { code: 'RATE_LIMITED', message: 'slow down', details: {} } } })
    } else {
      await route.fulfill({ status: 401, json: { error: { code: 'GATE_WRONG_PASSWORD', message: 'wrong', details: {} } } })
    }
  })
}

test.describe('Staging gate screen', () => {
  test('shows only the gate until the password is accepted, then the normal sign-in', async ({ page }) => {
    await gateRequired(page)
    await page.goto('/login')
    await expect(page.getByRole('heading', { name: 'Staging access' })).toBeVisible()
    await expect(page.getByText('STAGING — test data only').first()).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toHaveCount(0)

    await page.getByLabel('Access password').fill('a-wrong-password')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('alert')).toContainText('not correct')
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toHaveCount(0)

    await page.getByLabel('Access password').fill('too-many')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('alert')).toContainText('Too many tries')

    await page.getByLabel('Access password').fill('the-right-gate-password')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  })

  test('a sleeping hosting service shows "waking up" and keeps trying', async ({ page }) => {
    let calls = 0
    await page.route((u) => u.pathname === '/api/gate/status', (route) => {
      calls++
      return calls < 4 ? route.fulfill({ status: 503, body: 'Service is waking up' }) : route.fulfill({ json: { required: true, open: false } })
    })
    await page.goto('/login')
    await expect(page.getByRole('status')).toContainText('waking up')
    await expect(page.getByRole('heading', { name: 'Staging access' })).toBeVisible({ timeout: 30_000 })
  })

  test('an unreachable server shows waking state; it opens the app once the server responds', async ({ page }) => {
    // Previously the app would fail-open on a network error (security regression). Now it
    // shows "waking up" until the server responds, then opens once it says no gate is needed.
    // Uses a glob string matcher (not a function) to match abort + stateful handler behaviour
    // reliably, consistent with staging-hardening.spec.ts which passes for the same scenario.
    let calls = 0
    await page.route('**/api/gate/status', (route) => {
      calls++
      return calls === 1 ? route.abort('failed') : route.fulfill({ json: { required: false } })
    })
    await page.goto('/login')
    await expect(page.getByText(/waking up/i)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible({ timeout: 15_000 })
  })

  test('when the server says no gate is needed, the app opens at once', async ({ page }) => {
    await page.goto('/login')
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Staging access' })).toHaveCount(0)
  })
})
