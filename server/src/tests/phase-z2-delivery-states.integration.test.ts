/**
 * Phase 4 (D-5): delivery states Delayed, Rescheduled, Cancelled and Returned. Each needs a reason, Rescheduled needs a
 * new day, only valid moves are allowed, dispatch decisions are restricted to the office, a driver may only mark their
 * own delivery Delayed, nothing is assigned without a driver, and no state change ever moves money. Isolated DB only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { assignDriver } from '../services/operations/deliveryService.js'
import { createDriver } from '../services/master/driverService.js'
import { recordCollection } from '../services/finance/ledger.js'
import { assertDeliveryTransition } from '../services/workflow/statusTransitions.js'
import { startOfBusinessDayIso } from '../utils/businessDate.js'
import { TEST_PASSWORD } from './testPassword.js'
import { makeWorld } from './fixtures.js'
import { fundAllCashboxes } from './testFunding.js'

const prisma = new PrismaClient()
const TAG = `PHASE-Z2-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T12:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

describe('delivery transitions (no database)', () => {
  it('only the listed moves are valid; reasons are required where they must be', () => {
    const ok: Array<[Parameters<typeof assertDeliveryTransition>[0], Parameters<typeof assertDeliveryTransition>[1], string?]> = [
      ['ASSIGNED', 'DELAYED', 'road closed'], ['OUT_FOR_DELIVERY', 'DELAYED', 'customer away'], ['DELAYED', 'RESCHEDULED', 'tomorrow'],
      ['RESCHEDULED', 'OUT_FOR_DELIVERY'], ['OUT_FOR_DELIVERY', 'RETURNED', 'refused'], ['READY', 'CANCELLED', 'customer cancelled'],
      ['CANCELLED', 'READY'], ['RETURNED', 'READY'], ['FAILED', 'RESCHEDULED', 'try again'],
    ]
    for (const [from, to, reason] of ok) expect(() => assertDeliveryTransition(from, to, reason), `${from} → ${to}`).not.toThrow()
    const bad: Array<[Parameters<typeof assertDeliveryTransition>[0], Parameters<typeof assertDeliveryTransition>[1]]> = [
      ['READY', 'DELAYED'], ['READY', 'RETURNED'], ['READY', 'RESCHEDULED'], ['DELIVERED', 'READY'], ['DELIVERED', 'CANCELLED'],
      ['CANCELLED', 'OUT_FOR_DELIVERY'], ['CANCELLED', 'DELAYED'], ['RETURNED', 'OUT_FOR_DELIVERY'], ['ASSIGNED', 'RETURNED'], ['ASSIGNED', 'DELIVERED'],
    ]
    for (const [from, to] of bad) expect(() => assertDeliveryTransition(from, to, 'a reason'), `${from} → ${to}`).toThrow(expect.objectContaining({ code: 'DELIVERY_INVALID_STATUS_TRANSITION' }))
    const validFrom = { DELAYED: 'ASSIGNED', RESCHEDULED: 'ASSIGNED', CANCELLED: 'READY', RETURNED: 'OUT_FOR_DELIVERY' } as const
    for (const to of ['DELAYED', 'RESCHEDULED', 'CANCELLED', 'RETURNED'] as const) {
      expect(() => assertDeliveryTransition(validFrom[to], to, ' '), `${to} without a reason`).toThrow(expect.objectContaining({ code: 'DELIVERY_REASON_REQUIRED' }))
    }
    expect(() => assertDeliveryTransition('OUT_FOR_DELIVERY', 'FAILED', '')).toThrow(expect.objectContaining({ code: 'DELIVERY_FAILURE_REASON_REQUIRED' }))
  })
})

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Delivery states (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  let seededDriverId = ''
  let otherDriverId = ''

  const patch = (role: string, id: string, payload: unknown) =>
    app.inject({ method: 'PATCH', url: `/api/deliveries/${id}/status`, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } })
  const state = async (id: string) => prisma.delivery.findUniqueOrThrow({ where: { id }, include: { shipment: true } })
  const today = startOfBusinessDayIso()

  /** A delivery assigned to the signed-in test driver and, optionally, already out. */
  async function assigned(out = false) {
    const d = await w.readyDelivery()
    await assignDriver(prisma, d.delivery.id, { driverId: seededDriverId, userId: w.lebanon })
    if (out) expect((await patch('lebanon', d.delivery.id, { status: 'OUT_FOR_DELIVERY' })).statusCode).toBe(200)
    return d
  }

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    await fundAllCashboxes(prisma)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin', 'finance', 'turkey', 'lebanon', 'driver']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
    seededDriverId = (await prisma.user.findUniqueOrThrow({ where: { email: 'driver@dev.shiperp.local' } })).driverId!
    otherDriverId = (await createDriver(prisma, { name: uid('drv'), phone: '+96173000002', areaIds: [(await prisma.area.findFirstOrThrow()).id], userId: w.owner })).id
  })
  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('Delayed: the driver can mark their own delivery, a reason is required, the driver and the money stay as they are', async () => {
    const d = await assigned(true)
    const before = await w.bal(d.account.id)
    expect((await patch('driver', d.delivery.id, { status: 'DELAYED' })).statusCode).toBe(422)
    expect((await patch('driver', d.delivery.id, { status: 'DELAYED', reason: 'ab' })).statusCode).toBe(422)
    const res = await patch('driver', d.delivery.id, { status: 'DELAYED', reason: 'Road closed after the storm' })
    expect(res.statusCode).toBe(200)
    const row = await state(d.delivery.id)
    expect(row.deliveryStatus).toBe('DELAYED')
    expect(row.exceptionReason).toBe('Road closed after the storm')
    expect(row.driverId).toBe(seededDriverId)
    expect(row.shipment.status).toBe('ASSIGNED')
    expect(await w.bal(d.account.id)).toBe(before)
    // resumes: Out for Delivery again
    expect((await patch('driver', d.delivery.id, { status: 'OUT_FOR_DELIVERY' })).statusCode).toBe(200)
    expect((await state(d.delivery.id)).shipment.status).toBe('OUT_FOR_DELIVERY')
  })

  it('a driver cannot do dispatch decisions, and cannot touch another driver’s delivery', async () => {
    const d = await assigned(true)
    for (const status of ['RESCHEDULED', 'CANCELLED', 'RETURNED', 'READY']) {
      const res = await patch('driver', d.delivery.id, { status, reason: 'because', rescheduledFor: addDays(today, 1) })
      expect(res.statusCode, status).toBe(403)
    }
    const other = await w.readyDelivery()
    await assignDriver(prisma, other.delivery.id, { driverId: otherDriverId, userId: w.lebanon })
    expect((await patch('driver', other.delivery.id, { status: 'DELAYED', reason: 'not mine' })).statusCode).toBe(403)
    expect((await state(other.delivery.id)).deliveryStatus).toBe('ASSIGNED')
  })

  it('Rescheduled needs a reason and a new day that is not in the past; it keeps the driver', async () => {
    const d = await assigned()
    const go = (extra: object) => patch('lebanon', d.delivery.id, { status: 'RESCHEDULED', ...extra })
    expect((await go({ reason: 'Customer asked for Friday' })).json().error.code).toBe('RESCHEDULE_DATE_REQUIRED')
    expect((await go({ reason: 'Customer asked for Friday', rescheduledFor: 'next friday' })).json().error.code).toBe('RESCHEDULE_DATE_REQUIRED')
    expect((await go({ reason: 'Customer asked for Friday', rescheduledFor: addDays(today, -1) })).json().error.code).toBe('RESCHEDULE_DATE_IN_PAST')
    expect((await go({ rescheduledFor: addDays(today, 3) })).statusCode).toBe(422)
    const ok = await go({ reason: 'Customer asked for Friday', rescheduledFor: addDays(today, 3) })
    expect(ok.statusCode).toBe(200)
    const row = await state(d.delivery.id)
    expect(row.deliveryStatus).toBe('RESCHEDULED')
    expect(row.rescheduledFor?.toISOString().slice(0, 10)).toBe(addDays(today, 3))
    expect(row.driverId).toBe(seededDriverId)
    // today itself is allowed
    const d2 = await assigned()
    expect((await patch('lebanon', d2.delivery.id, { status: 'RESCHEDULED', reason: 'later today', rescheduledFor: today })).statusCode).toBe(200)
  })

  it('only valid moves are allowed; Ready cannot be Delayed; Delivered is final; Assigned always goes through Assign Driver', async () => {
    const d = await w.readyDelivery()
    expect((await patch('lebanon', d.delivery.id, { status: 'DELAYED', reason: 'too early' })).json().error.code).toBe('DELIVERY_INVALID_STATUS_TRANSITION')
    expect((await patch('lebanon', d.delivery.id, { status: 'ASSIGNED' })).json().error.code).toBe('USE_ASSIGN_DRIVER')
    const done = await assigned(true)
    expect((await patch('lebanon', done.delivery.id, { status: 'DELIVERED' })).statusCode).toBe(200)
    for (const status of ['READY', 'CANCELLED', 'RETURNED', 'DELAYED']) {
      expect((await patch('lebanon', done.delivery.id, { status, reason: 'after delivery' })).statusCode, status).toBe(422)
    }
  })

  it('Cancelled and Returned: a reason is required, the shipment goes back to Ready for Delivery, nothing can be collected, and no money is changed', async () => {
    const box = w.cashA
    const d = await assigned(true)
    await recordCollection(prisma, { deliveryId: d.delivery.id, amount: '40.00', paymentMethod: 'CASH', cashboxAccountId: box, createdById: w.lebanon })
    const balanceBefore = await w.bal(d.account.id)
    const entriesBefore = await prisma.ledgerEntry.count({ where: { account: { customerId: d.customer.id } } })
    expect((await patch('lebanon', d.delivery.id, { status: 'RETURNED' })).statusCode).toBe(422)
    const returned = await patch('lebanon', d.delivery.id, { status: 'RETURNED', reason: 'Customer refused the goods' })
    expect(returned.statusCode).toBe(200)
    expect((await state(d.delivery.id)).shipment.status).toBe('READY_FOR_DELIVERY')
    // nothing moved: same balance, same entries, the collected amount stays on the delivery
    expect(await w.bal(d.account.id)).toBe(balanceBefore)
    expect(await prisma.ledgerEntry.count({ where: { account: { customerId: d.customer.id } } })).toBe(entriesBefore)
    expect((await state(d.delivery.id)).amountCollected.toFixed(2)).toBe('40.00')
    // nothing more can be collected on it
    await expect(recordCollection(prisma, { deliveryId: d.delivery.id, amount: '10.00', paymentMethod: 'CASH', cashboxAccountId: box, createdById: w.lebanon })).rejects.toMatchObject({ code: 'DELIVERY_NOT_COLLECTABLE' })
    // cancel it, then re-open to Ready (clears the driver); it can be assigned again
    expect((await patch('lebanon', d.delivery.id, { status: 'CANCELLED', reason: 'Customer will collect from the office' })).statusCode).toBe(200)
    expect((await patch('lebanon', d.delivery.id, { status: 'READY' })).statusCode).toBe(200)
    const reopened = await state(d.delivery.id)
    expect(reopened.driverId).toBeNull()
    expect(reopened.exceptionReason).toBeNull()
    await assignDriver(prisma, d.delivery.id, { driverId: seededDriverId, userId: w.lebanon })
    expect((await state(d.delivery.id)).deliveryStatus).toBe('ASSIGNED')
    expect(await w.bal(d.account.id)).toBe(balanceBefore)
  })

  it('a Ready delivery can be Cancelled without a driver; lists and totals stop counting it as still to collect', async () => {
    const d = await w.readyDelivery()
    const list = (id: string) => app.inject({ method: 'GET', url: `/api/deliveries?customerId=${id}`, headers: { authorization: `Bearer ${tokens.lebanon}` } })
    const before = (await list(d.customer.id)).json() as { summary: { remainingByCurrency: Array<{ code: string; amount: string }>; unassigned: number; cancelled: number } }
    expect(before.summary.remainingByCurrency.find((r) => r.code === 'USD')?.amount).toBe('100.00')
    expect(before.summary.unassigned).toBe(1)
    expect((await patch('lebanon', d.delivery.id, { status: 'CANCELLED', reason: 'Order cancelled by the customer' })).statusCode).toBe(200)
    const after = (await list(d.customer.id)).json() as { summary: { remainingByCurrency: Array<{ code: string; amount: string }>; unassigned: number; cancelled: number } }
    expect(after.summary.remainingByCurrency.find((r) => r.code === 'USD')).toBeUndefined()
    expect(after.summary.unassigned).toBe(0)
    expect(after.summary.cancelled).toBe(1)
    // the customer still owes what was charged: nothing was reversed automatically
    expect(await w.bal(d.account.id)).toBe('100.00')
  })

  it('a held delivery can be given to another driver and keeps its state', async () => {
    const d = await assigned()
    expect((await patch('lebanon', d.delivery.id, { status: 'DELAYED', reason: 'Driver is ill' })).statusCode).toBe(200)
    // Reassigning needs a written reason (3 Dec 2026), kept in the audit.
    await expect(assignDriver(prisma, d.delivery.id, { driverId: otherDriverId, userId: w.lebanon })).rejects.toMatchObject({ code: 'REASSIGN_REASON_REQUIRED' })
    await assignDriver(prisma, d.delivery.id, { driverId: otherDriverId, userId: w.lebanon, reason: 'Driver is ill' })
    const row = await state(d.delivery.id)
    expect(row.deliveryStatus).toBe('DELAYED')
    expect(row.driverId).toBe(otherDriverId)
  })

  it('who may change states: Turkey, Finance and the Owner without dispatch rights cannot; Lebanon, Admin and Owner can; every change is in the audit log with its reason', async () => {
    const d = await assigned(true)
    for (const role of ['turkey', 'finance']) {
      expect((await patch(role, d.delivery.id, { status: 'DELAYED', reason: 'not my job' })).statusCode, role).toBe(403)
    }
    expect((await patch('owner', d.delivery.id, { status: 'DELAYED', reason: 'Owner holds it' })).statusCode).toBe(200)
    expect((await patch('admin', d.delivery.id, { status: 'RESCHEDULED', reason: 'Admin moves it', rescheduledFor: addDays(today, 2) })).statusCode).toBe(200)
    const audit = await prisma.auditLog.findMany({ where: { entityType: 'Delivery', entityId: d.delivery.id, action: 'STATUS_CHANGE' }, orderBy: { createdAt: 'asc' } })
    const json = JSON.stringify(audit.map((a) => a.afterJson))
    expect(json).toContain('Owner holds it')
    expect(json).toContain('Admin moves it')
    expect(json).toContain(addDays(today, 2))
  })

  it('the database repeats the rules: no reason, no new day, or a held delivery without a driver is refused', async () => {
    const d = await assigned()
    const set = (data: string) => prisma.$executeRawUnsafe(`UPDATE deliveries SET ${data} WHERE id = '${d.delivery.id}'::uuid`)
    await expect(set(`delivery_status = 'CANCELLED'`)).rejects.toThrow(/deliveries_exception_rules/)
    await expect(set(`delivery_status = 'RESCHEDULED', exception_reason = 'later'`)).rejects.toThrow(/deliveries_exception_rules/)
    await expect(set(`delivery_status = 'DELAYED', exception_reason = 'later', driver_id = NULL`)).rejects.toThrow(/deliveries_driver_matches_status/)
    await expect(set(`delivery_status = 'DELAYED', exception_reason = 'later'`)).resolves.toBeDefined()
  })
})
