/**
 * Customer 360 (read-only additions, 26 Nov 2026): shared cartons on the customer page, unused credit, the
 * cross-record timeline (permission-filtered), and the customer's credit notes. Isolated test database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `C360-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(!runIntegration)('Customer 360 (isolated database)', () => {
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  const call = async (role: string, method: 'GET' | 'POST', url: string, payload?: unknown) => {
    const res = await app.inject({ method, url: `/api${url}`, payload: payload as never, headers: { authorization: `Bearer ${tok[role]}` } })
    return { status: res.statusCode, body: JSON.parse(res.body || '{}') as Record<string, any> } // eslint-disable-line @typescript-eslint/no-explicit-any
  }
  const ok = async (role: string, method: 'GET' | 'POST', url: string, payload?: unknown) => {
    const r = await call(role, method, url, payload)
    if (r.status >= 300) throw new Error(`${role} ${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`)
    return r.body
  }
  let usd = ''; let goodsType = ''; let cashbox = ''; let merchant = ''; let A = ''; let B = ''; let shared = ''

  beforeAll(async () => {
    app = await buildApp()
    for (const role of ['owner', 'turkey', 'finance']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (JSON.parse(res.body) as { token: string }).token
    }
    usd = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
    goodsType = (await prisma.goodsType.findFirstOrThrow({ where: { active: true } })).id
    cashbox = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd, label: { contains: 'Lebanon', mode: 'insensitive' } }, orderBy: { createdAt: 'asc' } })).id
    merchant = (await prisma.merchant.create({ data: { code: uid('M').slice(-20), name: uid('merchant') } })).id
    A = (await ok('turkey', 'POST', '/customers', { name: uid('A'), phone: '+96170600001', seaShippingRatePerKg: '5.00' })).id
    B = (await ok('turkey', 'POST', '/customers', { name: uid('B'), phone: '+96170600002', seaShippingRatePerKg: '5.00' })).id
    const ln = (customerId: string, value: string) => ({ customerId, goodsTypeId: goodsType, pieces: 1, weightKg: '2', goodsInvoiceValue: value, goodsCurrencyId: usd })
    shared = (await ok('turkey', 'POST', '/receivings', { customerId: A, merchantId: merchant, goodsTypeId: goodsType, description: 'shared', parcels: 1, pieces: 2, weightKg: '4', goodsInvoiceValue: '0', goodsCurrencyId: usd, lines: [ln(A, '30.00'), ln(B, '20.00')], clientMutationId: uid('r') })).id
    await ok('owner', 'POST', `/receivings/${shared}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: '0' })
    // B pays 50 at the office for goods: 20 settles B's goods, 30 is unused credit.
    const accB = await prisma.account.findFirstOrThrow({ where: { customerId: B } })
    await ok('finance', 'POST', '/payments', { accountId: accB.id, amount: '50.00', paymentMethod: 'Cash', cashboxAccountId: cashbox, appliesTo: 'GOODS', allowCredit: true, clientMutationId: uid('p') })
  }, 120_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  it('a shared carton owned by another customer shows on the customer page, marked shared', async () => {
    const b = await ok('owner', 'GET', `/customers/${B}`)
    const row = b.receivings.find((r: { id: string }) => r.id === shared)
    expect(row?.sharedCarton).toBe(true)
    const a = await ok('owner', 'GET', `/customers/${A}`)
    expect(a.receivings.find((r: { id: string }) => r.id === shared)?.sharedCarton).toBe(true)
  })

  it('unused credit is shown to finance-sensitive users and hidden from others', async () => {
    const b = await ok('owner', 'GET', `/customers/${B}`)
    expect(b.unusedCredit).toEqual([{ currencyId: usd, amount: '30.00' }])
    const hidden = await ok('turkey', 'GET', `/customers/${B}`)
    expect(hidden.unusedCredit).toEqual([])
  })

  it('the timeline spans records, newest first, and hides money from users without finance access', async () => {
    const full = await ok('owner', 'GET', `/customers/${B}/timeline`)
    const kinds = new Set(full.events.map((e: { kind: string }) => e.kind))
    expect([...kinds].sort()).toEqual(expect.arrayContaining(['CUSTOMER', 'MONEY', 'RECEIVING']))
    const rec = full.events.find((e: { kind: string; link: { id: string } | null }) => e.kind === 'RECEIVING' && e.link?.id === shared)
    expect(rec.title).toContain('shared carton')
    expect(rec.detail).toContain('USD 20.00')
    const times = full.events.map((e: { at: string }) => e.at)
    expect([...times].sort().reverse()).toEqual(times)
    const turkey = await ok('turkey', 'GET', `/customers/${B}/timeline`)
    expect(turkey.events.some((e: { kind: string; amount: string | null }) => e.kind === 'MONEY' || e.amount !== null)).toBe(false)
    expect((await call('turkey', 'GET', `/customers/${B}/timeline?limit=5`)).body.events.length).toBeLessThanOrEqual(20)
  })

  it('the customer credit-notes list answers (empty here) and unknown customers are 404', async () => {
    expect((await ok('owner', 'GET', `/customers/${B}/credit-notes`)).data).toEqual([])
    expect((await call('owner', 'GET', '/customers/00000000-0000-0000-0000-000000000000/timeline')).status).toBe(404)
  })
})
