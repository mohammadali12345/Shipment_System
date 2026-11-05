/**
 * Regression tests for two staging security/UX fixes:
 *
 * 1. StagingGate must NOT go to 'open' (bypass the gate) on any error response —
 *    previously 429 and network errors caused fail-open because only 502/503/504
 *    were treated as "server sleeping".
 *
 * 2. The login form must show a server-unavailable message on 5xx responses —
 *    previously the generic fallback "Invalid email or password" was shown even
 *    when the real cause was a waking/unreachable API.
 */
import { expect, test } from '@playwright/test'

const gateStatusUrl = 'http://127.0.0.1:5173/api/gate/status'
const loginUrl = 'http://127.0.0.1:5173/api/auth/login'

// ── StagingGate hardening ────────────────────────────────────────────────────

test.describe('StagingGate — no fail-open on error responses', () => {
  test('429 on gate/status shows waking state, not the app', async ({ page }) => {
    await page.route(gateStatusUrl, (route) =>
      route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'TOO_MANY_REQUESTS', message: 'rate limited' } }),
      }),
    )
    await page.goto('/')
    await expect(page.getByText(/waking up/i)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByPlaceholder('you@company.local')).not.toBeVisible()
  })

  test('network error on gate/status shows waking state, not the app', async ({ page }) => {
    await page.route(gateStatusUrl, (route) => route.abort('failed'))
    await page.goto('/')
    await expect(page.getByText(/waking up/i)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByPlaceholder('you@company.local')).not.toBeVisible()
  })

  test('500 on gate/status shows waking state, not the app', async ({ page }) => {
    await page.route(gateStatusUrl, (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'INTERNAL', message: 'internal error' } }),
      }),
    )
    await page.goto('/')
    await expect(page.getByText(/waking up/i)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByPlaceholder('you@company.local')).not.toBeVisible()
  })

  test('503 on gate/status shows waking state (existing behaviour preserved)', async ({ page }) => {
    await page.route(gateStatusUrl, (route) =>
      route.fulfill({ status: 503, body: '<html>Service Unavailable</html>' }),
    )
    await page.goto('/')
    await expect(page.getByText(/waking up/i)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByPlaceholder('you@company.local')).not.toBeVisible()
  })

  test('required:false on gate/status opens the app immediately', async ({ page }) => {
    await page.route(gateStatusUrl, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ required: false }),
      }),
    )
    await page.goto('/')
    await expect(page.getByText(/waking up/i)).not.toBeVisible()
    await expect(page.getByPlaceholder('you@company.local')).toBeVisible({ timeout: 10_000 })
  })
})

// ── Login error message hardening ────────────────────────────────────────────

test.describe('Login — server errors show clear message, not "invalid credentials"', () => {
  async function goToLogin(page: import('@playwright/test').Page) {
    await page.route(gateStatusUrl, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ required: false }),
      }),
    )
    await page.goto('/login')
    await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible({ timeout: 10_000 })
  }

  async function attemptLogin(page: import('@playwright/test').Page) {
    await page.getByPlaceholder('you@company.local').fill('user@example.com')
    await page.locator('input[type="password"]').fill('anypassword')
    await page.getByRole('button', { name: /sign in/i }).click()
  }

  test('502 (API unreachable) shows server-not-responding message, not invalid-credentials', async ({
    page,
  }) => {
    await goToLogin(page)
    await page.route(loginUrl, (route) =>
      route.fulfill({
        status: 502,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'API_UNREACHABLE',
            message: 'The staging API is not answering (it may be waking up; try again in a minute).',
          },
        }),
      }),
    )
    await attemptLogin(page)
    await expect(page.getByText(/not responding/i)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByText(/invalid email or password/i)).not.toBeVisible()
  })

  test('503 shows server-not-responding message, not invalid-credentials', async ({ page }) => {
    await goToLogin(page)
    await page.route(loginUrl, (route) =>
      route.fulfill({ status: 503, body: '<html>Service Unavailable</html>' }),
    )
    await attemptLogin(page)
    await expect(page.getByText(/not responding/i)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByText(/invalid email or password/i)).not.toBeVisible()
  })

  test('network error shows "unable to reach" message, not invalid-credentials', async ({ page }) => {
    await goToLogin(page)
    await page.route(loginUrl, (route) => route.abort('failed'))
    await attemptLogin(page)
    await expect(page.getByText(/unable to reach/i)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByText(/invalid email or password/i)).not.toBeVisible()
  })

  test('401 INVALID_CREDENTIALS still shows the specific auth error', async ({ page }) => {
    await goToLogin(page)
    await page.route(loginUrl, (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
        }),
      }),
    )
    await attemptLogin(page)
    await expect(page.getByText(/invalid email or password/i)).toBeVisible({ timeout: 10_000 })
  })
})
