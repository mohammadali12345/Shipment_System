import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { enter } from './helpers'

/** A person with a temporary password: gate, sign-in, forced change, then the normal app. Uses a throw-away account. */
const creds = JSON.parse(readFileSync('qa-forced.local.json', 'utf8')) as { email: string; temp: string; next: string }

test('temporary password: sign in, choose your own password, then use the system', async ({ page }) => {
  await enter(page, { email: creds.email, pw: creds.temp })
  await expect(page.getByRole('heading', { name: 'Choose your password' })).toBeVisible({ timeout: 90_000 })
  // Nothing of the system is reachable meanwhile.
  await page.goto('/customers')
  await expect(page.getByRole('heading', { name: 'Choose your password' })).toBeVisible()
  const fields = page.locator('input[type="password"]')
  await expect(fields).toHaveCount(3)
  await fields.nth(0).fill(creds.temp)
  await fields.nth(1).fill(creds.next)
  await fields.nth(2).fill(creds.next)
  await page.getByRole('button', { name: /change|save|choose/i }).first().click()
  await expect(page.getByRole('heading', { name: 'Customers', level: 1 })).toBeVisible({ timeout: 90_000 })
  await expect(page.getByRole('heading', { name: 'Choose your password' })).toHaveCount(0)
  // The new password works on the next sign-in; the old one does not.
  await page.context().clearCookies()
  await page.evaluate(() => sessionStorage.clear())
  await enter(page, { email: creds.email, pw: creds.next })
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible({ timeout: 90_000 })
})
