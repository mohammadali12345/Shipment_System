import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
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
    expect(res.ok(), `login failed: ${res.status()} ${await res.text()}`).toBeTruthy()
    const { token } = (await res.json()) as { token: string }
    await page.goto('/login')
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible({ timeout: 20_000 })
    return
  }
  await page.goto('/login')
  await page.getByPlaceholder('you@company.local').fill(ownerEmail)
  await page.locator('input[type="password"]').fill(ownerPassword)
  await page.getByRole('button', { name: /sign in/i }).click()
  await expect(page).toHaveURL(/\/(\?.*)?$/)
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible({ timeout: 20_000 })
}

async function bearerToken(page: Page): Promise<string> {
  const token = await apiToken(page)
  expect(token).toBeTruthy()
  return token!
}

async function apiJson<T>(
  request: APIRequestContext,
  token: string,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await request.fetch(`${apiBase}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    data: body !== undefined ? JSON.stringify(body) : undefined,
  })
  expect(res.ok(), `${method} ${path} → ${res.status()} ${await res.text()}`).toBeTruthy()
  return (await res.json()) as T
}

test.describe('Business flow (owner)', () => {
  test('receiving → shipment → load → arrival → ledger UI', async ({ page }) => {
    const suffix = Date.now()
    const customerName = `E2E Biz Cust ${suffix}`
    const phone = `9617${String(suffix).slice(-7)}`

    await login(page)
    const token = await bearerToken(page)
    const request = page.request

    const merchants = await apiJson<{ data: Array<{ id: string }> }>(
      request,
      token,
      'GET',
      '/merchants?pageSize=1',
    )
    const merchantId = merchants.data[0]?.id
    expect(merchantId).toBeTruthy()

    const goodsTypes = await apiJson<Array<{ id: string }> | { data: Array<{ id: string }> }>(
      request,
      token,
      'GET',
      '/goods-types',
    )
    const goodsTypeId = Array.isArray(goodsTypes) ? goodsTypes[0]?.id : goodsTypes.data[0]?.id
    expect(goodsTypeId).toBeTruthy()

    const currencies = await apiJson<Array<{ id: string; code: string }> | { data: Array<{ id: string; code: string }> }>(
      request,
      token,
      'GET',
      '/currencies',
    )
    const currencyList = Array.isArray(currencies) ? currencies : currencies.data
    const usd = currencyList.find((c) => c.code === 'USD') ?? currencyList[0]
    expect(usd?.id).toBeTruthy()

    const customer = await apiJson<{ id: string; code: string }>(request, token, 'POST', '/customers', {
      name: customerName,
      phone,
      clientMutationId: `e2e-biz-cust-${suffix}`,
    })

    const receiving = await apiJson<{ id: string; receivingNumber: string }>(
      request,
      token,
      'POST',
      '/receivings',
      {
        customerId: customer.id,
        merchantId,
        goodsTypeId,
        description: `E2E biz receiving ${suffix}`,
        parcels: 1,
        pieces: 1,
        weightKg: '5.000',
        goodsInvoiceValue: '100.00',
        goodsCurrencyId: usd!.id,
        clientMutationId: `e2e-biz-rcv-${suffix}`,
      },
    )

    const shipment = await apiJson<{ id: string; shipmentNumber: string }>(
      request,
      token,
      'POST',
      `/receivings/${receiving.id}/create-shipment`,
      {
        method: 'AIR',
        shippingCurrencyId: usd!.id,
        clientMutationId: `e2e-biz-shp-${suffix}`,
      },
    )

    const load = await apiJson<{ id: string; loadNumber: string }>(request, token, 'POST', '/loads', {
      method: 'AIR',
      origin: 'Istanbul',
      destination: 'Beirut',
      clientMutationId: `e2e-biz-load-${suffix}`,
    })

    await apiJson(request, token, 'POST', '/shipments/assign-load', {
      shipmentIds: [shipment.id],
      loadId: load.id,
    })

    await apiJson(request, token, 'PATCH', `/loads/${load.id}/status`, { status: 'ON_THE_WAY' })
    await apiJson(request, token, 'PATCH', `/loads/${load.id}/status`, { status: 'ARRIVED' })

    const arrival = await apiJson<{ created: Array<{ id: string }> }>(
      request,
      token,
      'POST',
      `/loads/${load.id}/process-arrival`,
      { clientMutationId: `e2e-biz-arrival-${suffix}` },
    )
    expect(arrival.created.length).toBeGreaterThanOrEqual(1)

    await page.goto('/turkey-receiving')
    await expect(page.getByText('Receiving', { exact: true }).first()).toBeVisible({ timeout: 15_000 })
    await page.getByPlaceholder(/Search customer, code/i).fill(receiving.receivingNumber)
    await expect(page.getByText(receiving.receivingNumber).first()).toBeVisible({ timeout: 15_000 })

    await page.goto('/shipments')
    await expect(page.getByText('Shipments').first()).toBeVisible({ timeout: 15_000 })
    await page.getByPlaceholder(/Search shipments/i).fill(shipment.shipmentNumber)
    await expect(page.getByText(shipment.shipmentNumber).first()).toBeVisible({ timeout: 15_000 })

    await page.goto(`/loads/${load.id}`)
    await expect(page.getByText(load.loadNumber).first()).toBeVisible({ timeout: 15_000 })

    await page.goto('/lebanon-arrival')
    await expect(page.getByText('Arrival', { exact: true }).first()).toBeVisible({ timeout: 15_000 })

    await page.goto('/deliveries')
    await expect(page.getByText('Deliveries', { exact: true }).first()).toBeVisible({ timeout: 15_000 })
    await page.getByPlaceholder(/Search shipment ID, customer name/i).fill(customerName)
    await expect(page.getByText(customerName).first()).toBeVisible({ timeout: 15_000 })

    await page.goto('/accounts')
    await expect(page.getByText('Payment History').first()).toBeVisible({ timeout: 15_000 })
    await page.getByPlaceholder(/Search code, name, phone/i).fill(customerName)
    await expect(page.getByText(customerName).first()).toBeVisible({ timeout: 15_000 })

    await page.goto('/reports')
    await expect(page.getByText('Reports').first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('Customer Balances').first()).toBeVisible()
  })
})
