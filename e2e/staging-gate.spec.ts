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

  test('on a normal system an unreachable server never blocks the app', async ({ page }) => {
    await page.route((u) => u.pathname === '/api/gate/status', (route) => route.abort('failed'))
    await page.goto('/login')
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  })

  test('when the server says no gate is needed, the app opens at once', async ({ page }) => {
    await page.goto('/login')
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Staging access' })).toHaveCount(0)
  })
})
