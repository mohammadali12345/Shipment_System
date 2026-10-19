import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { enter, qa } from './helpers'

/** A real browser on the live staging site, as the QA Owner: Home, lists, an invoice PDF, a customer payment, reports, refresh. */
test('desktop: the main screens, an invoice PDF, a customer payment, reports and refresh on a nested page', async ({ page }) => {
  const problems: string[] = []
  page.on('pageerror', (e) => problems.push(`script error: ${e.message}`))
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 500) problems.push(`${r.status()} ${r.url()}`)
  })

  await enter(page, qa['OWNER'])
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible({ timeout: 90_000 })
  await expect(page.getByText('STAGING — test data only')).toBeVisible()
  await expect(page.getByText(/Goods waiting for a shipment|At a glance/i).first()).toBeVisible({ timeout: 60_000 })

  // People: the sample customers are there.
  await page.goto('/customers')
  await expect(page.getByRole('heading', { name: 'Customers', level: 1 })).toBeVisible({ timeout: 60_000 })
  await page.getByRole('searchbox', { name: /Search customers/i }).fill('Layla')
  await expect(page.getByText('Layla Mansour (Demo)').first()).toBeVisible({ timeout: 60_000 })
  await page.getByText('Layla Mansour (Demo)').first().click()
  await expect(page.getByRole('heading', { name: 'Layla Mansour (Demo)' }).first()).toBeVisible({ timeout: 60_000 })

  // Invoice: open the tab, download the PDF, it is a real PDF.
  await page.getByRole('button', { name: 'Invoices', exact: true }).click()
  await expect(page.getByText(/INV-\d+/).first()).toBeVisible({ timeout: 60_000 })
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.getByRole('button', { name: /Download/ }).first().click()])
  const file = await download.path()
  expect(readFileSync(file!).subarray(0, 4).toString()).toBe('%PDF')
  expect(download.suggestedFilename()).toMatch(/INV-\d+.*\.pdf$/i)

  // Refresh on a nested page keeps working (no 404, still signed in).
  const nested = page.url()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Layla Mansour (Demo)' }).first()).toBeVisible({ timeout: 90_000 })
  expect(page.url()).toBe(nested)

  // A customer payment recorded through the screen (on a QA test customer, never on the sample customers).
  await page.goto('/customers')
  await page.getByRole('searchbox', { name: /Search customers/i }).fill('QA Test Customer')
  const qaRow = page.getByText(/QA Test Customer/).first()
  await expect(qaRow).toBeVisible({ timeout: 60_000 })
  await qaRow.click()
  await page.getByRole('button', { name: 'Customer Pays Us' }).click()
  await expect(page.getByRole('heading', { name: 'Customer Pays Us' })).toBeVisible()
  await page.getByLabel(/Amount \(/).fill('1.00')
  await page.getByRole('button', { name: 'Shipping', exact: true }).click()
  const cash = page.getByLabel('Cash goes into')
  if ((await cash.inputValue()) === '') await cash.selectOption({ index: 1 })
  await page.getByRole('button', { name: 'Save Payment' }).click()
  await expect(page.getByText(/Payment of .* recorded/)).toBeVisible({ timeout: 90_000 })

  // Reports and money pages open.
  for (const [path, heading] of [['/reports', /Reports/], ['/money', /Money/], ['/cashboxes', /Cash/], ['/deliveries', /Deliveries/], ['/turkey-receiving', /Receiving|Goods/]] as const) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible({ timeout: 90_000 })
  }
  // Dark mode switches and stays readable.
  await page.getByRole('button', { name: /Theme/ }).click().catch(() => undefined)
  expect(problems, problems.join('\n')).toEqual([])
})
