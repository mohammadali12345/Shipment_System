/**
 * End-to-end: one order through the whole connected workflow over HTTP, each step done by the role that owns it, and
 * the other roles refused. Isolated test database only. Scenarios (owner's list): 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12,
 * 13, 14, 15, 16 (4 — shared receiving — is covered in p0-workflow-fixes).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `E2E-T-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(!runIntegration)('Connected workflow end to end (isolated database)', () => {
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  const call = async (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) => {
    const res = await app.inject({ method, url: `/api${url}`, payload: payload as never, headers: { authorization: `Bearer ${tok[role]}` } })
    let body: unknown = null
    try { body = JSON.parse(res.body) } catch { /* not json */ }
    return { status: res.statusCode, body: body as Record<string, unknown> & { code?: string } }
  }
  const ok = async (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) => {
    const r = await call(role, method, url, payload)
    if (r.status >= 300) throw new Error(`${role} ${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`)
    return r.body as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  }

  let usd = ''; let goodsType = ''; let cashbox = ''; let turkeyBox = ''; let driverId = ''
  let customerId = ''; let orderId = ''; let mo1 = ''; let mo2 = ''; let m1 = ''; let m2 = ''
  let r1 = ''; let r2 = ''; let r3 = ''; let shipmentId = ''; let loadId = ''; let deliveryId = ''

  beforeAll(async () => {
    app = await buildApp()
    for (const role of ['owner', 'turkey', 'lebanon', 'finance', 'admin']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (JSON.parse(res.body) as { token: string }).token
    }
    usd = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
    goodsType = (await prisma.goodsType.findFirstOrThrow({ where: { active: true } })).id
    turkeyBox = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currency: { code: 'USD' }, label: { contains: 'Turkey', mode: 'insensitive' } }, orderBy: { createdAt: 'asc' } })).id
    cashbox = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd, label: { contains: 'Lebanon', mode: 'insensitive' } }, orderBy: { createdAt: 'asc' } })).id
    driverId = (await prisma.driver.create({ data: { code: uid('D').slice(-20), name: uid('driver'), phone: '+96171111111' } })).id
  }, 120_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  it('1-3: Turkey creates the customer, the order and two merchant orders; goods arrive for one (partial)', async () => {
    customerId = (await ok('turkey', 'POST', '/customers', { name: uid('cust'), phone: '+96170555555', seaShippingRatePerKg: '5.00', clientMutationId: uid('c') })).id
    orderId = (await ok('turkey', 'POST', '/customer-orders', { customerId, description: 'Two merchants', goodsCurrencyId: usd })).id
    m1 = (await prisma.merchant.create({ data: { code: uid('M').slice(-20), name: uid('merchant-1') } })).id
    m2 = (await prisma.merchant.create({ data: { code: uid('M').slice(-20), name: uid('merchant-2') } })).id
    mo1 = (await ok('turkey', 'POST', '/customer-orders/merchant-orders', { customerOrderId: orderId, merchantId: m1, goodsCurrencyId: usd })).id
    mo2 = (await ok('turkey', 'POST', '/customer-orders/merchant-orders', { customerOrderId: orderId, merchantId: m2, goodsCurrencyId: usd })).id

    // Lebanon cannot receive goods; Turkey can — linked to the merchant order, weight not measured yet.
    expect((await call('lebanon', 'POST', '/receivings', {})).status).toBe(403)
    const base = { customerId, goodsTypeId: goodsType, parcels: 1, pieces: 2, goodsInvoiceValue: '300.00', goodsCurrencyId: usd }
    r1 = (await ok('turkey', 'POST', '/receivings', { ...base, merchantId: m1, merchantOrderId: mo1, clientMutationId: uid('r') })).id
    r2 = (await ok('turkey', 'POST', '/receivings', { ...base, merchantId: m1, merchantOrderId: mo1, clientMutationId: uid('r') })).id
    r3 = (await ok('turkey', 'POST', '/receivings', { ...base, merchantId: m2, merchantOrderId: mo2, weightKg: '4', clientMutationId: uid('r') })).id

    const ws = await ok('turkey', 'GET', `/customer-orders/${orderId}/workspace`)
    expect(ws.merchantOrders).toHaveLength(2)
    expect(ws.merchantOrders.flatMap((m: { receivings: unknown[] }) => m.receivings)).toHaveLength(3)
    // Turkey staff cannot see deliveries: the workspace says so instead of exposing them.
    expect(ws.hidden.deliveries).toBe(true)
  }, 120_000)

  it('6: bulk confirmation keeps per-entry results (one refused, others saved)', async () => {
    const res = await ok('turkey', 'POST', '/receivings/bulk/confirm-weight', { items: [{ id: r1, weightKg: '6' }, { id: r2, weightKg: '4' }, { id: r3, weightKg: '9' }] })
    const results = (res.results ?? res.data ?? res) as Array<{ id: string; ok: boolean; code?: string }>
    const byId = Object.fromEntries(results.map((x) => [x.id, x]))
    expect(byId[r1].ok).toBe(true)
    expect(byId[r2].ok).toBe(true)
    expect(byId[r3].ok).toBe(false) // already weighed at receiving
    const goods = await ok('turkey', 'POST', '/receivings/bulk/confirm-goods', { ids: [r1, r2, r3], responsibility: 'CUSTOMER_DIRECT' })
    expect(((goods.results ?? goods.data ?? goods) as Array<{ ok: boolean }>).every((x) => x.ok)).toBe(true)
  }, 120_000)

  it('5, 7: the queues show goods ready to ship; shipment created and put on a load', async () => {
    const before = await ok('turkey', 'GET', `/receivings?queue=no-shipment&customerId=${customerId}&pageSize=10`)
    expect(before.pagination.total).toBe(3)
    shipmentId = (await ok('turkey', 'POST', `/receivings/${r1}/create-shipment`, { method: 'SEA', shippingCurrencyId: usd, clientMutationId: uid('s') })).id
    for (const r of [r2, r3]) await ok('turkey', 'POST', `/receivings/${r}/create-shipment`, { method: 'SEA', shippingCurrencyId: usd, clientMutationId: uid('s') })
    loadId = (await ok('turkey', 'POST', '/loads', { method: 'SEA', origin: 'Istanbul', destination: 'Beirut', clientMutationId: uid('l') })).id
    await prisma.load.update({ where: { id: loadId }, data: { depotHandoverRequired: false } }) // a pre-4-Dec-2026 load: no mandatory depot handover (rule tested in operations-workflow)
    const shipments = (await ok('turkey', 'GET', `/shipments?customerId=${customerId}&pageSize=10`)).data as Array<{ id: string }>
    await ok('turkey', 'POST', '/shipments/assign-load', { shipmentIds: shipments.map((s) => s.id), loadId })
    expect((await ok('turkey', 'GET', `/shipments?queue=no-load&customerId=${customerId}&pageSize=1`)).pagination.total).toBe(0)
  }, 120_000)

  it('8-9: Turkey dispatches; only Lebanon checks in, unloads and marks ready', async () => {
    await ok('turkey', 'PATCH', `/loads/${loadId}/status`, { status: 'ON_THE_WAY' })
    expect((await call('turkey', 'POST', `/loads/${loadId}/process-arrival`, {})).status).toBe(403)
    await ok('lebanon', 'POST', `/loads/${loadId}/process-arrival`, { clientMutationId: uid('arr') })
    expect((await call('turkey', 'PATCH', `/loads/${loadId}/status`, { status: 'UNLOADING' })).status).toBe(403)
    // Closing before Ready is refused by the transitions; closing before check-in is refused by P0-1 (tested elsewhere).
    await ok('lebanon', 'PATCH', `/loads/${loadId}/status`, { status: 'UNLOADING' })
    await ok('lebanon', 'PATCH', `/loads/${loadId}/status`, { status: 'READY_FOR_DELIVERY' })
    const dl = await ok('lebanon', 'GET', `/deliveries?loadId=${loadId}&pageSize=10`)
    expect(dl.pagination.total).toBe(3)
    deliveryId = (dl.data as Array<{ id: string; shipment: { id: string } }>).find((d) => d.shipment.id === shipmentId)!.id
  }, 120_000)

  it('11: an office payment lowers what is left at the door, then the door collection settles it', async () => {
    const account = await prisma.account.findFirstOrThrow({ where: { customerId, currencyId: usd } })
    // Finance records 10.00 at the office "for shipping"; Turkey cannot.
    expect((await call('turkey', 'POST', '/payments', {})).status).toBe(403)
    await ok('finance', 'POST', '/payments', { accountId: account.id, amount: '10.00', paymentMethod: 'Cash', cashboxAccountId: cashbox, appliesTo: 'SHIPPING', clientMutationId: uid('p') })
    // The payment goes to the oldest open delivery (lowest delivery number); it is counted once in total.
    const all = (await ok('lebanon', 'GET', `/deliveries?loadId=${loadId}&pageSize=10`)).data as Array<{ id: string; deliveryNumber: string; officeCredit: string }>
    expect(all.reduce((n, d) => n + Number(d.officeCredit), 0)).toBe(10)
    const credited = all.filter((d) => Number(d.officeCredit) > 0)
    expect(credited).toHaveLength(1)
    expect(credited[0].deliveryNumber).toBe([...all].sort((a, b) => a.deliveryNumber.localeCompare(b.deliveryNumber))[0].deliveryNumber)
    deliveryId = credited[0].id
    const after = await ok('lebanon', 'GET', `/deliveries/${deliveryId}`)
    const due = Number(after.amountDue)
    expect(Number(after.officeCredit)).toBe(10)
    expect(Number(after.remainingAtDoor)).toBe(due - 10)

    // 10: Lebanon gives the delivery to the driver; Turkey cannot.
    expect((await call('turkey', 'POST', `/deliveries/${deliveryId}/assign-driver`, { driverId })).status).toBe(403)
    await ok('lebanon', 'POST', `/deliveries/${deliveryId}/assign-driver`, { driverId })
    await ok('lebanon', 'PATCH', `/deliveries/${deliveryId}/status`, { status: 'OUT_FOR_DELIVERY' })
    // The driver collects exactly what was left; no cashbox = the driver holds it until the hand over.
    await ok('lebanon', 'POST', '/collections', { deliveryId, amount: (due - 10).toFixed(2), paymentMethod: 'Cash', clientMutationId: uid('col') })
    await ok('lebanon', 'PATCH', `/deliveries/${deliveryId}/status`, { status: 'DELIVERED' })
    const done = await ok('lebanon', 'GET', `/deliveries/${deliveryId}`)
    expect(done.paymentStatus).toBe('PAID')
    expect(Number(done.remainingAtDoor)).toBe(0)
  }, 120_000)

  it('14: the driver hands the cash over (Lebanon); the driver no longer holds it', async () => {
    const overview = await ok('lebanon', 'GET', '/handovers/overview')
    const row = (overview.data as Array<{ driver: { id: string }; money: { cashHeld: string } }>).find((r) => r.driver.id === driverId)!
    expect(Number(row.money.cashHeld)).toBeGreaterThan(0)
    await ok('lebanon', 'POST', '/handovers', { driverId, cashboxAccountId: cashbox, clientMutationId: uid('h') })
    const again = await ok('lebanon', 'GET', '/handovers/overview')
    expect(Number((again.data as Array<{ driver: { id: string }; money: { cashHeld: string } }>).find((r) => r.driver.id === driverId)!.money.cashHeld)).toBe(0)
  }, 120_000)

  it('15: a failed delivery appears in the Lebanon exceptions queue', async () => {
    const before = (await ok('lebanon', 'GET', '/deliveries?queue=exceptions&pageSize=1')).pagination.total
    const other = (await ok('lebanon', 'GET', `/deliveries?loadId=${loadId}&pageSize=10`)).data.find((d: { id: string }) => d.id !== deliveryId)
    await ok('lebanon', 'POST', `/deliveries/${other.id}/assign-driver`, { driverId })
    await ok('lebanon', 'PATCH', `/deliveries/${other.id}/status`, { status: 'OUT_FOR_DELIVERY' })
    await ok('lebanon', 'PATCH', `/deliveries/${other.id}/status`, { status: 'FAILED', failureReason: 'Nobody at the address' })
    expect((await ok('lebanon', 'GET', '/deliveries?queue=exceptions&pageSize=1')).pagination.total).toBe(before + 1)
  }, 120_000)

  it('12: a deposit on the order; Finance and Turkey cannot reverse it, the Owner can, with a reason', async () => {
    await ok('turkey', 'POST', `/customer-orders/${orderId}/deposit`, { amount: '15.00', cashboxAccountId: cashbox, clientMutationId: uid('dep') })
    const deps = await ok('turkey', 'GET', `/customer-orders/${orderId}/deposits`)
    const entryId = deps.data[0].id as string
    expect((await call('turkey', 'POST', `/customer-orders/${orderId}/deposits/${entryId}/reverse`, { reason: 'mistake made' })).status).toBe(403)
    expect((await call('finance', 'POST', '/reversals', { kind: 'ORDER_DEPOSIT', id: entryId, reason: 'mistake made' })).status).toBe(403)
    const short = await call('owner', 'POST', `/customer-orders/${orderId}/deposits/${entryId}/reverse`, { reason: 'no' })
    expect(short.status).toBe(422)
    expect(short.body.code ?? (short.body.error as { code?: string } | undefined)?.code).toBe('REASON_REQUIRED')
    await ok('owner', 'POST', `/customer-orders/${orderId}/deposits/${entryId}/reverse`, { reason: 'entered twice' })
    const after = await ok('owner', 'GET', `/customer-orders/${orderId}/deposits`)
    expect(after.data[0].reversal.reason).toBe('entered twice')
  }, 120_000)

  it('13: Finance pays a merchant from the "merchants we owe" queue definition', async () => {
    // Merchant goods money confirmed as "company advances" creates what we owe the merchant.
    const r = (await ok('turkey', 'POST', '/receivings', { customerId, merchantId: m2, goodsTypeId: goodsType, parcels: 1, pieces: 1, weightKg: '1', goodsInvoiceValue: '50.00', goodsCurrencyId: usd, clientMutationId: uid('r') })).id
    await ok('turkey', 'POST', '/receivings/bulk/confirm-goods', { ids: [r], responsibility: 'COMPANY_ADVANCES' })
    const merchantAccount = await prisma.account.findFirstOrThrow({ where: { merchantId: m2, currencyId: usd } })
    const owed = (await ok('finance', 'GET', `/accounts?type=MERCHANT&outstanding=true&search=${encodeURIComponent((await prisma.merchant.findUniqueOrThrow({ where: { id: m2 } })).name)}&pageSize=5`)).data as Array<{ id: string; balance: string }>
    const row = owed.find((a) => a.id === merchantAccount.id)!
    expect(Math.abs(Number(row.balance))).toBeGreaterThan(0)
    await ok('finance', 'POST', '/payments', { accountId: merchantAccount.id, amount: Math.abs(Number(row.balance)).toFixed(2), paymentMethod: 'Cash', cashboxAccountId: turkeyBox, clientMutationId: uid('mp') })
    const left = (await ok('finance', 'GET', `/accounts?type=MERCHANT&outstanding=true&search=${encodeURIComponent((await prisma.merchant.findUniqueOrThrow({ where: { id: m2 } })).name)}&pageSize=5`)).data as Array<{ id: string }>
    expect(left.some((a) => a.id === merchantAccount.id)).toBe(false)
  }, 120_000)

  it('16: each role reads its own workspace queues only; the order workspace reflects the progress', async () => {
    expect((await call('lebanon', 'GET', `/customer-orders/${orderId}/workspace`)).status).toBe(403) // no orders:read
    const ws = await ok('owner', 'GET', `/customer-orders/${orderId}/workspace`)
    const delivered = (ws.shipments as Array<{ delivery: { deliveryStatus: string } | null }>).filter((s) => s.delivery?.deliveryStatus === 'DELIVERED')
    expect(delivered).toHaveLength(1)
    expect(ws.hidden).toEqual({ shipments: false, loads: false, deliveries: false })
  }, 60_000)
})
