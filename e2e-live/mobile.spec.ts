import { expect, test } from '@playwright/test'
import { enter, qa } from './helpers'

/** A phone (390 px wide) on the live staging site: sign in, every main screen fits, nothing scrolls sideways, forms are usable. */
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

test('mobile: sign in and every main screen fits the phone', async ({ page }) => {
  await enter(page, qa['OWNER'])
  await expect(page.getByRole('heading', { name: 'Home', level: 1 }).or(page.getByRole('heading', { level: 1 }).first())).toBeVisible({ timeout: 90_000 })
  const wide: string[] = []
  for (const path of ['/', '/customers', '/customers/new', '/turkey-receiving', '/shipments', '/loads', '/deliveries', '/lebanon-arrival', '/money', '/accounts', '/cashboxes', '/reports', '/settings']) {
    await page.goto(path)
    await expect(page.locator('main')).toBeVisible({ timeout: 90_000 })
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    if (overflow > 1) wide.push(`${path} (+${overflow}px)`)
  }
  expect(wide, `these screens scroll sideways on a phone: ${wide.join(', ')}`).toEqual([])

  // The new-customer form can be filled with thumbs: fields visible and the save button reachable.
  await page.goto('/customers/new')
  await expect(page.getByRole('textbox', { name: 'Customer name *' })).toBeVisible({ timeout: 60_000 })
  await page.getByRole('textbox', { name: 'Customer name *' }).fill('Mobile layout check (not saved)')
  await expect(page.getByRole('button', { name: 'Save Customer' })).toBeVisible()
  // The staging label is visible on a phone too.
  await expect(page.getByText('STAGING — test data only')).toBeVisible()
})
