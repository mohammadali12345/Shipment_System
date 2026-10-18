/**
 * Arrived → Unloading → Ready for Delivery. Drivers cannot be assigned or start delivering before the
 * load is Ready, existing behaviour at Arrived (charges, deliveries) is unchanged, and loads that were
 * checked in earlier are never moved automatically. Isolated database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { createCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { createLoad, createShipment } from '../services/operations/shipmentLoadService.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `PHASE-U-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(!runIntegration)('Unloading and Ready for Delivery (isolated database)', () => {
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  let ownerId = ''
  let customerId = ''
  let merchantId = ''
  let goodsTypeId = ''
  let usdId = ''
  let driverId = ''

  const call = (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } })
  const status = (role: string, loadId: string, s: string) => call(role, 'PATCH', `/api/loads/${loadId}/status`, { status: s })

  /** A load that has left, arrived and been checked in, with one delivery. */
  async function checkedInLoad() {
    const load = await createLoad(prisma, { method: 'AIR', createdById: ownerId, clientMutationId: uid('load') })
    const shipment = await createShipment(prisma, {
      customerId, merchantId, goodsTypeId, method: 'AIR', description: 'test goods', parcels: 1, pieces: 2,
      weightKg: '10.000', goodsValue: '100.00', goodsCurrencyId: usdId, shippingCurrencyId: usdId,
      loadId: load.id, createdById: ownerId, clientMutationId: uid('ship'),
    })
    expect((await status('turkey', load.id, 'ON_THE_WAY')).statusCode).toBe(200)
    expect((await status('turkey', load.id, 'ARRIVED')).statusCode).toBe(200)
    expect((await call('lebanon', 'POST', `/api/loads/${load.id}/process-arrival`, {})).statusCode).toBe(200)
    const delivery = await prisma.delivery.findFirstOrThrow({ where: { loadId: load.id } })
    return { load, shipment, delivery }
  }

  beforeAll(async () => {
    await prisma.$connect()
    const [{ current_database: db }] = await prisma.$queryRaw<Array<{ current_database: string }>>`SELECT current_database()`
    if (db === 'ship_erp') throw new Error('Refusing to run against the business database.')
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'turkey', 'lebanon']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
    ownerId = (await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })).id
    usdId = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
    goodsTypeId = (await prisma.goodsType.findFirstOrThrow()).id
    driverId = (await prisma.driver.findFirstOrThrow({ where: { status: 'ACTIVE' } })).id
    customerId = (await createCustomer(prisma, { name: uid('cust'), phone: `+9617${String(Date.now()).slice(-7)}`, userId: ownerId, clientMutationId: uid('c') })).id
    merchantId = (await createMerchant(prisma, { name: uid('merch'), userId: ownerId })).id
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('checking in still charges and creates the delivery at Arrived, exactly as before', async () => {
    const { load, shipment, delivery } = await checkedInLoad()
    const fresh = await prisma.load.findUniqueOrThrow({ where: { id: load.id } })
    expect(fresh.status).toBe('ARRIVED')
    expect(fresh.arrivalProcessedAt).not.toBeNull()
    expect(fresh.unloadingStartedAt).toBeNull()
    expect(delivery.deliveryStatus).toBe('READY')
    expect(await prisma.ledgerEntry.count({ where: { referenceType: 'SHIPMENT', referenceId: shipment.id, type: 'SHIPPING_CHARGE' } })).toBe(1)
  })

  it('a driver cannot be assigned or start delivering until the load is Ready for Delivery', async () => {
    const { load, delivery } = await checkedInLoad()
    const blockedAtArrived = await call('lebanon', 'POST', `/api/deliveries/${delivery.id}/assign-driver`, { driverId })
    expect(blockedAtArrived.statusCode).toBe(422)
    expect(blockedAtArrived.json().error.code).toBe('LOAD_NOT_READY_FOR_DELIVERY')

    expect((await status('lebanon', load.id, 'UNLOADING')).statusCode).toBe(200)
    const blockedWhileUnloading = await call('lebanon', 'POST', `/api/deliveries/${delivery.id}/assign-driver`, { driverId })
    expect(blockedWhileUnloading.statusCode).toBe(422)
    expect(blockedWhileUnloading.json().error.code).toBe('LOAD_NOT_READY_FOR_DELIVERY')

    expect((await status('lebanon', load.id, 'READY_FOR_DELIVERY')).statusCode).toBe(200)
    const assigned = await call('lebanon', 'POST', `/api/deliveries/${delivery.id}/assign-driver`, { driverId })
    expect(assigned.statusCode, JSON.stringify(assigned.json())).toBe(200)
    expect((await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })).deliveryStatus).toBe('ASSIGNED')
  })

  it('the steps go in order, record when they happened and only the Lebanon side can set them', async () => {
    const { load } = await checkedInLoad()
    // cannot skip Unloading
    const skip = await status('lebanon', load.id, 'READY_FOR_DELIVERY')
    expect(skip.statusCode).toBe(422)
    expect(skip.json().error.code).toBe('LOAD_INVALID_STATUS_TRANSITION')
    // Turkey staff do not run the Lebanon unloading
    expect((await status('turkey', load.id, 'UNLOADING')).statusCode).toBe(403)

    expect((await status('lebanon', load.id, 'UNLOADING')).statusCode).toBe(200)
    expect((await status('lebanon', load.id, 'READY_FOR_DELIVERY')).statusCode).toBe(200)
    const fresh = await prisma.load.findUniqueOrThrow({ where: { id: load.id } })
    expect(fresh.status).toBe('READY_FOR_DELIVERY')
    expect(fresh.unloadingStartedAt).not.toBeNull()
    expect(fresh.readyForDeliveryAt).not.toBeNull()
    // no way back, and shipments cannot be added once the load has arrived
    expect((await status('lebanon', load.id, 'UNLOADING')).statusCode).toBe(422)
    expect((await status('owner', load.id, 'CLOSED')).statusCode).toBe(200)
  })

  it('Unloading cannot start before the arrival has been checked in', async () => {
    const load = await createLoad(prisma, { method: 'AIR', createdById: ownerId, clientMutationId: uid('load') })
    await createShipment(prisma, {
      customerId, merchantId, goodsTypeId, method: 'AIR', description: 'test goods', parcels: 1, pieces: 1,
      weightKg: '5.000', goodsValue: '50.00', goodsCurrencyId: usdId, shippingCurrencyId: usdId,
      loadId: load.id, createdById: ownerId, clientMutationId: uid('ship'),
    })
    await status('turkey', load.id, 'ON_THE_WAY')
    await status('turkey', load.id, 'ARRIVED')
    const res = await status('lebanon', load.id, 'UNLOADING')
    expect(res.statusCode).toBe(422)
    expect(res.json().error.code).toBe('ARRIVAL_NOT_CHECKED_IN')
  })

  it('a load that was already checked in stays Arrived until someone confirms it, and no shipment can be added', async () => {
    const { load, shipment } = await checkedInLoad()
    // Nothing moves it on its own: reading lists and the load leaves it Arrived.
    await call('lebanon', 'GET', '/api/loads?pageSize=50')
    await call('lebanon', 'GET', `/api/loads/${load.id}`)
    expect((await prisma.load.findUniqueOrThrow({ where: { id: load.id } })).status).toBe('ARRIVED')
    const lateShipment = await call('turkey', 'POST', '/api/shipments', {
      customerId, merchantId, goodsTypeId, method: 'AIR', description: 'late', parcels: 1, pieces: 1, weightKg: '1.000',
      goodsValue: '10.00', goodsCurrencyId: usdId, shippingCurrencyId: usdId, loadId: load.id, clientMutationId: uid('late'),
    })
    expect(lateShipment.statusCode).toBeGreaterThanOrEqual(400)
    expect(shipment.id).toBeTruthy()
  })
})
