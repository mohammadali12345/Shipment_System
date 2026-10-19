import { readFileSync } from 'node:fs'
import { expect, type Page } from '@playwright/test'

export const gatePassword = /\n([a-z0-9]{5}(?:-[a-z0-9]{5}){4})\r?\n/.exec(readFileSync('staging-gate-credentials.local.txt', 'utf8'))![1]
export const qa = Object.fromEntries(
  readFileSync('qa-credentials.local.txt', 'utf8').split(/\r?\n/).filter(Boolean).map((l) => l.split(' ')).map(([role, email, pw]) => [role, { email, pw }]),
) as Record<string, { email: string; pw: string }>

/** Gate screen, then sign-in. */
export async function enter(page: Page, who: { email: string; pw: string }) {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Staging access' })).toBeVisible({ timeout: 90_000 })
  await page.getByLabel('Access password').fill(gatePassword)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible({ timeout: 90_000 })
  await page.getByPlaceholder('you@company.local').fill(who.email)
  await page.locator('input[type="password"]').fill(who.pw)
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/auth/login') && r.request().method() === 'POST', { timeout: 90_000 }),
    page.getByRole('button', { name: /sign in/i }).click(),
  ])
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toHaveCount(0, { timeout: 60_000 })
}

/** Opens a customer from the People list the way a person does: search, then the row's "..." menu, then View. */
export async function openCustomer(page: Page, search: string, name: RegExp | string) {
  await page.goto('/customers')
  await page.getByRole('searchbox', { name: /Search customers/i }).fill(search)
  const row = page.locator('tbody tr').filter({ hasText: name }).first()
  await expect(row).toBeVisible({ timeout: 90_000 })
  await row.getByRole('button', { name: 'Customer actions' }).click()
  await page.getByRole('menuitem', { name: 'View' }).click()
}
