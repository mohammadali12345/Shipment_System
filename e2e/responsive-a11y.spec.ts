import { expect, test, type Page } from '@playwright/test'
import { e2ePassword } from './credentials'

/**
 * Every main screen, at phone, tablet and desktop width:
 *  - the page never scrolls sideways (nothing is cut off or pushed off screen),
 *  - there are no failed API calls or script errors while it loads,
 *  - every button, link and field has a name a screen reader can say,
 *  - the page has a heading and a title.
 * Read-only: it only opens screens.
 */
// The test Admin sees every screen (the audit log is Admin only by design).
const email = process.env.E2E_ADMIN_EMAIL ?? 'admin@dev.shiperp.local'

const ROUTES = [
  '/', '/customers', '/customers/new', '/shipments', '/shipments/new', '/turkey-receiving', '/loads', '/lebanon-arrival',
  '/drivers', '/deliveries', '/collections', '/expenses', '/money', '/accounts', '/debts', '/cashboxes', '/data-checks',
  '/hand-over', '/settlements', '/employees', '/merchants', '/reports', '/settings', '/import-center', '/audit',
]

const WIDTHS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'desktop', width: 1366, height: 768 },
]

async function login(page: Page) {
  await page.goto('/login')
  await page.getByPlaceholder('you@company.local').fill(email)
  await page.locator('input[type="password"]').fill(e2ePassword())
  await page.getByRole('button', { name: /sign in/i }).click()
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible({ timeout: 20_000 })
}

/** Controls that have no accessible name (no text, label, aria-label or title). */
async function unnamedControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = []
    const visible = (el: Element) => {
      const r = (el as HTMLElement).getBoundingClientRect()
      const st = getComputedStyle(el as HTMLElement)
      return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none'
    }
    const nameOf = (el: Element) => {
      const h = el as HTMLElement
      const labelled = (h.getAttribute('aria-labelledby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
      const byFor = h.id ? document.querySelector(`label[for="${CSS.escape(h.id)}"]`)?.textContent ?? '' : ''
      const wrapped = h.closest('label')?.textContent ?? ''
      return (h.getAttribute('aria-label') ?? labelled ?? '').trim() || (h.getAttribute('title') ?? '').trim() || (h.textContent ?? '').trim() || byFor.trim() || wrapped.trim() || (h.getAttribute('placeholder') ?? '').trim()
    }
    document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=switch]').forEach((el) => {
      if (!visible(el)) return
      if (!nameOf(el)) out.push(`${el.tagName.toLowerCase()}[type=${(el as HTMLInputElement).type ?? ''}] near "${(el.parentElement?.textContent ?? '').trim().slice(0, 30)}"`)
    })
    return out
  })
}

test.describe('Responsive layout and accessibility (read only)', () => {
  test('every main screen fits the screen and has named controls', async ({ page }) => {
    test.setTimeout(10 * 60_000)
    await login(page)
    const problems: string[] = []
    const bad: string[] = []
    page.on('pageerror', (e) => bad.push(`script error: ${e.message}`))
    page.on('response', (r) => {
      if (r.url().includes('/api/') && r.status() >= 500) bad.push(`${r.status()} ${r.url()}`)
    })

    for (const size of WIDTHS) {
      await page.setViewportSize({ width: size.width, height: size.height })
      for (const route of ROUTES) {
        await page.goto(route)
        await expect(page.locator('main'), `${size.name} ${route}: the screen did not load`).toBeVisible({ timeout: 20_000 })
        if ((await page.locator('h1:visible, h2:visible').count()) === 0) problems.push(`${size.name} ${route}: no visible heading`)
        await page.waitForLoadState('networkidle').catch(() => undefined)
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        if (overflow > 1) problems.push(`${size.name} ${route}: scrolls sideways by ${overflow}px`)
        const title = await page.title()
        if (!title.trim()) problems.push(`${route}: empty page title`)
        const unnamed = await unnamedControls(page)
        if (unnamed.length) problems.push(`${size.name} ${route}: controls without a name: ${[...new Set(unnamed)].slice(0, 5).join(', ')}`)
      }
    }
    expect(bad, bad.join('\n')).toEqual([])
    expect(problems, problems.join('\n')).toEqual([])
  })

  test('keyboard: Tab reaches the first control and the quick search opens with Ctrl+K', async ({ page }) => {
    await login(page)
    await page.keyboard.press('Tab')
    const focused = await page.evaluate(() => document.activeElement?.tagName ?? '')
    expect(['A', 'BUTTON', 'INPUT']).toContain(focused)
    await page.keyboard.press('Control+K')
    await expect(page.getByPlaceholder(/Search customers, shipments/i)).toBeVisible()
    await page.keyboard.press('Escape')
  })
})
