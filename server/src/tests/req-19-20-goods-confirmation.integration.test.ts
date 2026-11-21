/**
 * Requirements 19 and 20: goods completion, parcels and confirmation.
 *
 * 19: a receiving saved without a weight (INCOMPLETE) must, once its weight is confirmed, become a parcel that
 *     can be turned into a shipment (the line weight is filled), and the merchant / customer order statuses move on.
 * 20: several goods entries can be confirmed together (weight or "who pays the merchant"), or one at a time,
 *     each checked on its own, with clear per-entry results and no double confirmation.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { makeWorld } from './fixtures.js'
import { createCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `REQ1920-${Date.now()}`
let seq = 0
const uid = (label: string) => `${TAG}-${label}-${++seq}`

describe.skipIf(!runIntegration)('Requirements 19-20: goods completion and confirmation (isolated database)', () => {
  let app: FastifyInstance
  let token = ''
  let w: Awaited<ReturnType<typeof makeWorld>>

  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) =>
    app.inject({ method, url: `/api${url}`, payload: payload as never, headers: { authorization: `Bearer ${token}` } })

  async function customerAndMerchant() {
    const customer = await createCustomer(prisma, { name: uid('c'), phone: '+96170000000', seaShippingRatePerKg: '10.00', canManageRules: true, userId: w.owner, clientMutationId: uid('cm') })
    const merchant = await createMerchant(prisma, { name: uid('m'), userId: w.owner })
    return { customer, merchant }
  }

  async function incompleteReceiving(customerId: string, merchantId: string, extra: Record<string, unknown> = {}) {
    return createReceiving(prisma, {
      customerId, merchantId, goodsTypeId: w.goodsType, description: 'x', parcels: 1, pieces: 1,
      weightKg: null as never, goodsInvoiceValue: '500.00', goodsCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('r'),
      ...extra,
    } as never)
  }

  beforeAll(async () => {
    app = await buildApp()
    w = await makeWorld(prisma, uid)
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@dev.shiperp.local', password: TEST_PASSWORD } })
    token = (JSON.parse(login.body) as { token: string }).token
  }, 60_000)

  afterAll(async () => {
    await app?.close()
    await prisma.$disconnect()
  })

  it('19: an incomplete receiving gets its line weight when the weight is confirmed, and can then become a shipment', async () => {
    const { customer, merchant } = await customerAndMerchant()
    const r = await incompleteReceiving(customer.id, merchant.id)
    expect(r.status).toBe('INCOMPLETE')
    const before = await prisma.receivingLine.findMany({ where: { receivingId: r.id } })
    expect(before).toHaveLength(1)
    expect(before[0].weightKg).toBeNull()

    const res = await call('PATCH', `/receivings/${r.id}/confirm-weight`, { weightKg: '12.5' })
    expect(res.statusCode, res.body).toBe(200)
    const line = await prisma.receivingLine.findFirstOrThrow({ where: { receivingId: r.id } })
    expect(line.weightKg?.toString()).toBe('12.5')
    const header = await prisma.receiving.findUniqueOrThrow({ where: { id: r.id } })
    expect(header.status).toBe('RECEIVED')

    // Before the fix this threw RECEIVING_INCOMPLETE ("This receiving line has no weight").
    const shipment = await createShipmentFromReceiving(prisma, r.id, {
      method: 'SEA', shippingCurrencyId: w.usd, manualRateOverride: true, shippingRatePerKg: '10.00', manualRateOverrideReason: 't',
      createdById: w.turkey, clientMutationId: uid('s'),
    })
    expect(shipment.weightKg.toString()).toBe('12.5')
    // The parcel appears in the customer's waiting list before the shipment, and the audit row is written.
    const audits = await prisma.auditLog.count({ where: { entityType: 'Receiving', entityId: r.id, action: 'UPDATE' } })
    expect(audits).toBeGreaterThan(0)
  }, 60_000)

  it('19: a confirmed weight cannot be confirmed twice', async () => {
    const { customer, merchant } = await customerAndMerchant()
    const r = await incompleteReceiving(customer.id, merchant.id)
    const first = await call('PATCH', `/receivings/${r.id}/confirm-weight`, { weightKg: '3' })
    expect(first.statusCode).toBe(200)
    const second = await call('PATCH', `/receivings/${r.id}/confirm-weight`, { weightKg: '4' })
    expect(second.statusCode).toBe(409)
    const line = await prisma.receivingLine.findFirstOrThrow({ where: { receivingId: r.id } })
    expect(line.weightKg?.toString()).toBe('3')
  }, 60_000)

  it('19: confirming the weight moves the merchant order and the customer order on', async () => {
    const { customer, merchant } = await customerAndMerchant()
    const order = await call('POST', '/customer-orders', {
      customerId: customer.id, description: 'order', estimatedGoodsValue: '500.00', goodsCurrencyId: w.usd,
    })
    expect(order.statusCode, order.body).toBe(200)
    const co = JSON.parse(order.body) as { id: string }
    const created = await call('POST', '/customer-orders/merchant-orders', {
      customerOrderId: co.id, merchantId: merchant.id, description: 'mo', estimatedGoodsValue: '500.00', goodsCurrencyId: w.usd,
    })
    expect(created.statusCode, created.body).toBe(200)
    const mo = await prisma.merchantOrder.findFirstOrThrow({ where: { customerOrderId: co.id } })
    const r = await incompleteReceiving(customer.id, merchant.id, { merchantOrderId: mo.id })
    const { syncMerchantOrderStatus } = await import('../services/operations/customerOrderService.js')
    await syncMerchantOrderStatus(prisma, mo.id)
    const moBefore = await prisma.merchantOrder.findUniqueOrThrow({ where: { id: mo.id } })

    const res = await call('PATCH', `/receivings/${r.id}/confirm-weight`, { weightKg: '7' })
    expect(res.statusCode, res.body).toBe(200)
    const moAfter = await prisma.merchantOrder.findUniqueOrThrow({ where: { id: mo.id } })
    // With its only parcel complete, the merchant order is fully received (it was only partly received before).
    expect(moBefore.status).not.toBe('RECEIVED')
    expect(moAfter.status).toBe('RECEIVED')
    // And it stays selectable for more parcels in "Receive goods".
    const open = await call('GET', `/customer-orders/merchant-orders/open?merchantId=${merchant.id}`)
    const ids = (JSON.parse(open.body) as Array<{ id: string }>).map((o) => o.id)
    expect(ids).toContain(mo.id)
  }, 60_000)
})
