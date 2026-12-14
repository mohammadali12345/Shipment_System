/**
 * Customer page (14 Dec 2026): a customer signs in with their code, sees only their own goods and money, can tell the office
 * about a payment, and can reach nothing else. Isolated test database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { shipmentStage } from '../services/portal/portalService.js'
import { makeWorld } from './fixtures.js'
import { TEST_PASSWORD } from './testPassword.js'

const prisma = new PrismaClient()
const TAG = `PORTAL-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`
const NIL = '00000000-0000-4000-8000-000000000000'
const NEW_PASSWORD = 'Harbour-Lantern-7319'
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Customer page (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  const call = async (who: string, method: Method, url: string, payload?: unknown) => {
    const res = await app.inject({ method, url: `/api${url}`, payload: payload as never, headers: tok[who] ? { authorization: `Bearer ${tok[who]}` } : {} })
    const body = (res.headers['content-type']?.toString().includes('json') ? JSON.parse(res.body || '{}') : {}) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    return { status: res.statusCode, body, raw: res.body, code: body.error?.code as string | undefined }
  }
  const ok = async (who: string, method: Method, url: string, payload?: unknown) => {
    const r = await call(who, method, url, payload)
    if (r.status >= 300) throw new Error(`${who} ${method} ${url} -> ${r.status} ${r.raw.slice(0, 300)}`)
    return r.body
  }
  const signIn = async (login: string, password: string) => app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: login, password } })
  /** Gives the customer a login and signs in with a new password. */
  const customerLogin = async (who: string, customerId: string, code: string) => {
    const { temporaryPassword, loginName } = await ok('owner', 'POST', `/customers/${customerId}/portal-account`)
    expect(loginName).toBe(code)
    tok[who] = (await signIn(code.toLowerCase(), temporaryPassword)).json().token
    expect((await call(who, 'GET', '/portal/summary')).code).toBe('PASSWORD_CHANGE_REQUIRED')
    await ok(who, 'POST', '/auth/change-password', { currentPassword: temporaryPassword, newPassword: NEW_PASSWORD })
    tok[who] = (await signIn(code, NEW_PASSWORD)).json().token
  }
  let a: Awaited<ReturnType<typeof w.readyDelivery>>, b: Awaited<ReturnType<typeof w.readyDelivery>>

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'finance', 'turkey', 'lebanon', 'admin']) {
      tok[role] = (await signIn(`${role}@dev.shiperp.local`, TEST_PASSWORD)).json().token
    }
    a = await w.readyDelivery(3)
    b = await w.readyDelivery(2)
    await customerLogin('a', a.customer.id, a.customer.code)
    await customerLogin('b', b.customer.id, b.customer.code)
  }, 180_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  it('a customer sees their own goods, stage, amount to pay and money, and nothing of another customer', async () => {
    const summary = await ok('a', 'GET', '/portal/summary')
    expect(summary.customer).toMatchObject({ code: a.customer.code, name: a.customer.name })
    expect(summary.money[0]).toMatchObject({ currency: 'USD', owes: '100.00' })
    expect(summary.goods.inLebanon).toBe(1)
    const { data } = await ok('a', 'GET', '/portal/shipments')
    expect(data).toHaveLength(1)
    expect(data[0]).toMatchObject({ number: a.shipment.shipmentNumber, stage: 'AT_DEPOT', toPayAtDelivery: '100.00', currency: 'USD', parcels: 3 })
    const statement = await ok('a', 'GET', '/portal/statement')
    expect(statement.data[0]).toMatchObject({ currency: 'USD', balance: '100.00' })
    expect((await call('a', 'GET', '/portal/statement.pdf')).status).toBe(200)
    // Nothing of B, and no cost, profit, merchant or internal field anywhere.
    for (const url of ['/portal/summary', '/portal/shipments', '/portal/statement', '/portal/orders', '/portal/payment-notices']) {
      const raw = (await call('a', 'GET', url)).raw
      expect(raw, url).not.toContain(b.customer.code)
      expect(raw, url).not.toContain(b.shipment.shipmentNumber)
      expect(raw, url).not.toMatch(/internalNotes|goodsFunded|commission|profit|merchant"|createdBy|costs?"/i)
    }
  })

  it('a customer reaches no staff route at all, and staff cannot open the customer page', async () => {
    const allowed = new Set(['/api/auth/me', '/api/auth/logout', '/api/auth/change-password'])
    const routes = app.routeAccess.filter((r) => r.authenticated && !r.url.startsWith('/api/portal/') && !allowed.has(r.url))
    expect(routes.length).toBeGreaterThan(150)
    for (const r of routes) {
      const url = r.url.replace(/:[A-Za-z]+/g, NIL).replace(/^\/api/, '')
      const res = await call('a', r.method as Method, url, ['GET', 'DELETE'].includes(r.method) ? undefined : {})
      expect(res.status, `${r.method} ${r.url}`).toBe(403)
    }
    for (const who of ['owner', 'admin', 'finance', 'lebanon']) expect((await call(who, 'GET', '/portal/summary')).status, who).toBe(403)
    // The Admin cannot turn a customer login into staff, or see it among the staff.
    const login = await prisma.user.findUniqueOrThrow({ where: { customerId: a.customer.id } })
    expect((await call('admin', 'PATCH', `/users/${login.id}`, { role: 'OWNER' })).code).toBe('CUSTOMER_LOGIN')
    expect(JSON.stringify((await ok('admin', 'GET', '/users')).data ?? (await ok('admin', 'GET', '/users')))).not.toContain(login.id)
  })

  it('payment notice: moves no money until Finance confirms it; then it is on the statement and lowers what is owed', async () => {
    const before = await w.bal(a.account.id)
    const sent = await ok('a', 'POST', '/portal/payment-notices', { amount: '60', method: 'Bank transfer', reference: 'TR-1', paidOn: new Date().toISOString().slice(0, 10) })
    expect(await w.bal(a.account.id)).toBe(before)
    expect((await ok('a', 'GET', '/portal/summary')).pendingNotices).toEqual([{ amount: '60.00', currency: 'USD' }])
    expect((await call('a', 'POST', '/portal/payment-notices', { amount: '-5', method: 'Bank transfer', paidOn: '2026-01-01' })).status).toBe(400)
    expect((await call('a', 'POST', '/portal/payment-notices', { amount: '5', method: 'Bank transfer', paidOn: '2099-01-01' })).status).toBeGreaterThanOrEqual(400)
    expect((await call('lebanon', 'POST', `/payment-notices/${sent.id}/confirm`, { appliesTo: 'SHIPPING' })).status).toBe(403)
    const list = await ok('finance', 'GET', '/payment-notices?status=PENDING')
    expect(list.data.find((n: { id: string }) => n.id === sent.id)).toMatchObject({ amount: '60.00', customer: { code: a.customer.code } })
    const both = await Promise.all([1, 2].map(() => call('finance', 'POST', `/payment-notices/${sent.id}/confirm`, { appliesTo: 'SHIPPING', cashboxAccountId: w.cashA })))
    // Two clicks at once: one payment only (the second answers with the same payment, or says it is already confirmed).
    expect(both.every((r) => [200, 409].includes(r.status))).toBe(true)
    expect(await w.bal(a.account.id)).toBe('40.00')
    expect(await prisma.ledgerEntry.count({ where: { clientMutationId: `payment-notice-${sent.id}` } })).toBe(1)
    const statement = await ok('a', 'GET', '/portal/statement')
    expect(statement.data[0].balance).toBe('40.00')
    expect(statement.data[0].entries.some((e: { paid: string }) => e.paid === '60.00')).toBe(true)
    expect((await ok('a', 'GET', '/portal/payment-notices')).data[0]).toMatchObject({ status: 'CONFIRMED' })
    // Rejected: nothing moves and the customer sees why.
    const second = await ok('a', 'POST', '/portal/payment-notices', { amount: '10', method: 'Cash at the office', paidOn: new Date().toISOString().slice(0, 10) })
    await ok('finance', 'POST', `/payment-notices/${second.id}/reject`, { reason: 'No transfer received' })
    expect(await w.bal(a.account.id)).toBe('40.00')
    expect((await ok('a', 'GET', '/portal/payment-notices')).data.find((n: { id: string }) => n.id === second.id)).toMatchObject({ status: 'REJECTED', reviewNote: 'No transfer received' })
  })

  it('stages follow the goods; a login can be turned off; Turkey staff cannot make logins', async () => {
    expect(shipmentStage({ status: 'ON_THE_WAY', method: 'AIR' }, { status: 'ON_THE_WAY' }, null).stage).toBe('ON_THE_WAY')
    expect(shipmentStage({ status: 'ARRIVED', method: 'AIR' }, { status: 'ARRIVED' }, null).text).toMatch(/airport/)
    expect(shipmentStage({ status: 'DELIVERED', method: 'SEA' }, { status: 'READY_FOR_DELIVERY' }, { deliveryStatus: 'DELIVERED', goodsHandedOverAt: new Date() }).stage).toBe('DELIVERED')
    expect((await call('turkey', 'POST', `/customers/${b.customer.id}/portal-account`)).status).toBe(403)
    await ok('owner', 'PATCH', `/customers/${b.customer.id}/portal-account`, { active: false })
    expect((await call('b', 'GET', '/portal/summary')).status).toBe(401)
    expect((await signIn(b.customer.code, NEW_PASSWORD)).statusCode).toBe(401)
    expect((await ok('owner', 'GET', `/customers/${b.customer.id}/portal-account`)).account).toMatchObject({ active: false })
  })
})
