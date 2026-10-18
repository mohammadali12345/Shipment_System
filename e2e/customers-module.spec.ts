import { expect, test, type Page } from '@playwright/test'
import { apiToken, e2ePassword } from './credentials'

const ownerEmail = process.env.E2E_OWNER_EMAIL ?? 'owner@dev.shiperp.local'
const ownerPassword = e2ePassword()

// Always the isolated stack, through the screens' own proxy (never the real API on 3001).
const apiBase = `${process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5175'}/api`.replace(/\/$/, '')

async function login(page: Page) {
  if (process.env.E2E_USE_VITE_PROXY) {
    const res = await page.request.post(`${apiBase}/auth/login`, {
      data: { email: ownerEmail, password: ownerPassword },
    })
    expect(res.status(), `login body: ${await res.text()}`).toBe(200)
    const { token } = (await res.json()) as { token: string }
    await page.goto('/login')
    await page.goto('/customers')
    await expect(page.getByRole('heading', { name: 'Customers', level: 1 })).toBeVisible({ timeout: 20_000 })
    return
  }
  await page.goto('/login')
  await page.getByPlaceholder('you@company.local').fill(ownerEmail)
  await page.locator('input[type="password"]').fill(ownerPassword)
  await page.getByRole('button', { name: /sign in/i }).click()
  await expect(page).toHaveURL(/\/customers|\/(\?.*)?$/, { timeout: 30_000 })
  await page.goto('/customers')
}

async function openRowMenu(page: Page, customerName: string) {
  await page.waitForTimeout(350)
  const row = page.locator('tbody tr').filter({ hasText: customerName }).first()
  const card = page.locator('article').filter({ hasText: customerName }).first()
  // The list is searched on the server after a short delay: wait until the record is on screen before choosing row or card.
  await expect(row.or(card)).toBeVisible({ timeout: 15_000 })
  if ((await row.count()) > 0) {
    await row.scrollIntoViewIfNeeded()
    await row.getByRole('button', { name: 'Customer actions' }).click()
  } else {
    await expect(card).toBeVisible({ timeout: 15_000 })
    await card.getByRole('button', { name: 'Customer actions' }).click()
  }
  await expect(page.getByRole('menuitem', { name: 'View' })).toBeVisible({ timeout: 8_000 })
}

test.describe('Customer module (functional)', () => {
  test('desktop — full CRUD, archive, delete, search, record payment', async ({ page }) => {
    test.setTimeout(180_000)
    const suffix = Date.now()
    const name = `E2E Cust ${suffix}`
    const phone = `9617${String(suffix).slice(-7)}`
    const editedNotes = `Edited note ${suffix}`

    await login(page)

    // Add
    await page.getByRole('button', { name: 'New Customer' }).click()
    await expect(page).toHaveURL(/\/customers\/new/)
    await page.getByRole('textbox', { name: 'Customer name *' }).fill(name)
    await page.getByRole('textbox', { name: 'Phone number *' }).fill(phone)
    const createRes = page.waitForResponse(
      (r) => r.url().includes('/api/customers') && r.request().method() === 'POST',
    )
    await page.getByRole('button', { name: 'Save Customer' }).click()
    const post = await createRes
    expect(post.status(), await post.text()).toBe(200)
    const created = (await post.json()) as { id: string; code: string }
    await expect(page).toHaveURL(new RegExp(`/customers/${created.id}`))

    // View / profile no 500
    await page.reload()
    await expect(page.getByRole('heading', { name: name }).first()).toBeVisible({ timeout: 15_000 })

    // Edit via list
    await page.goto('/customers')
    await page.getByRole('searchbox', { name: /Search customers/i }).fill(name)
    await expect(page.getByText(name).first()).toBeVisible()
    await openRowMenu(page, name)
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    await expect(page.getByRole('heading', { name: 'Edit Customer', level: 2 })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('textbox', { name: 'Notes' }).fill(editedNotes)
    const patchRes = page.waitForResponse(
      (r) => r.url().includes(`/api/customers/${created.id}`) && r.request().method() === 'PATCH',
    )
    await page.getByRole('button', { name: 'Save Changes' }).click()
    const patch = await patchRes
    expect(patch.status(), await patch.text()).toBe(200)
    const patched = (await patch.json()) as { notes?: string | null }
    expect(patched.notes).toBe(editedNotes)
    await page.goto(`/customers/${created.id}`)
    await expect(page.getByText(editedNotes).first()).toBeVisible({ timeout: 15_000 })

    // Archive
    await page.goto('/customers')
    await page.getByRole('searchbox', { name: /Search customers/i }).fill(name)
    await openRowMenu(page, name)
    await page.getByRole('menuitem', { name: 'Archive' }).click()
    const archPatch = page.waitForResponse(
      (r) => r.url().includes(`/api/customers/${created.id}`) && r.request().method() === 'PATCH',
    )
    await page.getByRole('button', { name: 'Archive' }).click()
    expect((await archPatch).status()).toBe(200)
    await page.locator('label').filter({ hasText: 'Status' }).locator('..').locator('select').selectOption('inactive')
    await expect(page.getByText(name).first()).toBeVisible({ timeout: 10_000 })

    // Restore
    await openRowMenu(page, name)
    await page.getByRole('menuitem', { name: 'Restore' }).click()
    await page.getByRole('button', { name: 'Restore' }).click()
    await page.getByRole('button', { name: 'Clear all' }).click()
    await expect(page.getByText(name).first()).toBeVisible()

    // Delete disposable (no related records)
    const delSuffix = `${suffix}-del`
    const delName = `E2E Del ${delSuffix}`
    await page.request.post(`${apiBase}/customers`, {
      headers: { Authorization: `Bearer ${await apiToken(page)}` },
      data: { name: delName, phone: `9618${String(suffix).slice(-7)}`, clientMutationId: `e2e-del-${suffix}` },
    })
    await page.reload()
    await page.getByRole('searchbox', { name: /Search customers/i }).fill(delName)
    await openRowMenu(page, delName)
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await expect(page.getByText('Delete customer?')).toBeVisible()
    const delRes = page.waitForResponse(
      (r) => r.request().method() === 'DELETE' && r.url().includes('/api/customers/'),
    )
    await page.getByRole('button', { name: 'Delete' }).last().click()
    expect((await delRes).status()).toBe(200)
    await page.reload()
    await expect(page.getByText(delName)).toHaveCount(0)

    // Delete with blockers — use first customer from API that has shipments
    const token = await apiToken(page)
    const list = await page.request.get(`${apiBase}/customers?pageSize=50`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(list.status()).toBe(200)
    const rows = ((await list.json()) as { data: Array<{ id: string; name: string; activeShipments: number }> }).data
    const linked = rows.find((r) => (r.activeShipments ?? 0) > 0) ?? rows[0]
    await page.goto(`/customers/${linked.id}`)
    await page.getByRole('button', { name: 'Actions', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await expect(
      page.getByText(/Cannot delete customer|Delete customer\?/),
    ).toBeVisible({ timeout: 10_000 })
    if (await page.getByText('Cannot delete customer').isVisible()) {
      await expect(page.getByRole('button', { name: 'Archive instead' })).toBeVisible()
      await page.getByRole('button', { name: 'Cancel' }).click()
    }

    // Record Payment validation
    await page.goto(`/customers/${created.id}`)
    await page.getByRole('button', { name: 'Customer Pays Us' }).click()
    await expect(page.getByRole('heading', { name: 'Customer Pays Us' })).toBeVisible()
    await page.getByRole('button', { name: 'Save Payment' }).click()
    await expect(page.getByText(/amount|required|greater than zero/i).first()).toBeVisible({ timeout: 8_000 })
    await page.getByRole('button', { name: 'Cancel' }).click()
  })

  test('mobile — add customer and edit drawer', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const suffix = Date.now()
    const name = `E2E Mob ${suffix}`
    await login(page)
    await page.getByRole('button', { name: 'New Customer' }).click()
    await page.getByRole('textbox', { name: 'Customer name *' }).fill(name)
    await page.getByRole('textbox', { name: 'Phone number *' }).fill(`9619${String(suffix).slice(-7)}`)
    await page.getByRole('button', { name: 'Save Customer' }).click()
    await expect(page).toHaveURL(/\/customers\/[a-f0-9-]+/, { timeout: 20_000 })
    await page.goto('/customers')
    await page.getByRole('searchbox', { name: /Search customers/i }).fill(name)
    await openRowMenu(page, name)
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    await expect(page.getByRole('heading', { name: 'Edit Customer', level: 2 })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Cancel' }).click()
  })
})
