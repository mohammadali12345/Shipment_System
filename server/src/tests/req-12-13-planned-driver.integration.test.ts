/**
 * Requirements 12 and 13: a driver can be planned before the load arrives without activating anything, the plan is
 * kept on the delivery created at arrival, and the delivery can be given to a driver only once the load is
 * Ready for Delivery.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { makeWorld } from './fixtures.js'
import { assignDriver, bulkPlanShipmentDriver } from '../services/operations/deliveryService.js'
import { processLoadArrival, updateLoadStatus } from '../services/operations/loadService.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `REQ1213-${Date.now()}`
let seq = 0
const uid = (label: string) => `${TAG}-${label}-${++seq}`
const code = async (p: Promise<unknown>) => {
  try { await p; return 'OK' } catch (e) { return (e as { code?: string }).code ?? String(e) }
}

describe.skipIf(!runIntegration)('Requirements 12-13: planned driver before arrival (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let driverId = ''

  beforeAll(async () => {
    w = await makeWorld(prisma, uid)
    driverId = (await prisma.driver.findFirstOrThrow({ where: { status: 'ACTIVE' } })).id
  }, 60_000)
  afterAll(async () => { await prisma.$disconnect() })

  it('12 + 13: plan before arrival → kept as a plan at arrival → driver given only when Ready for Delivery', async () => {
    const s = await w.newShipment() // on a load that is ARRIVED but not processed: no delivery yet
    expect(await prisma.delivery.count({ where: { shipmentId: s.shipment.id } })).toBe(0)
    const statusBefore = (await prisma.shipment.findUniqueOrThrow({ where: { id: s.shipment.id } })).status

    await bulkPlanShipmentDriver(prisma, { shipmentIds: [s.shipment.id], driverId, userId: w.lebanon })
    const planned = await prisma.shipment.findUniqueOrThrow({ where: { id: s.shipment.id } })
    expect(planned.plannedDriverId).toBe(driverId)
    expect(planned.status).toBe(statusBefore) // nothing activated
    expect(await prisma.auditLog.count({ where: { entityType: 'Shipment', entityId: s.shipment.id, action: 'ASSIGNMENT' } })).toBe(1)

    await processLoadArrival(prisma, s.load.id, w.lebanon, uid('arr'))
    const delivery = await prisma.delivery.findFirstOrThrow({ where: { shipmentId: s.shipment.id } })
    expect(delivery.plannedDriverId).toBe(driverId)
    expect(delivery.driverId).toBeNull()
    expect(delivery.deliveryStatus).toBe('READY')

    // Once a delivery exists, planning goes through the delivery.
    expect(await code(bulkPlanShipmentDriver(prisma, { shipmentIds: [s.shipment.id], driverId, userId: w.lebanon }))).toBe('SHIPMENT_ALREADY_ARRIVED')

    // 13: the real assignment is refused until the load is Ready for Delivery.
    expect(await code(assignDriver(prisma, delivery.id, { driverId, userId: w.lebanon }))).toBe('LOAD_NOT_READY_FOR_DELIVERY')
    await updateLoadStatus(prisma, s.load.id, 'UNLOADING', w.lebanon)
    expect(await code(assignDriver(prisma, delivery.id, { driverId, userId: w.lebanon }))).toBe('LOAD_NOT_READY_FOR_DELIVERY')
    await updateLoadStatus(prisma, s.load.id, 'READY_FOR_DELIVERY', w.lebanon)
    expect(await code(assignDriver(prisma, delivery.id, { driverId, userId: w.lebanon }))).toBe('OK')
    expect((await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })).driverId).toBe(driverId)
  }, 120_000)

  it('12: a plan can be cleared and an inactive driver cannot be planned', async () => {
    const s = await w.newShipment()
    await bulkPlanShipmentDriver(prisma, { shipmentIds: [s.shipment.id], driverId, userId: w.lebanon })
    await bulkPlanShipmentDriver(prisma, { shipmentIds: [s.shipment.id], driverId: null, userId: w.lebanon })
    expect((await prisma.shipment.findUniqueOrThrow({ where: { id: s.shipment.id } })).plannedDriverId).toBeNull()
    const inactive = await prisma.driver.findFirst({ where: { status: { not: 'ACTIVE' } } })
    if (inactive) {
      expect(await code(bulkPlanShipmentDriver(prisma, { shipmentIds: [s.shipment.id], driverId: inactive.id, userId: w.lebanon }))).not.toBe('OK')
    }
  }, 120_000)
})
