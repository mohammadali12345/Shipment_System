import { test, expect } from '@playwright/test'
import { e2ePassword } from './credentials'
import path from 'node:path'
import fs from 'node:fs/promises'
import os from 'node:os'

const ownerEmail = process.env.E2E_OWNER_EMAIL ?? 'owner@dev.shiperp.local'
const ownerPassword = e2ePassword()

async function createFixtureCsv(): Promise<string> {
  const name = `E2E Import ${Date.now()}`
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ship-import-'))
  const filePath = path.join(dir, 'e2e-customers.csv')
  await fs.writeFile(filePath, `Customer Name,Telephone\n${name},96171234567\n`, 'utf8')
  return filePath
}

test.describe('Customer import', () => {
  test('owner can upload, preview, and import customers', async ({ page }) => {
    await page.goto('/login')
    await page.getByPlaceholder('you@company.local').fill(ownerEmail)
    await page.locator('input[type="password"]').fill(ownerPassword)
    await page.getByRole('button', { name: /sign in/i }).click()
    await expect(page).toHaveURL(/\/(\?.*)?$/)
    await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible({ timeout: 20_000 })

    await page.goto('/customers')
    await page.getByRole('button', { name: /import/i }).click()
    const fixture = await createFixtureCsv()
    await page.locator('input[type="file"]').setInputFiles(fixture)

    await expect(page.getByText('Map spreadsheet columns')).toBeVisible({ timeout: 15_000 })
    await page.getByRole('button', { name: 'Preview' }).click()
    await expect(page.getByText(/Valid:/)).toBeVisible({ timeout: 15_000 })
    await page.getByRole('button', { name: 'Confirm Import' }).click()
    await expect(page.getByText(/Inserted:/)).toBeVisible({ timeout: 15_000 })
  })
})
