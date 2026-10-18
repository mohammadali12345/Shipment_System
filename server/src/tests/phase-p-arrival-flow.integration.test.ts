/**
 * Receive → Shipment → Load → Arrived: the load always shows up in the right place,
 * and an empty or already-arrived load cannot trap shipments. Isolated database only.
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
const TAG = `PHASE-P-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(!runIntegration)('Arrival flow (isolated database)', () => {
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  let ownerId: string
  let customerId: string
  let merchantId: string
  let goodsTypeId: string
  let usdId: string

  const call = (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } })

  const newLoad = (method: 'AIR' | 'SEA' = 'AIR') => createLoad(prisma, { method, createdById: ownerId, clientMutationId: uid('load') })
  const newShipment = (loadId?: string) =>
    createShipment(prisma, {
      customerId, merchantId, goodsTypeId, method: 'AIR', description: 'test goods', parcels: 1, pieces: 2,
      weightKg: '10.000', goodsValue: '100.00', goodsCurrencyId: usdId, shippingCurrencyId: usdId,
      loadId, createdById: ownerId, clientMutationId: uid('ship'),
    })
  const ids = async (query: string) => ((await call('lebanon', 'GET', `/api/loads?${query}&pageSize=200`)).json() as { data: Array<{ id: string }> }).data.map((l) => l.id)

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
    customerId = (await createCustomer(prisma, { name: uid('cust'), phone: `+9617${String(Date.now()).slice(-7)}`, userId: ownerId, clientMutationId: uid('c') })).id
    merchantId = (await createMerchant(prisma, { name: uid('merch'), userId: ownerId })).id
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('Turkey and Lebanon staff can read the currency list, so receiving, shipment and expense forms work for them', async () => {
    for (const role of ['turkey', 'lebanon']) {
      const res = await call(role, 'GET', '/api/currencies')
      expect(res.statusCode).toBe(200)
      expect((res.json() as Array<{ code: string }>).some((c) => c.code === 'USD')).toBe(true)
    }
  })

  it('an empty load cannot leave, arrive or be checked in', async () => {
    const load = await newLoad()
    for (const status of ['ON_THE_WAY']) {
      const res = await call('turkey', 'PATCH', `/api/loads/${load.id}/status`, { status })
      expect(res.statusCode).toBe(422)
      const body = res.json() as { error: { code: string; message: string } }
      expect(body.error.code).toBe('LOAD_EMPTY')
      expect(body.error.message).toMatch(/no shipments/i)
    }
    // force it to look arrived the way the old screen could, then try to check it in
    await prisma.load.update({ where: { id: load.id }, data: { status: 'ARRIVED' } })
    const res = await call('lebanon', 'POST', `/api/loads/${load.id}/process-arrival`, {})
    expect(res.statusCode).toBe(422)
    expect((res.json() as { error: { code: string } }).error.code).toBe('LOAD_EMPTY')
    expect((await prisma.load.findUniqueOrThrow({ where: { id: load.id } })).arrivalProcessedAt).toBeNull()
  })

  it('a load with a shipment moves through On the Way, Waiting and Checked in, and shows in the right list each time', async () => {
    const load = await newLoad()
    await newShipment(load.id)
    expect((await call('turkey', 'PATCH', `/api/loads/${load.id}/status`, { status: 'ON_THE_WAY' })).statusCode).toBe(200)

    expect(await ids('status=ON_THE_WAY')).toContain(load.id)
    expect(await ids('needsProcessing=true')).toContain(load.id)
    expect(await ids('arrivalProcessed=true')).not.toContain(load.id)

    // Marked arrived but not checked in yet: it waits.
    expect((await call('turkey', 'PATCH', `/api/loads/${load.id}/status`, { status: 'ARRIVED' })).statusCode).toBe(200)
    expect(await ids('status=ARRIVED&arrivalProcessed=false')).toContain(load.id)
    expect(await ids('status=ON_THE_WAY')).not.toContain(load.id)

    const processed = await call('lebanon', 'POST', `/api/loads/${load.id}/process-arrival`, {})
    expect(processed.statusCode).toBe(200)
    expect(await ids('arrivalProcessed=true')).toContain(load.id)
    expect(await ids('status=ARRIVED&arrivalProcessed=false')).not.toContain(load.id)
    expect(await ids('needsProcessing=true')).not.toContain(load.id)
    expect(await prisma.delivery.count({ where: { loadId: load.id } })).toBe(1)

    // And again: nothing is charged twice.
    const again = await call('lebanon', 'POST', `/api/loads/${load.id}/process-arrival`, {})
    expect(again.statusCode).toBe(200)
    expect(await prisma.delivery.count({ where: { loadId: load.id } })).toBe(1)
  })

  it('a checked-in load cannot take more shipments', async () => {
    const load = await newLoad()
    await newShipment(load.id)
    await call('turkey', 'PATCH', `/api/loads/${load.id}/status`, { status: 'ON_THE_WAY' })
    await call('lebanon', 'POST', `/api/loads/${load.id}/process-arrival`, {})

    const late = await newShipment()
    const res = await call('turkey', 'POST', '/api/shipments/assign-load', { shipmentIds: [late.id], loadId: load.id })
    expect(res.statusCode).toBe(409)
    expect((res.json() as { error: { code: string } }).error.code).toBe('LOAD_ARRIVED')
    expect((await prisma.shipment.findUniqueOrThrow({ where: { id: late.id } })).loadId).toBeNull()

    await expect(newShipment(load.id)).rejects.toThrow(/already arrived/i)
  })
})
