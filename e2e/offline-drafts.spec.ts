import { test, expect } from '@playwright/test'
import { apiToken, e2ePassword } from './credentials'

const ownerEmail = process.env.E2E_OWNER_EMAIL ?? 'owner@dev.shiperp.local'
const ownerPassword = e2ePassword()

const DRAFT_CUSTOMER_KEY = 'ship-erp-draft:customer-new-page:v1'
const DRAFT_RECEIVING_KEY = 'ship-erp-draft:receiving-new:v1'

async function login(page: import('@playwright/test').Page) {
  await page.goto('/login')
  await page.getByPlaceholder('you@company.local').fill(ownerEmail)
  await page.locator('input[type="password"]').fill(ownerPassword)
  await page.getByRole('button', { name: /sign in/i }).click()
  await expect(page).not.toHaveURL(/\/login/i, { timeout: 20_000 })
}

async function readDraft(page: import('@playwright/test').Page, key: string) {
  return page.evaluate((k) => {
    const raw = localStorage.getItem(k)
    if (!raw) return null
    try {
      return JSON.parse(raw) as { data: Record<string, unknown> }
    } catch {
      return null
    }
  }, key)
}

async function enableOfflineQueue(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    localStorage.setItem('ship_erp_offline_enabled', '1')
    window.dispatchEvent(new CustomEvent('ship-erp-offline-pref-changed'))
  })
}

// Only real API calls (path starts with /api/). A '**/api/**' glob would also match the dev server's /src/api/*.ts modules.
const isApiCall = (u: URL) => u.pathname.startsWith('/api/')

async function blockApi(page: import('@playwright/test').Page) {
  const allowAuth = (url: string) =>
    url.includes('/api/auth/me') || url.includes('/api/auth/login') || url.includes('/api/gate/status')
  await page.route('**/health', (route) => route.abort('failed'))
  await page.route(isApiCall, async (route) => {
    if (allowAuth(route.request().url())) await route.continue()
    else await route.abort('failed')
  })
  await page.evaluate(() => {
    window.__SHIP_API_REACHABLE = false
    window.dispatchEvent(new CustomEvent('ship-erp-api-unreachable'))
  })
}

async function unblockApi(page: import('@playwright/test').Page) {
  await page.unroute(isApiCall)
  await page.unroute('**/health')
  await page.evaluate(() => {
    window.__SHIP_API_REACHABLE = true
  })
}

async function syncNow(page: import('@playwright/test').Page) {
  await unblockApi(page)
  await page.waitForTimeout(300)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  const syncBtn = page.getByRole('button', { name: /^Sync now$/i })
  if (await syncBtn.isVisible().catch(() => false)) {
    await syncBtn.click()
  } else {
    await page.getByRole('button', { name: /Pending Sync|Cannot reach server|Online|Offline|Syncing/i }).click()
    await page.getByRole('button', { name: /^Sync now$/i }).click()
  }
  await page.waitForTimeout(3500)
  await page.keyboard.press('Escape')
}

async function readQueue(page: import('@playwright/test').Page) {
  return page.evaluate(async () => {
    const open = indexedDB.open('ship-erp-offline')
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    const tx = db.transaction('mutation_queue', 'readonly')
    const store = tx.objectStore('mutation_queue')
    const all: unknown[] = await new Promise((resolve, reject) => {
      const req = store.getAll()
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    db.close()
    return all as Array<{ operation: string; status: string; payload: Record<string, unknown> }>
  })
}

test.describe('Form drafts & offline persistence', () => {
  test('customer draft survives refresh', async ({ page }) => {
    await login(page)
    await page.goto('/customers')
    await expect(page.getByRole('button', { name: /new customer/i })).toBeVisible({ timeout: 15_000 })

    const draftName = `Draft Cust ${Date.now()}`
    await page.getByRole('button', { name: /new customer/i }).click()
    await page.getByRole('textbox', { name: 'Customer name *' }).fill(draftName)
    await page.getByRole('textbox', { name: 'Phone number *' }).fill('9617000001')
    await page.getByRole('link', { name: /^Cancel$/i }).click()

    await expect.poll(async () => (await readDraft(page, DRAFT_CUSTOMER_KEY))?.data?.name).toBe(draftName)

    await page.reload()
    await page.getByRole('button', { name: /new customer/i }).click()
    await expect(page.getByText(/Draft restored/i)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole('textbox', { name: 'Customer name *' })).toHaveValue(draftName)
  })

  test('receiving draft survives refresh', async ({ page }) => {
    await login(page)
    await page.goto('/turkey-receiving')
    await expect(page.getByRole('button', { name: /receive goods/i }).first()).toBeVisible({ timeout: 15_000 })

    await page.getByRole('button', { name: /receive goods/i }).first().click()
    await page.locator('input[name="weightKg"]').fill('3.25')
    await page.locator('textarea[name="notes"]').fill('draft note e2e')
    await page.getByRole('button', { name: /^Cancel$/i }).click()

    await expect.poll(async () => (await readDraft(page, DRAFT_RECEIVING_KEY))?.data?.weightKg).toBe('3.25')

    await page.reload()
    await page.getByRole('button', { name: /receive goods/i }).first().click()
    await expect(page.getByText(/Draft restored/i)).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('input[name="weightKg"]')).toHaveValue('3.25')
  })

  test('draft survives new browser context (storage restore)', async ({ browser }) => {
    const context1 = await browser.newContext()
    const page1 = await context1.newPage()
    await login(page1)
    await page1.goto('/customers')
    await expect(page1.getByRole('button', { name: /new customer/i })).toBeVisible({ timeout: 15_000 })
    await page1.getByRole('button', { name: /new customer/i }).click()
    const draftName = `Ctx Draft ${Date.now()}`
    await page1.getByRole('textbox', { name: 'Customer name *' }).fill(draftName)
    await page1.getByRole('link', { name: /^Cancel$/i }).click()
    const token = await apiToken(page1)
    const draftRaw = await page1.evaluate((k) => localStorage.getItem(k), DRAFT_CUSTOMER_KEY)
    expect(draftRaw).toBeTruthy()

    const context2 = await browser.newContext({ storageState: await page1.context().storageState() })
    const page2 = await context2.newPage()
    await page2.addInitScript(
      ({ t, draftKey, draftValue }) => {
        if (t) sessionStorage.setItem('ship_erp_token', t)
        if (draftValue) localStorage.setItem(draftKey, draftValue)
      },
      { t: token, draftKey: DRAFT_CUSTOMER_KEY, draftValue: draftRaw! },
    )
    await login(page2)
    await page2.goto('/customers')
    await expect(page2.getByRole('button', { name: /new customer/i })).toBeVisible({ timeout: 15_000 })
    await page2.getByRole('button', { name: /new customer/i }).click()
    await expect(page2.getByRole('textbox', { name: 'Customer name *' })).toHaveValue(draftName, { timeout: 10_000 })
    await context1.close()
    await context2.close()
  })

  test('offline customer queue survives full page reload', async ({ page }) => {
    await login(page)
    await enableOfflineQueue(page)
    await page.goto('/customers')
    await expect(page.getByRole('button', { name: /new customer/i })).toBeVisible({ timeout: 15_000 })
    await blockApi(page)

    const uniqueName = `E2E Q Reload ${Date.now()}`
    await page.getByRole('button', { name: /new customer/i }).click()
    await page.getByRole('textbox', { name: 'Customer name *' }).fill(uniqueName)
    await page.getByRole('textbox', { name: 'Phone number *' }).fill(`9617${String(Date.now()).slice(-7)}`)
    await page.getByRole('button', { name: /^Save Customer$/i }).click()
    await expect(page.getByText(/queued|Pending Sync/i).first()).toBeVisible({ timeout: 15_000 })

    await page.reload()
    await expect(page.getByRole('button', { name: /new customer/i })).toBeVisible({ timeout: 15_000 })
    const q = await readQueue(page)
    expect(q.some((i) => i.operation === 'CUSTOMER_CREATE' && String(i.payload.name) === uniqueName)).toBeTruthy()
  })

  test('successful sync clears customer draft; failed sync keeps queue', async ({ page }) => {
    await login(page)
    await enableOfflineQueue(page)
    await page.goto('/customers')
    await expect(page.getByRole('button', { name: /new customer/i })).toBeVisible({ timeout: 15_000 })

    await page.getByRole('button', { name: /new customer/i }).click()
    await page.getByRole('textbox', { name: 'Customer name *' }).fill('Draft To Clear')
    await page.getByRole('link', { name: /^Cancel$/i }).click()
    await expect.poll(async () => readDraft(page, DRAFT_CUSTOMER_KEY)).not.toBeNull()

    const uniqueName = `E2E Draft Clear ${Date.now()}`
    await blockApi(page)
    await page.getByRole('button', { name: /new customer/i }).click()
    await page.getByRole('textbox', { name: 'Customer name *' }).fill(uniqueName)
    await page.getByRole('textbox', { name: 'Phone number *' }).fill(`9617${String(Date.now()).slice(-7)}`)
    await page.getByRole('button', { name: /^Save Customer$/i }).click()
    await expect(page.getByText(/queued|Pending Sync/i).first()).toBeVisible({ timeout: 15_000 })

    await syncNow(page)

    await expect
      .poll(async () => {
        const q = await readQueue(page)
        return q.find((i) => i.operation === 'CUSTOMER_CREATE' && String(i.payload.name) === uniqueName)?.status
      }, { timeout: 20_000 })
      .toBe('SYNCED')

    await expect.poll(async () => readDraft(page, DRAFT_CUSTOMER_KEY)).toBeNull()

    const failName = `E2E Fail Keep ${Date.now()}`
    await blockApi(page)
    await page.getByRole('button', { name: /new customer/i }).click()
    await page.getByRole('textbox', { name: 'Customer name *' }).fill(failName)
    await page.getByRole('textbox', { name: 'Phone number *' }).fill(`9617${String(Date.now()).slice(-7)}`)
    await page.getByRole('button', { name: /^Save Customer$/i }).click()
    await expect(page.getByText(/queued|Pending Sync/i).first()).toBeVisible({ timeout: 15_000 })

    await page.route('http://127.0.0.1:5173/api/customers', async (route) => {
      if (route.request().method() === 'POST') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'INTERNAL', message: 'Simulated failure' } }),
        })
        return
      }
      await route.continue()
    })
    await syncNow(page)

    const afterFail = await readQueue(page)
    const failedItem = afterFail.find((i) => i.operation === 'CUSTOMER_CREATE' && String(i.payload.name) === failName)
    expect(failedItem).toBeTruthy()
    expect(['FAILED', 'PENDING'].includes(failedItem!.status)).toBeTruthy()
    await page.unroute('http://127.0.0.1:5173/api/customers')
  })
})
