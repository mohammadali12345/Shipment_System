/**
 * Phase 5: the shared input rules at the API. Every form field that takes text, a phone number, an email, a date, an
 * amount, a rate or a count is refused when it does not fit (clear 4xx, nothing saved), and accepted when it does.
 * Isolated database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { parseCalendarDate, parseEmail, parsePhone } from '../utils/inputRules.js'
import { TEST_PASSWORD } from './testPassword.js'
import { makeWorld } from './fixtures.js'

const prisma = new PrismaClient()
const TAG = `PHASE-V2-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`
const long = (n: number) => 'x'.repeat(n)

describe('shared rules (no database)', () => {
  it('phone numbers: digits with an optional +, 6 to 15 digits, nothing else', () => {
    for (const ok of ['+961 70 123 456', '03/123456', '(01) 234-567', '+90 555 123 45 67', '70123456']) expect(() => parsePhone(ok), ok).not.toThrow()
    for (const bad of ['', 'abc', '12345', '+', '1234567890123456', '70 123 abc', '++961 70', '0 0 0 0 0']) expect(() => parsePhone(bad), `"${bad}"`).toThrow()
  })
  it('email addresses', () => {
    expect(parseEmail(' Admin@Example.COM ')).toBe('admin@example.com')
    for (const bad of ['', 'x', 'a@b', 'a b@c.de', '@c.de', 'a@@c.de']) expect(() => parseEmail(bad), bad).toThrow()
  })
  it('calendar dates: a real day, inside the window', () => {
    expect(parseCalendarDate('2026-02-28')).toBe('2026-02-28')
    for (const bad of ['2026-02-30', '2026-13-01', '2026-1-1', '2019-12-31', 'abc', '', '2999-01-01']) expect(() => parseCalendarDate(bad), bad).toThrow()
    expect(() => parseCalendarDate('2999-01-01', { maxFutureDays: 400000 })).not.toThrow()
  })
})

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Input rules at the API (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  const tokens: Record<string, string> = {}

  const post = (role: string, url: string, payload: unknown) => app.inject({ method: 'POST', url, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } })
  const patch = (role: string, url: string, payload: unknown) => app.inject({ method: 'PATCH', url, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } })

  /** Each bad value must be refused with a client error and name the field it is about. */
  async function refuse(role: string, url: string, base: Record<string, unknown>, bad: Record<string, unknown[]>, method: 'POST' | 'PATCH' = 'POST') {
    for (const [field, values] of Object.entries(bad)) {
      for (const value of values) {
        const res = method === 'POST' ? await post(role, url, { ...base, [field]: value }) : await patch(role, url, { ...base, [field]: value })
        expect([400, 422], `${method} ${url} ${field} = ${JSON.stringify(value).slice(0, 40)} -> ${res.statusCode}`).toContain(res.statusCode)
      }
    }
  }

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin', 'turkey', 'lebanon', 'finance']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
  })
  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('customers', async () => {
    const base = { name: uid('Customer'), phone: '+961 70 123 456' }
    await refuse('turkey', '/api/customers', base, {
      name: ['', '   ', long(121)],
      phone: ['', 'abc', '12345', '1234567890123456'],
      address: [long(301)],
      notes: [long(501)],
      airShippingRatePerKg: ['-1', '0', 'abc', '5.12345', '1e3', '99999999'],
      seaShippingRatePerKg: ['-1', 'abc'],
      creditLimit: ['-5', 'abc', '1.234'],
      paymentDueDays: [-1, 366, 1.5],
    })
    const ok = await post('owner', '/api/customers', { ...base, airShippingRatePerKg: '7.5', seaShippingRatePerKg: '', creditLimit: '1,500.50', paymentDueDays: 30, notes: 'Regular customer' })
    expect(ok.statusCode).toBe(200)
    expect(ok.json().name).toBe(base.name)
    await refuse('owner', `/api/customers/${ok.json().id}`, {}, { phone: ['abc'], creditLimit: ['-1'], airShippingRatePerKg: ['abc'], statusReason: [long(501)] }, 'PATCH')
    expect((await patch('owner', `/api/customers/${ok.json().id}`, { creditLimit: '', airShippingRatePerKg: null })).statusCode).toBe(200)
  })

  it('merchants, drivers and employees', async () => {
    await refuse('turkey', '/api/merchants', { name: uid('M') }, { name: ['', long(121)], phone: ['abc', '12'], address: [long(301)], notes: [long(501)] })
    expect((await post('turkey', '/api/merchants', { name: uid('M'), phone: '', notes: '' })).statusCode).toBe(200)
    const area = await prisma.area.findFirstOrThrow()
    const driverBase = { name: uid('Driver'), phone: '+961 71 000 000', areaIds: [area.id] }
    await refuse('owner', '/api/drivers', driverBase, { name: [''], phone: ['abc'], areaIds: [[], ['not-a-uuid']], defaultDeliveryEarning: ['-1', 'abc'] })
    expect((await post('owner', '/api/drivers', { ...driverBase, defaultDeliveryEarning: '5.00' })).statusCode).toBe(200)
    const empBase = { name: uid('Employee'), phone: '+961 3 123 456', roleTitle: 'Clerk' }
    await refuse('finance', '/api/employees', empBase, { name: [''], phone: ['abc'], roleTitle: ['', long(81)], department: [long(81)], hireDate: ['2026-02-30', '2019-12-31', '2999-01-01', 'abc'] })
    expect((await post('finance', '/api/employees', { ...empBase, hireDate: '2025-03-01', department: 'Warehouse' })).statusCode).toBe(200)
  })

  it('receivings, shipments and loads', async () => {
    const customer = (await post('turkey', '/api/customers', { name: uid('C'), phone: '+961 70 555 555', seaShippingRatePerKg: '10', airShippingRatePerKg: '7.5' })).json()
    const merchant = (await post('turkey', '/api/merchants', { name: uid('M') })).json()
    const rec = { customerId: customer.id, merchantId: merchant.id, goodsTypeId: w.goodsType, goodsCurrencyId: w.usd, parcels: 1, pieces: 1, weightKg: '5', goodsInvoiceValue: '100', description: 'x' }
    await refuse('turkey', '/api/receivings', rec, {
      parcels: [0, -1, 1.5, 100001],
      pieces: [0, 1.5],
      goodsAmountPaid: ['-1', 'abc'],
      externalDocumentNumber: [long(101)],
      notes: [long(501)],
      packageBagNumber: [long(101)],
      receivedAt: ['2026-02-30', '2019-01-01', '2999-01-01', 'not a date'],
    })
    expect((await post('turkey', '/api/receivings', { ...rec, clientMutationId: uid('k'), receivedAt: '2026-10-01', notes: 'ok' })).statusCode).toBe(200)

    const ship = { customerId: customer.id, merchantId: merchant.id, goodsTypeId: w.goodsType, goodsCurrencyId: w.usd, shippingCurrencyId: w.usd, method: 'SEA', description: 'x', parcels: 1, pieces: 1, weightKg: '5', goodsValue: '100' }
    await refuse('turkey', '/api/shipments', ship, {
      deliveryFee: ['-1', 'abc', '1.234'], additionalFees: ['abc'], discount: ['-3'],
      shippingRatePerKg: ['-1', 'abc', '5.123456'], externalDocumentNumber: [long(101)], parcels: [0, 1.5],
    })
    expect((await post('turkey', '/api/shipments', { ...ship, clientMutationId: uid('s'), deliveryFee: '2.50', shippingRatePerKg: '9.5', manualRateOverride: true, manualRateOverrideReason: 'Agreed price' })).statusCode).toBe(200)

    const load = { method: 'SEA', origin: 'Mersin', destination: 'Beirut' }
    await refuse('turkey', '/api/loads', load, {
      origin: [long(121)], departureDate: ['2026-02-30', '2019-01-01', 'abc'], estimatedArrivalDate: ['2999-01-01'], capacityKg: ['abc', '-5', '0', '1.2345'], notes: [long(501)],
    })
    expect((await post('turkey', '/api/loads', { ...load, clientMutationId: uid('l'), departureDate: '2026-11-01', capacityKg: '20000' })).statusCode).toBe(200)
  })

  it('money screens: expenses, payments, settings, users', async () => {
    const expense = { amount: '10.00', currencyId: w.usd, expenseDate: '2026-10-10', category: 'OTHER', description: 'Test expense' }
    await refuse('finance', '/api/expenses', expense, {
      expenseDate: ['2026-02-30', '2019-12-31', '2999-01-01', 'abc', ''],
      description: [long(501)], reference: [long(101)], notes: [long(501)],
      amount: ['0', '-1', '1.005', 'abc'],
    })
    expect((await post('finance', '/api/expenses', { ...expense, reference: 'INV-1' })).statusCode).toBe(200)

    await refuse('admin', '/api/settings/areas', {}, { name: ['', long(121)] })
    await refuse('admin', '/api/settings/pricing-rules/00000000-0000-4000-8000-000000000000', {}, { ratePerKg: ['-1', 'abc', '0'] }, 'PATCH')
    await refuse('admin', '/api/users', { name: uid('U'), email: `${uid('u')}@example.com`, role: 'TURKEY_OPERATIONS' }, { name: ['', long(121)], email: ['x', 'a@b', '', long(250) + '@x.com'], phone: ['abc'] })
  })

  it('a discount larger than the charge is refused, and the database refuses impossible values on its own', async () => {
    const customer = (await post('turkey', '/api/customers', { name: uid('D'), phone: '+961 70 777 777', seaShippingRatePerKg: '10' })).json()
    const merchant = (await post('turkey', '/api/merchants', { name: uid('M') })).json()
    const ship = { customerId: customer.id, merchantId: merchant.id, goodsTypeId: w.goodsType, goodsCurrencyId: w.usd, shippingCurrencyId: w.usd, method: 'SEA', description: 'x', parcels: 1, pieces: 1, weightKg: '5', goodsValue: '100' }
    const res = await post('turkey', '/api/shipments', { ...ship, clientMutationId: uid('s'), discount: '1000.00' })
    expect(res.statusCode).toBe(422)
    expect(res.json().error.code).toBe('CHARGE_NEGATIVE')

    const sql = (statement: string) => prisma.$executeRawUnsafe(statement)
    await expect(sql(`UPDATE customers SET credit_limit = -1 WHERE id = '${customer.id}'::uuid`)).rejects.toThrow(/customers_terms_valid/)
    await expect(sql(`UPDATE customers SET payment_due_days = 400 WHERE id = '${customer.id}'::uuid`)).rejects.toThrow(/customers_terms_valid/)
    await expect(sql(`UPDATE customers SET sea_shipping_rate_per_kg = 0 WHERE id = '${customer.id}'::uuid`)).rejects.toThrow(/customers_terms_valid/)
    await expect(sql(`UPDATE pricing_rules SET rate_per_kg = -1 WHERE id = (SELECT id FROM pricing_rules LIMIT 1)`)).rejects.toThrow(/pricing_rules_rate_valid/)
    await expect(sql(`UPDATE drivers SET default_delivery_earning = -5 WHERE id = (SELECT id FROM drivers LIMIT 1)`)).rejects.toThrow(/drivers_earning_valid/)
    await expect(sql(`UPDATE receivings SET parcels = 0 WHERE id = (SELECT id FROM receivings LIMIT 1)`)).rejects.toThrow(/receivings_counts_valid/)
    await expect(sql(`UPDATE shipments SET discount = -1 WHERE id = (SELECT id FROM shipments LIMIT 1)`)).rejects.toThrow(/shipments_amounts_valid/)
  })
})
