import { test, expect } from '@playwright/test'
import { apiToken, e2ePassword } from './credentials'

const ownerEmail = process.env.E2E_OWNER_EMAIL ?? 'owner@dev.shiperp.local'
const ownerPassword = e2ePassword()
const apiBase = `${process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5175'}/api`.replace(/\/$/, '')

async function login(page: import('@playwright/test').Page) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await page.goto('/login')
    if (!/\/login/i.test(page.url())) return // already signed in by a previous attempt
    await page.getByPlaceholder('you@company.local').fill(ownerEmail)
    await page.locator('input[type="password"]').fill(ownerPassword)
    await page.getByRole('button', { name: /sign in/i }).click()
    try {
      await expect(page).not.toHaveURL(/\/login/i, { timeout: 20_000 })
      await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible({ timeout: 20_000 })
      return
    } catch (err) {
      if (attempt === 3) throw err
      // Login rate limits under Argon2 — wait and retry.
      await page.waitForTimeout(5_000 * attempt)
    }
  }
}

async function enableOfflineQueue(page: import('@playwright/test').Page) {
  // Preference is localStorage-backed; set it first so tests are not blocked on Settings UI.
  await page.evaluate(() => {
    localStorage.setItem('ship_erp_offline_enabled', '1')
    window.dispatchEvent(new CustomEvent('ship-erp-offline-pref-changed'))
  })
  await page.goto('/settings')
  await expect(page).not.toHaveURL(/\/login/i, { timeout: 15_000 })
  const offlineNav = page
    .getByRole('button', { name: /Offline & Sync/i })
    .or(page.getByRole('tab', { name: /Offline/i }))
  if (await offlineNav.first().isVisible({ timeout: 8_000 }).catch(() => false)) {
    await offlineNav.first().click()
    const switchBtn = page.getByRole('button', { name: /Allow offline queue/i })
    await expect(switchBtn).toBeVisible({ timeout: 10_000 })
    if ((await switchBtn.getAttribute('aria-pressed')) !== 'true') {
      await switchBtn.click()
    }
    await expect(switchBtn).toHaveAttribute('aria-pressed', 'true')
  }
}

async function disableOfflineQueue(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    localStorage.setItem('ship_erp_offline_enabled', '0')
    window.dispatchEvent(new CustomEvent('ship-erp-offline-pref-changed'))
  })
  await page.goto('/settings')
  if (page.url().includes('/login')) return
  const offlineNav = page
    .getByRole('button', { name: /Offline & Sync/i })
    .or(page.getByRole('tab', { name: /Offline/i }))
  if (await offlineNav.first().isVisible({ timeout: 5_000 }).catch(() => false)) {
    await offlineNav.first().click()
    const switchBtn = page.getByRole('button', { name: /Allow offline queue/i })
    if ((await switchBtn.getAttribute('aria-pressed')) === 'true') {
      await switchBtn.click()
    }
    await expect(switchBtn).toHaveAttribute('aria-pressed', 'false')
  }
}

// Only real API calls (path starts with /api/). A '**/api/**' glob would also match the dev server's /src/api/*.ts modules.
const isApiCall = (u: URL) => u.pathname.startsWith('/api/')

/** Block API mutations/health; keep auth/me so the shell stays signed in.
 * Do not use a glob that matches Vite source paths under /src/api/.
 */
async function blockApi(page: import('@playwright/test').Page) {
  const allowAuth = (url: string) =>
    url.includes('/api/auth/me') || url.includes('/api/auth/login') || url.includes('/api/gate/status')
  await page.route('**/health', (route) => route.abort('failed'))
  await page.route(isApiCall, async (route) => {
    if (allowAuth(route.request().url())) {
      await route.continue()
      return
    }
    await route.abort('failed')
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
  // Close any open modal/backdrop first (Sync Center intercepts clicks).
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  const syncBtn = page.getByRole('button', { name: /^Sync now$/i })
  if (await syncBtn.isVisible().catch(() => false)) {
    await syncBtn.click()
  } else {
    await page
      .getByRole('button', {
        name: /Pending Sync|Cannot reach server|Online|Offline|Syncing/i,
      })
      .click()
    await page.getByRole('button', { name: /^Sync now$/i }).click()
  }
  await page.waitForTimeout(3000)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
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
    return all as Array<{
      id: string
      operation: string
      status: string
      clientMutationId: string
      tempEntityId?: string
      lastError?: string
      payload: Record<string, unknown>
    }>
  })
}

async function expectPendingCustomerInQueue(page: import('@playwright/test').Page, uniqueName: string) {
  await expect
    .poll(async () => {
      const q = await readQueue(page)
      return q.some(
        (i) =>
          i.operation === 'CUSTOMER_CREATE' &&
          i.status === 'PENDING' &&
          String(i.payload.name) === uniqueName,
      )
    }, { timeout: 10_000 })
    .toBeTruthy()
}

test.describe('Offline continuity', () => {
  test('A: cached customers visible when offline', async ({ page, context }) => {
    await login(page)
    await enableOfflineQueue(page)
    await page.goto('/customers')
    await expect(page.getByRole('table')).toBeVisible({ timeout: 15_000 })

    await context.setOffline(true)
    await expect(page.getByText(/Offline|Unreachable|Pending Sync|Cached/i).first()).toBeVisible({
      timeout: 10_000,
    })
    await expect(page.getByRole('table')).toBeVisible()
  })

  test('B: queue customer survives refresh and syncs once', async ({ page }) => {
    await login(page)
    await enableOfflineQueue(page)
    await page.goto('/customers')
    await expect(page.getByRole('table')).toBeVisible({ timeout: 15_000 })

    const uniqueName = `E2E Offline Cust ${Date.now()}`
    await blockApi(page)
    await page.getByRole('button', { name: /new customer/i }).click()
    await page.getByRole('textbox', { name: 'Customer name *' }).fill(uniqueName)
    await page.getByRole('textbox', { name: 'Phone number *' }).fill(`9617${String(Date.now()).slice(-7)}`)
    await page.getByRole('button', { name: /^Save Customer$/i }).click()
    await expect(page.getByText(/queued|Pending Sync/i).first()).toBeVisible({ timeout: 15_000 })
    await expectPendingCustomerInQueue(page, uniqueName)

    await page.reload()
    await expect(page.getByRole('button', { name: /new customer/i })).toBeVisible({ timeout: 15_000 })
    await expectPendingCustomerInQueue(page, uniqueName)
    await expect(page.getByRole('button', { name: /Pending Sync/i })).toBeVisible({ timeout: 15_000 })

    await syncNow(page)

    await page.goto('/customers')
    await page.getByPlaceholder(/search/i).fill(uniqueName)
    // Row may be off-screen / overflow-hidden; API proves exactly-once sync.
    await expect
      .poll(async () => {
        const token = await apiToken(page)
        const searchRes = await page.request.get(
          `${apiBase}/customers?search=${encodeURIComponent(uniqueName)}`,
          { headers: { authorization: `Bearer ${token}` } },
        )
        const body = (await searchRes.json()) as { data: Array<{ name: string }> }
        return body.data.filter((c) => c.name === uniqueName).length
      }, { timeout: 20_000 })
      .toBe(1)
  })

  // KNOWN GAP (see docs/PRODUCTION_DECISIONS.md, offline queue): the receiving form searches customers on the server, so a customer that is only waiting in the offline queue cannot be chosen yet.
  test.fixme('C: offline customer then receiving syncs with real relationship', async ({ page }) => {
    await login(page)
    await enableOfflineQueue(page)
    await page.goto('/customers')
    await expect(page.getByRole('button', { name: /new customer/i })).toBeVisible({ timeout: 15_000 })
    await page.goto('/turkey-receiving')
    await expect(page.getByRole('button', { name: /receive goods/i }).first()).toBeVisible({ timeout: 15_000 })
    await page.getByRole('link', { name: /^People$/i }).click()
    await expect(page.getByRole('button', { name: /new customer/i })).toBeVisible({ timeout: 15_000 })

    const uniqueName = `E2E Rcv Cust ${Date.now()}`
    await blockApi(page)
    await expect(page.getByRole('button', { name: /Cannot reach server|Pending Sync/i })).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: /new customer/i }).click()
    await page.getByRole('textbox', { name: 'Customer name *' }).fill(uniqueName)
    await page.getByRole('textbox', { name: 'Phone number *' }).fill(`9617${String(Date.now()).slice(-7)}`)
    await page.getByRole('button', { name: /^Save Customer$/i }).click()
    await expect(page.getByText(/queued|Pending Sync/i).first()).toBeVisible({ timeout: 15_000 })
    await expectPendingCustomerInQueue(page, uniqueName)

    await page.getByRole('link', { name: 'Shipping', exact: true }).click()
    await page.getByRole('button', { name: /receive goods/i }).first().click()
    const customerOpt = page.locator('select[name="customerId"] option').filter({ hasText: uniqueName })
    const customerTempId = await customerOpt.first().getAttribute('value')
    expect(customerTempId).toBeTruthy()
    await page.locator('select[name="customerId"]').selectOption(customerTempId!)
    const merchantValue = await page.locator('select[name="merchantId"] option').nth(1).getAttribute('value')
    const goodsValue = await page.locator('select[name="goodsTypeId"] option').nth(1).getAttribute('value')
    expect(merchantValue).toBeTruthy()
    expect(goodsValue).toBeTruthy()
    await page.locator('select[name="merchantId"]').selectOption(merchantValue!)
    await page.locator('select[name="goodsTypeId"]').selectOption(goodsValue!)
    await page.locator('input[name="weightKg"]').fill('2.5')
    await page.getByLabel('No goods value').check()
    await page.getByRole('button', { name: /save receiving/i }).click()
    await expect(page.getByText(/queued|Pending Sync/i).first()).toBeVisible({ timeout: 15_000 })

    const queued = await readQueue(page)
    expect(queued.some((q) => q.operation === 'RECEIVING_CREATE' && q.status === 'PENDING')).toBeTruthy()

    await syncNow(page)
    await syncNow(page)

    await expect
      .poll(async () => {
        const q = await readQueue(page)
        const rcv = q.find((i) => i.operation === 'RECEIVING_CREATE')
        return rcv?.status === 'SYNCED'
      }, { timeout: 20_000 })
      .toBeTruthy()

    const token = await apiToken(page)
    const custRes = await page.request.get(
      `${apiBase}/customers?search=${encodeURIComponent(uniqueName)}`,
      { headers: { authorization: `Bearer ${token}` } },
    )
    const custBody = (await custRes.json()) as { data: Array<{ id: string; name: string }> }
    const customer = custBody.data.find((c) => c.name === uniqueName)
    expect(customer).toBeTruthy()

    const rcvRes = await page.request.get(
      `${apiBase}/receivings?page=1&pageSize=20&customerId=${customer!.id}`,
      { headers: { authorization: `Bearer ${token}` } },
    )
    expect(rcvRes.ok()).toBeTruthy()
    const rcvBody = (await rcvRes.json()) as { data: Array<{ customerId: string }> }
    expect(rcvBody.data.length).toBeGreaterThan(0)
    expect(rcvBody.data.every((r) => r.customerId === customer!.id)).toBeTruthy()
  })

  test('D: financial collection blocked offline — no financial queue item', async ({ page }) => {
    await login(page)
    await enableOfflineQueue(page)
    await page.goto('/deliveries')
    await expect(page.getByText(/Deliver|Collection/i).first()).toBeVisible({ timeout: 15_000 })
    await blockApi(page)

    const recordBtn = page.getByRole('button', { name: /record collection|collect/i }).first()
    if (await recordBtn.isVisible().catch(() => false)) {
      await recordBtn.click()
      await expect(page.getByText(/requires a connection|financial operation/i).first()).toBeVisible({
        timeout: 8000,
      })
    }

    const queue = await readQueue(page)
    expect(queue.every((q) => q.operation === 'CUSTOMER_CREATE' || q.operation === 'RECEIVING_CREATE')).toBeTruthy()
    expect(queue.some((q) => /COLLECTION|EXPENSE|PAYMENT|SETTLEMENT|TRANSFER|LEDGER/i.test(q.operation))).toBeFalsy()
  })

  // KNOWN GAP (see docs/PRODUCTION_DECISIONS.md, offline queue): same gap as C: needs a queued customer to be selectable in the receiving form.
  test.fixme('E: dependency failure keeps receiving pending until customer syncs', async ({ page }) => {
    await login(page)
    await enableOfflineQueue(page)
    await page.goto('/customers')
    await expect(page.getByRole('button', { name: /new customer/i })).toBeVisible({ timeout: 15_000 })
    await page.goto('/turkey-receiving')
    await expect(page.getByRole('button', { name: /receive goods/i }).first()).toBeVisible({ timeout: 15_000 })
    await page.getByRole('link', { name: /^People$/i }).click()
    await expect(page.getByRole('button', { name: /new customer/i })).toBeVisible({ timeout: 15_000 })

    const uniqueName = `E2E Dep Cust ${Date.now()}`
    await blockApi(page)
    await expect(page.getByRole('button', { name: /Cannot reach server|Pending Sync/i })).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: /new customer/i }).click()
    await page.getByRole('textbox', { name: 'Customer name *' }).fill(uniqueName)
    await page.getByRole('textbox', { name: 'Phone number *' }).fill(`9617${String(Date.now()).slice(-7)}`)
    await page.getByRole('button', { name: /^Save Customer$/i }).click()
    await expectPendingCustomerInQueue(page, uniqueName)

    await page.getByRole('link', { name: 'Shipping', exact: true }).click()
    await page.getByRole('button', { name: /receive goods/i }).first().click()
    const customerOpt = page.locator('select[name="customerId"] option').filter({ hasText: uniqueName })
    const customerTempId = await customerOpt.first().getAttribute('value')
    expect(customerTempId).toBeTruthy()
    await page.locator('select[name="customerId"]').selectOption(customerTempId!)
    const merchantValue = await page.locator('select[name="merchantId"] option').nth(1).getAttribute('value')
    const goodsValue = await page.locator('select[name="goodsTypeId"] option').nth(1).getAttribute('value')
    await page.locator('select[name="merchantId"]').selectOption(merchantValue!)
    await page.locator('select[name="goodsTypeId"]').selectOption(goodsValue!)
    await page.locator('input[name="weightKg"]').fill('1.2')
    await page.getByLabel('No goods value').check()
    await page.getByRole('button', { name: /save receiving/i }).click()
    await expect(page.getByText(/queued|Pending Sync/i).first()).toBeVisible({ timeout: 15_000 })

    let receivingPostedWithTemp = false
    await unblockApi(page)
    await page.route(`${apiBase}/customers`, async (route) => {
      if (route.request().method() === 'POST') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'INTERNAL', message: 'Simulated customer sync failure' } }),
        })
        return
      }
      await route.continue()
    })
    await page.route(`${apiBase}/receivings`, async (route) => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON() as { customerId?: string }
        if (typeof body.customerId === 'string' && body.customerId.startsWith('local:')) {
          receivingPostedWithTemp = true
        }
      }
      await route.continue()
    })

    await page.getByRole('button', { name: /Pending Sync|Online|Cannot reach server/i }).click()
    await page.getByRole('button', { name: /^Sync now$/i }).click()
    await page.waitForTimeout(2500)

    expect(receivingPostedWithTemp).toBeFalsy()
    const mid = await readQueue(page)
    const cust = mid.find((q) => q.operation === 'CUSTOMER_CREATE' && String(q.payload.name) === uniqueName)
    expect(
      cust?.status === 'FAILED' || cust?.status === 'PENDING',
      `customer status=${cust?.status} queue=${JSON.stringify(mid.map((m) => ({ op: m.operation, status: m.status, err: m.lastError })))}`,
    ).toBeTruthy()
    expect(mid.some((q) => q.operation === 'RECEIVING_CREATE' && ['PENDING', 'FAILED'].includes(q.status))).toBeTruthy()

    await page.unroute(`${apiBase}/customers`)
    await page.unroute(`${apiBase}/receivings`)
    await syncNow(page)
    await syncNow(page)

    const end = await readQueue(page)
    const customerDone = end.find((q) => q.operation === 'CUSTOMER_CREATE' && String(q.payload.name) === uniqueName)
    expect(customerDone?.status).toBe('SYNCED')
  })

  // KNOWN GAP (see docs/PRODUCTION_DECISIONS.md, offline queue): signing in again clears the offline queue (clearOfflineUserSession), so queued work is lost instead of resuming. Needs an owner decision.
  test.fixme('auth expiry pauses sync; login resumes', async ({ page }) => {
    await login(page)
    await enableOfflineQueue(page)
    await page.goto('/customers')
    await expect(page.getByRole('table')).toBeVisible({ timeout: 15_000 })

    const uniqueName = `E2E Auth Cust ${Date.now()}`
    await blockApi(page)
    await page.getByRole('button', { name: /new customer/i }).click()
    await page.getByRole('textbox', { name: 'Customer name *' }).fill(uniqueName)
    await page.getByRole('textbox', { name: 'Phone number *' }).fill(`9617${String(Date.now()).slice(-7)}`)
    await page.getByRole('button', { name: /^Save Customer$/i }).click()
    await expectPendingCustomerInQueue(page, uniqueName)

    await unblockApi(page)
    await page.context().clearCookies()
    await page.getByRole('button', { name: /Pending Sync|Online|Cannot reach server/i }).click()
    await page.getByRole('button', { name: /^Sync now$/i }).click()
    await page.waitForTimeout(1500)
    await expectPendingCustomerInQueue(page, uniqueName)

    // The person signs in again in a fresh tab (the queue lives in the browser, so it is shared by both tabs).
    const fresh = await page.context().newPage()
    await login(fresh)
    await syncNow(fresh)
    await expect
      .poll(async () => {
        const token = await apiToken(fresh)
        const searchRes = await fresh.request.get(
          `${apiBase}/customers?search=${encodeURIComponent(uniqueName)}`,
          { headers: { authorization: `Bearer ${token}` } },
        )
        const body = (await searchRes.json()) as { data: Array<{ name: string }> }
        return body.data.filter((c) => c.name === uniqueName).length
      }, { timeout: 25_000 })
      .toBe(1)
  })

  test('multi-tab duplicate orchestration yields one server customer', async ({ browser }) => {
    const context = await browser.newContext()
    const page1 = await context.newPage()
    const page2 = await context.newPage()
    await login(page1)
    await enableOfflineQueue(page1)
    await page1.goto('/customers')
    await expect(page1.getByRole('table')).toBeVisible({ timeout: 15_000 })

    const uniqueName = `E2E MultiTab ${Date.now()}`
    await blockApi(page1)
    await page1.getByRole('button', { name: /new customer/i }).click()
    await page1.getByRole('textbox', { name: 'Customer name *' }).fill(uniqueName)
    await page1.getByRole('textbox', { name: 'Phone number *' }).fill(`9617${String(Date.now()).slice(-7)}`)
    await page1.getByRole('button', { name: /^Save Customer$/i }).click()
    await expectPendingCustomerInQueue(page1, uniqueName)

    await unblockApi(page1)
    // sessionStorage is per-tab — copy token so tab 2 can sync the shared IndexedDB queue.
    const token = await apiToken(page1)
    await page2.addInitScript(() => sessionStorage.setItem('ship_erp_signed_in', '1'))
    await page2.goto('/customers')
    await expect(page2.getByRole('button', { name: /new customer/i })).toBeVisible({ timeout: 20_000 })
    await Promise.all([syncNow(page1), syncNow(page2)])
    await page1.waitForTimeout(2000)

    const searchRes = await page1.request.get(
      `${apiBase}/customers?search=${encodeURIComponent(uniqueName)}`,
      { headers: { authorization: `Bearer ${token}` } },
    )
    const body = (await searchRes.json()) as { data: Array<{ name: string }> }
    expect(body.data.filter((c) => c.name === uniqueName)).toHaveLength(1)
    await context.close()
  })

  test('offline toggle disabled does not queue new mutations', async ({ page }) => {
    await login(page)
    await disableOfflineQueue(page)
    await page.goto('/customers')
    await expect(page.getByRole('table')).toBeVisible({ timeout: 15_000 })
    await blockApi(page)

    const name = `No Queue ${Date.now()}`
    await page.getByRole('button', { name: /new customer/i }).click()
    await page.getByRole('textbox', { name: 'Customer name *' }).fill(name)
    await page.getByRole('textbox', { name: 'Phone number *' }).fill(`9617${String(Date.now()).slice(-7)}`)
    await page.getByRole('button', { name: /^Save Customer$/i }).click()
    await expect(page.getByText(/requires a connection|Offline queue is disabled|Failed/i).first()).toBeVisible({
      timeout: 10_000,
    })
    const queue = await readQueue(page)
    expect(queue.filter((q) => q.status === 'PENDING' && String(q.payload.name ?? '') === name)).toHaveLength(0)
  })
})
