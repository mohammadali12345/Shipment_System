/**
 * Phase 4 (D-7, D-9): weights accept 0.01, keep 3 decimals exactly and are never rounded or summed with floats;
 * the goods value is above zero unless "No goods value" is chosen on purpose, in the same way on the screen, the
 * API and the database; the invoice shows the weight that was billed. Isolated database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { parseWeightInput, resolveGoodsValue } from '../utils/validation.js'
import { createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { createShipment, getLoadDetail, createLoad, assignShipmentsToLoad } from '../services/operations/shipmentLoadService.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
import { buildInvoiceDraft } from '../services/documents/invoiceService.js'
import { createCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { TEST_PASSWORD } from './testPassword.js'
import { makeWorld } from './fixtures.js'

const prisma = new PrismaClient()
const TAG = `PHASE-Z1-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe('weight and goods value rules (no database)', () => {
  it('weights: 0.01 and three decimals are kept exactly; anything that does not fit is refused, never rounded', () => {
    expect(parseWeightInput('8')).toBe('8.000')
    expect(parseWeightInput('0.01')).toBe('0.010')
    expect(parseWeightInput('0.001')).toBe('0.001')
    expect(parseWeightInput('12.345')).toBe('12.345')
    expect(parseWeightInput('1,250.5')).toBe('1250.500')
    for (const bad of ['', ' ', '0', '0.000', '-1', '+1', '8.0005', '0.0004', 'abc', '1,5', '1e3', '12 000', '1000000.001', '5.']) {
      expect(() => parseWeightInput(bad), `"${bad}" must be refused`).toThrow()
    }
  })

  it('goods value: above zero, or exactly zero only with "No goods value"; negatives always refused', () => {
    expect(resolveGoodsValue({ value: '120', noGoodsValue: false })).toBe('120.00')
    expect(resolveGoodsValue({ value: '', noGoodsValue: true })).toBe('0.00')
    expect(resolveGoodsValue({ value: '0', noGoodsValue: true })).toBe('0.00')
    expect(resolveGoodsValue({ value: undefined, noGoodsValue: true })).toBe('0.00')
    const refused: Array<[string | undefined, boolean, string]> = [
      ['', false, 'GOODS_VALUE_REQUIRED'],
      [undefined, false, 'GOODS_VALUE_REQUIRED'],
      ['0', false, 'GOODS_VALUE_REQUIRED'],
      ['0.00', false, 'GOODS_VALUE_REQUIRED'],
      ['-5', false, 'NEGATIVE_GOODS_VALUE'],
      ['100', true, 'NO_GOODS_VALUE_CONFLICT'],
    ]
    for (const [value, flag, code] of refused) {
      expect(() => resolveGoodsValue({ value, noGoodsValue: flag }), `${value}/${flag}`).toThrow(expect.objectContaining({ code }))
    }
    expect(() => resolveGoodsValue({ value: '-5', noGoodsValue: true })).toThrow()
    expect(() => resolveGoodsValue({ value: '1.234', noGoodsValue: false })).toThrow()
  })
})

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Weights and goods value (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  let turkeyToken = ''
  let customerId = ''
  let merchantId = ''

  const post = (url: string, payload: unknown) => app.inject({ method: 'POST', url, payload: payload as never, headers: { authorization: `Bearer ${turkeyToken}` } })
  const base = () => ({ customerId, merchantId, goodsTypeId: w.goodsType, goodsCurrencyId: w.usd, parcels: 1, pieces: 1, description: 'x' })
  const receive = (extra: Record<string, unknown>) => createReceiving(prisma, { ...base(), createdById: w.turkey, clientMutationId: uid('r'), weightKg: '5', goodsInvoiceValue: '100', ...extra } as never)

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    app = await buildApp()
    await app.ready()
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'turkey@dev.shiperp.local', password: TEST_PASSWORD } })
    turkeyToken = (res.json() as { token: string }).token
    customerId = (await createCustomer(prisma, { name: uid('c'), phone: '+96170000000', seaShippingRatePerKg: '10.00', airShippingRatePerKg: '7.50', canManageRules: true, userId: w.owner, clientMutationId: uid('cm') })).id
    merchantId = (await createMerchant(prisma, { name: uid('m'), userId: w.owner })).id
  })
  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('a receiving needs a value or the explicit "No goods value"; the flag and the value agree', async () => {
    await expect(receive({ goodsInvoiceValue: undefined })).rejects.toMatchObject({ code: 'GOODS_VALUE_REQUIRED' })
    await expect(receive({ goodsInvoiceValue: '0' })).rejects.toMatchObject({ code: 'GOODS_VALUE_REQUIRED' })
    await expect(receive({ goodsInvoiceValue: '-3' })).rejects.toMatchObject({ code: 'NEGATIVE_GOODS_VALUE' })
    await expect(receive({ noGoodsValue: true, goodsInvoiceValue: '50' })).rejects.toMatchObject({ code: 'NO_GOODS_VALUE_CONFLICT' })
    const plain = await receive({ goodsInvoiceValue: '1,250.50' })
    expect(plain.goodsInvoiceValue.toFixed(2)).toBe('1250.50')
    expect(plain.noGoodsValue).toBe(false)
    const none = await receive({ noGoodsValue: true, goodsInvoiceValue: undefined })
    expect(none.goodsInvoiceValue.toFixed(2)).toBe('0.00')
    expect(none.noGoodsValue).toBe(true)
  })

  it('through the API: clean messages, never a server error', async () => {
    const body = (extra: Record<string, unknown>) => ({ ...base(), weightKg: '5', goodsInvoiceValue: '100', ...extra })
    const cases: Array<[string, Record<string, unknown>, number, string?]> = [
      ['no value, no flag', { goodsInvoiceValue: undefined }, 422, 'GOODS_VALUE_REQUIRED'],
      ['zero without the flag', { goodsInvoiceValue: '0' }, 422, 'GOODS_VALUE_REQUIRED'],
      ['negative value', { goodsInvoiceValue: '-1' }, 422, 'NEGATIVE_GOODS_VALUE'],
      ['text value', { goodsInvoiceValue: 'abc' }, 422],
      ['flag and a value', { noGoodsValue: true, goodsInvoiceValue: '9' }, 422, 'NO_GOODS_VALUE_CONFLICT'],
      ['zero weight', { weightKg: '0' }, 422, 'INVALID_WEIGHT'],
      ['negative weight', { weightKg: '-2' }, 422, 'INVALID_WEIGHT'],
      ['text weight', { weightKg: 'abc' }, 422, 'INVALID_WEIGHT'],
      ['four decimals', { weightKg: '1.2345' }, 422, 'INVALID_WEIGHT'],
    ]
    for (const [name, extra, status, code] of cases) {
      const res = await post('/api/receivings', body({ ...extra, clientMutationId: uid('k') }))
      expect(res.statusCode, name).toBe(status)
      if (code) expect(res.json().error.code, name).toBe(code)
    }
    const ok = await post('/api/receivings', body({ weightKg: '0.01', noGoodsValue: true, goodsInvoiceValue: undefined, clientMutationId: uid('k') }))
    expect(ok.statusCode).toBe(200)
    expect(ok.json().weightKg).toBe('0.01')
    expect(ok.json().noGoodsValue).toBe(true)
  })

  it('the flag travels to the shipment, and direct shipments follow the same rules', async () => {
    const r = await receive({ noGoodsValue: true, goodsInvoiceValue: undefined, weightKg: '2.5' })
    const s = await createShipmentFromReceiving(prisma, r.id, { method: 'SEA', shippingCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('s') })
    expect(s.noGoodsValue).toBe(true)
    expect(s.goodsValue.toFixed(2)).toBe('0.00')
    const direct = (extra: object) => createShipment(prisma, { ...base(), method: 'SEA', weightKg: '3', shippingCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('d'), ...extra } as never)
    await expect(direct({ goodsValue: '' })).rejects.toMatchObject({ code: 'GOODS_VALUE_REQUIRED' })
    await expect(direct({ goodsValue: '0' })).rejects.toMatchObject({ code: 'GOODS_VALUE_REQUIRED' })
    await expect(direct({ goodsValue: '10', weightKg: '2.0001' })).rejects.toMatchObject({ code: 'INVALID_WEIGHT' })
    const ok = await direct({ noGoodsValue: true })
    expect(ok.noGoodsValue).toBe(true)
  })

  it('a receiving with no goods value has no goods money to confirm', async () => {
    const r = await receive({ noGoodsValue: true, goodsInvoiceValue: undefined })
    await expect(confirmGoodsPayment(prisma, r.id, { responsibility: 'COMPANY_ADVANCES', createdById: w.finance })).rejects.toMatchObject({ code: 'NO_GOODS_VALUE' })
    await expect(confirmGoodsPayment(prisma, r.id, { responsibility: 'CUSTOMER_DIRECT', createdById: w.finance })).rejects.toMatchObject({ code: 'NO_GOODS_VALUE' })
  })

  it('the database repeats the rules, so no other path can store a bad value or weight', async () => {
    let pSeq = 0
    const insert = (over: Record<string, string | number | boolean>) =>
      prisma.receiving.create({
        data: {
          receivingNumber: uid('RCV'), customerId, merchantId, goodsTypeId: w.goodsType, description: 'x', parcels: 1, pieces: 1,
          weightKg: '1', goodsInvoiceValue: '10', goodsCurrencyId: w.usd, receivedAt: new Date(), createdById: w.turkey,
          customerParcelSeq: ++pSeq,
          ...over,
        } as never,
      })
    await expect(insert({ goodsInvoiceValue: '0' })).rejects.toThrow(/receivings_goods_value_rule/)
    await expect(insert({ goodsInvoiceValue: '10', noGoodsValue: true })).rejects.toThrow(/receivings_goods_value_rule/)
    await expect(insert({ goodsInvoiceValue: '-1' })).rejects.toThrow()
    await expect(insert({ weightKg: '0' })).rejects.toThrow(/receivings_weight_positive/)
    await expect(insert({ weightKg: '-1' })).rejects.toThrow()
    const okNoValue = await insert({ goodsInvoiceValue: '0', noGoodsValue: true })
    const okTiny = await insert({ weightKg: '0.001' })
    expect(okNoValue).toBeTruthy()
    expect(okTiny).toBeTruthy()
    // These two rows were written straight to the table (no receiving lines), only to prove the database rules.
    // Remove them so the global "every receiving has a line" invariant (phase-item7) stays true whatever the test order.
    await prisma.receiving.deleteMany({ where: { id: { in: [okNoValue.id, okTiny.id] } } })
  })

  it('weights are added exactly, never with floating point and never cut to 2 decimals', async () => {
    const load = await createLoad(prisma, { method: 'SEA', origin: 'a', destination: 'b', createdById: w.turkey, clientMutationId: uid('l') })
    const ids: string[] = []
    for (const kg of ['0.001', '0.002', '0.1', '0.2']) {
      const r = await receive({ weightKg: kg })
      const s = await createShipmentFromReceiving(prisma, r.id, { method: 'SEA', shippingCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('s') })
      ids.push(s.id)
    }
    await assignShipmentsToLoad(prisma, { shipmentIds: ids, loadId: load.id, userId: w.turkey })
    const detail = await getLoadDetail(prisma, load.id)
    expect(detail.derived.totalWeightKg).toBe('0.303')
  })

  it('billing: weight × rate rounded once to 2 decimals (half up) plus fees minus discount; 0.01 kg is billed', async () => {
    const r = await receive({ weightKg: '8.46' })
    const s = await createShipmentFromReceiving(prisma, r.id, { method: 'AIR', shippingCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('s'), deliveryFee: '1.00', discount: '0.50' })
    expect(s.baseShippingCharge.toFixed(2)).toBe('63.45') // 8.46 × 7.50
    expect(s.finalShippingCharge.toFixed(2)).toBe('63.95')
    const tiny = await receive({ weightKg: '0.01' })
    const t = await createShipmentFromReceiving(prisma, tiny.id, { method: 'AIR', shippingCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('s') })
    expect(t.baseShippingCharge.toFixed(2)).toBe('0.08') // 0.01 × 7.50 = 0.075 → 0.08
  })

  it('the invoice shows the weight that was billed, not a rounded one', async () => {
    const r = await receive({ weightKg: '8.46' })
    const s = await createShipmentFromReceiving(prisma, r.id, { method: 'AIR', shippingCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('s') })
    const draft = await buildInvoiceDraft(prisma, { customerId, shipmentIds: [s.id] })
    expect(draft.shipments[0].weightKg).toBe('8.46')
    expect(draft.shipments[0].shippingCharge).toBe('63.45')
  })

  it('CURRENT BEHAVIOUR awaiting your decision: a customer rate with more than 2 decimals is rounded to 2 decimals when billing', async () => {
    const c = await createCustomer(prisma, { name: uid('rate'), phone: '+96170000001', seaShippingRatePerKg: '6.125', canManageRules: true, userId: w.owner, clientMutationId: uid('cm') })
    const r = await createReceiving(prisma, { ...base(), customerId: c.id, createdById: w.turkey, clientMutationId: uid('r'), weightKg: '10', goodsInvoiceValue: '100' } as never)
    const s = await createShipmentFromReceiving(prisma, r.id, { method: 'SEA', shippingCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('s') })
    // See docs/BILLING_FORMULA.md. This pins today's behaviour; it is NOT changed without your approval.
    expect(s.shippingRatePerKg.toFixed(4)).toBe('6.1300')
    expect(s.baseShippingCharge.toFixed(2)).toBe('61.30')
  })
})
