/**
 * Depot workspace (10 Dec 2026): counts, exact cartons per handover, batches, returns with condition, tasks and alerts,
 * and what depot staff may never see or change. Isolated test database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { createDriver } from '../services/master/driverService.js'
import { makeWorld } from './fixtures.js'
import { TEST_PASSWORD } from './testPassword.js'

const prisma = new PrismaClient()
const TAG = `DEPOT-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Depot workspace (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  let driverA = '', driverB = '', areaId = ''
  const call = async (role: string, method: Method, url: string, payload?: unknown) => {
    const res = await app.inject({ method, url: `/api${url}`, payload: payload as never, headers: { authorization: `Bearer ${tok[role]}` } })
    const json = res.headers['content-type']?.toString().includes('json')
    const body = (json ? JSON.parse(res.body || '{}') : {}) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    return { status: res.statusCode, body, raw: res.body, code: (body as { error?: { code?: string } }).error?.code }
  }
  const ok = async (role: string, method: Method, url: string, payload?: unknown) => {
    const r = await call(role, method, url, payload)
    if (r.status >= 300) throw new Error(`${role} ${method} ${url} -> ${r.status} ${r.raw.slice(0, 400)}`)
    return r.body
  }
  /** A counted delivery (3 cartons) assigned to a driver. */
  const assigned = async (driverId: string, received = 3) => {
    const d = await w.readyDelivery(3)
    await ok('lebanon', 'POST', `/depot/shipments/${d.shipment.id}/check`, { receivedParcels: received })
    await ok('lebanon', 'POST', '/deliveries/bulk-assign-driver', { deliveryIds: [d.delivery.id], driverId })
    return d
  }
  const resolveAll = async (loadId: string) => {
    for (const i of await prisma.depotIssue.findMany({ where: { loadId, status: { not: 'RESOLVED' } } })) await ok('owner', 'POST', `/depot/issues/${i.id}`, { action: 'RESOLVE', resolution: 'Decided by the supervisor' })
  }
  const boardRow = async (deliveryId: string) => {
    const { data } = await ok('lebanon', 'GET', '/depot/driver-board')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return data.flatMap((r: any) => r.assigned.map((d: any) => ({ ...d, on: r.driver.id }))).find((d: any) => d.id === deliveryId)
  }

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'finance', 'turkey', 'lebanon', 'driver']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (res.json() as { token: string }).token
    }
    areaId = (await prisma.area.findFirstOrThrow()).id
    driverA = (await createDriver(prisma, { name: uid('A'), phone: '+96173000001', areaIds: [areaId], userId: w.owner })).id
    driverB = (await createDriver(prisma, { name: uid('B'), phone: '+96173000002', areaIds: [areaId], userId: w.owner })).id
  }, 180_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  it('a load is verified only when every discrepancy is resolved, escalated ones included; names are recorded', async () => {
    const d = await w.readyDelivery(3)
    await ok('lebanon', 'POST', `/depot/shipments/${d.shipment.id}/check`, { receivedParcels: 1 })
    const view = await ok('lebanon', 'GET', `/depot/loads/${d.load.id}`)
    expect(view.counts).toMatchObject({ expectedParcels: 3, verifiedParcels: 1, missingParcels: 2, openIssues: 1 })
    expect(view.shipments[0].customer).toMatchObject({ code: d.customer.code, phone: '+96170000000' })
    await ok('lebanon', 'POST', `/depot/issues/${view.depotIssues[0].id}`, { action: 'ESCALATE' })
    expect((await call('owner', 'POST', `/depot/loads/${d.load.id}/complete`)).code).toBe('OPEN_DISCREPANCIES')
    await resolveAll(d.load.id)
    await ok('owner', 'POST', `/depot/loads/${d.load.id}/complete`)
    const done = await ok('lebanon', 'GET', `/depot/loads/${d.load.id}`)
    const name = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).name
    expect(done.verifiedBy).toBe(await name(w.owner))
    expect(done.shipments[0].depotCheck.checkedBy).toBe(await name(w.lebanon))
    expect(done.depotIssues[0].resolvedBy).toBe(await name(w.owner))
    expect(done.history.map((h: { text: string }) => h.text).join('|')).toMatch(/Verification completed.*Counted/)
  })

  it('handover records the exact cartons, refuses a wrong list and never hands over twice', async () => {
    const d = await assigned(driverA, 2)
    const { from } = (await boardRow(d.delivery.id)).shipment.cartons
    const give = (cartons?: number[]) => call('lebanon', 'POST', '/depot/handover', { items: [{ deliveryId: d.delivery.id, cartons }] })
    expect((await boardRow(d.delivery.id)).notReady).toMatch(/waits for the supervisor/)
    expect((await give([from, from + 1])).code).toBe('HANDOVER_BLOCKED')
    await resolveAll(d.load.id)
    expect((await give()).code).toBe('HANDOVER_BLOCKED') // 2 of 3 are here: which ones leave must be said
    expect((await give([from])).code).toBe('HANDOVER_BLOCKED')
    expect((await give([from, from + 9])).code).toBe('HANDOVER_BLOCKED')
    const both = await Promise.all([give([from, from + 2]), give([from, from + 2])]) // two clicks at once
    expect(both.map((r) => r.status)).toEqual([200, 200])
    const lines = await prisma.depotBatchLine.findMany({ where: { deliveryId: d.delivery.id } })
    expect(lines).toHaveLength(1)
    expect(lines[0].cartons).toEqual([from, from + 2])
    expect(await prisma.auditLog.count({ where: { entityType: 'Delivery', action: 'HANDOVER', entityId: d.delivery.id } })).toBe(1)
  })

  it('batch: one driver, no delivery in two batches, handed over once; what is not confirmed stays at the depot', async () => {
    const [a, b, other] = [await assigned(driverA), await assigned(driverA), await assigned(driverB)]
    expect((await call('lebanon', 'POST', '/depot/batches', { deliveryIds: [a.delivery.id, other.delivery.id] })).code).toBe('ONE_DRIVER_PER_BATCH')
    const batch = await ok('lebanon', 'POST', '/depot/batches', { deliveryIds: [a.delivery.id, b.delivery.id] })
    expect((await call('lebanon', 'POST', '/depot/batches', { deliveryIds: [a.delivery.id] })).code).toBe('ALREADY_IN_BATCH')
    expect((await boardRow(a.delivery.id)).preparedIn.batchNumber).toBe(batch.batchNumber)
    const handed = { items: [{ deliveryId: a.delivery.id }] }
    await ok('lebanon', 'POST', `/depot/batches/${batch.id}/handover`, handed)
    await ok('lebanon', 'POST', `/depot/batches/${batch.id}/handover`, handed)
    const lines = await prisma.depotBatchLine.findMany({ where: { batchId: batch.id } })
    expect(lines.map((l) => [l.deliveryId, l.cartons.length])).toEqual([[a.delivery.id, 3]])
    expect((await prisma.delivery.findUniqueOrThrow({ where: { id: b.delivery.id } })).goodsHandedOverAt).toBeNull()
    expect((await call('lebanon', 'POST', `/depot/batches/${batch.id}/cancel`)).code).toBe('BATCH_CLOSED')
    // A prepared batch whose only delivery leaves directly is closed by itself.
    const second = await ok('lebanon', 'POST', '/depot/batches', { deliveryIds: [b.delivery.id] })
    await ok('lebanon', 'POST', '/depot/handover', { deliveryIds: [b.delivery.id] })
    expect((await prisma.depotBatch.findUniqueOrThrow({ where: { id: second.id } })).status).toBe('CANCELLED')
    // A delivery moved to another driver cannot leave with the first driver's batch.
    const third = await ok('lebanon', 'POST', '/depot/batches', { deliveryIds: [other.delivery.id] })
    await ok('lebanon', 'POST', '/deliveries/bulk-assign-driver', { deliveryIds: [other.delivery.id], driverId: driverA, reason: 'Closer route' })
    expect((await call('lebanon', 'POST', `/depot/batches/${third.id}/handover`, { items: [{ deliveryId: other.delivery.id }] })).code).toBe('HANDOVER_BLOCKED')
  })

  it('returned goods: condition recorded, incomplete goods blocked until resolved, then only the cartons that came back leave', async () => {
    const d = await assigned(driverA)
    const back = (body: object) => call('lebanon', 'POST', `/depot/deliveries/${d.delivery.id}/return`, body)
    await ok('lebanon', 'POST', '/depot/handover', { deliveryIds: [d.delivery.id] })
    const status = (s: string, extra: object = {}) => ok('lebanon', 'PATCH', `/deliveries/${d.delivery.id}/status`, { status: s, ...extra })
    await status('OUT_FOR_DELIVERY')
    expect((await back({ reason: 'Nobody home' })).code).toBe('GOODS_ON_ROUTE')
    await status('FAILED', { reason: 'Nobody home' })
    expect((await ok('lebanon', 'GET', '/depot/returns')).waiting.map((x: { id: string }) => x.id)).toContain(d.delivery.id)
    expect((await back({ reason: 'Nobody home', condition: 'GOOD', cartons: 2 })).code).toBe('CONDITION_MISMATCH')
    expect((await back({ reason: 'Nobody home', condition: 'INCOMPLETE' })).code).toBe('INVALID_COUNT')
    const before = await w.bal(d.account.id)
    expect((await back({ reason: 'One carton lost', condition: 'INCOMPLETE', cartons: 2 })).status).toBe(200)
    expect(await w.bal(d.account.id)).toBe(before) // no money moves
    expect((await back({ reason: 'Again' })).code).toBe('NOT_HANDED_OVER')
    const issue = await prisma.depotIssue.findFirstOrThrow({ where: { shipmentId: d.shipment.id, status: 'OPEN' } })
    expect(issue).toMatchObject({ kind: 'MISSING', parcels: 1 })
    const returns = await ok('lebanon', 'GET', '/depot/returns')
    expect(returns.waiting.map((x: { id: string }) => x.id)).not.toContain(d.delivery.id)
    expect(returns.done.find((x: { delivery: { id: string } }) => x.delivery.id === d.delivery.id)).toMatchObject({ returnCondition: 'INCOMPLETE', returnCartons: 2 })
    await status('READY')
    await ok('lebanon', 'POST', '/deliveries/bulk-assign-driver', { deliveryIds: [d.delivery.id], driverId: driverB, reason: 'Second try' })
    expect((await call('lebanon', 'POST', '/depot/handover', { deliveryIds: [d.delivery.id] })).code).toBe('HANDOVER_BLOCKED')
    await resolveAll(d.load.id)
    const { from } = (await boardRow(d.delivery.id)).shipment.cartons
    expect((await call('lebanon', 'POST', '/depot/handover', { items: [{ deliveryId: d.delivery.id, cartons: [from, from + 1, from + 2] }] })).code).toBe('HANDOVER_BLOCKED')
    await ok('lebanon', 'POST', '/depot/handover', { items: [{ deliveryId: d.delivery.id, cartons: [from, from + 1] }] })
    expect((await boardRow(d.delivery.id)).on).toBe(driverB)
  })

  it('goods put back to Ready by the office still need their condition before they leave again', async () => {
    const d = await assigned(driverA)
    await ok('lebanon', 'POST', '/depot/handover', { deliveryIds: [d.delivery.id] })
    await ok('lebanon', 'PATCH', `/deliveries/${d.delivery.id}/status`, { status: 'OUT_FOR_DELIVERY' })
    await ok('lebanon', 'PATCH', `/deliveries/${d.delivery.id}/status`, { status: 'FAILED', reason: 'Closed shop' })
    await ok('lebanon', 'PATCH', `/deliveries/${d.delivery.id}/status`, { status: 'READY' })
    await ok('lebanon', 'POST', '/deliveries/bulk-assign-driver', { deliveryIds: [d.delivery.id], driverId: driverA, reason: 'Second try' })
    expect((await call('lebanon', 'POST', '/depot/handover', { deliveryIds: [d.delivery.id] })).code).toBe('HANDOVER_BLOCKED')
    await ok('lebanon', 'POST', `/depot/deliveries/${d.delivery.id}/return`, { reason: 'Shop was closed', condition: 'GOOD' })
    await ok('lebanon', 'POST', '/depot/handover', { deliveryIds: [d.delivery.id] })
  })

  it('money: depot sees only the amount to collect; no goods cost, merchant money, profit, ledger, waiver or reversal', async () => {
    const d = await assigned(driverA)
    expect((await boardRow(d.delivery.id)).collection).toMatchObject({ currency: 'USD', rule: 'REQUIRED' })
    for (const url of [`/loads/${d.load.id}`, `/shipments/${d.shipment.id}`, `/shipments?search=${d.shipment.shipmentNumber}`, `/customers/${d.customer.id}`, `/deliveries/${d.delivery.id}`, `/depot/loads/${d.load.id}`, '/depot/driver-board', `/depot/customers?q=${d.shipment.shipmentNumber}`]) {
      const r = await call('lebanon', 'GET', url)
      expect(r.status, url).toBe(200)
      expect(r.raw, url).not.toMatch(/"(goodsValue|goodsInvoiceValue|goodsFundedAmount|goodsCommissionAmount|creditLimit)":"/)
      expect(r.raw, url).not.toMatch(/"(profitByCurrency|revenueByCurrency|expensesByCurrency|ledgerEntries)":\[\{/)
    }
    expect((await ok('owner', 'GET', `/loads/${d.load.id}`)).derived.profitByCurrency.length).toBeGreaterThan(0)
    expect((await call('turkey', 'GET', `/shipments/${d.shipment.id}`)).raw).toMatch(/"goodsInvoiceValue":"1000/)
    expect((await ok('lebanon', 'GET', '/dashboard/today')).todayFinance).toBeNull()
    expect((await call('lebanon', 'GET', `/documents/customers/${d.customer.id}/statement`)).status).toBe(403)
    const before = await w.bal(d.account.id)
    for (const instruction of ['NONE_ON_ACCOUNT', 'PARTIAL_ALLOWED']) {
      expect((await call('lebanon', 'PUT', `/deliveries/${d.delivery.id}/collection-instruction`, { instruction, reason: 'Customer asked' })).status).toBe(403)
    }
    expect(await w.bal(d.account.id)).toBe(before)
  })

  it('tasks: a supervisor gives a load to a worker, who alone gets the alert; late and missing goods raise alerts', async () => {
    const d = await w.readyDelivery(3)
    expect((await call('lebanon', 'PUT', `/depot/loads/${d.load.id}/assignee`, { userId: w.lebanon })).status).toBe(403)
    expect((await call('owner', 'PUT', `/depot/loads/${d.load.id}/assignee`, { userId: w.turkey })).code).toBe('NOT_DEPOT_STAFF')
    await ok('owner', 'PUT', `/depot/loads/${d.load.id}/assignee`, { userId: w.lebanon })
    await ok('lebanon', 'POST', `/depot/shipments/${d.shipment.id}/check`, { receivedParcels: 2 })
    await prisma.delivery.update({ where: { id: d.delivery.id }, data: { plannedDeliveryDate: new Date('2026-01-01') } })
    const count = async (role: string, key: string) => (await ok(role, 'GET', '/depot/tasks')).data.find((t: { key: string }) => t.key === key).count
    expect(await count('lebanon', 'mine')).toBeGreaterThan(0)
    expect(await count('owner', 'mine')).toBe(0)
    const late = await ok('lebanon', 'GET', `/deliveries?queue=late&loadId=${d.load.id}`)
    expect(late.data.map((x: { id: string }) => x.id)).toEqual([d.delivery.id])
    const { clearSummaryCache } = await import('../utils/responseCache.js')
    clearSummaryCache()
    const ids = (await ok('lebanon', 'GET', '/dashboard/alerts')).data.map((a: { id: string }) => a.id)
    expect(ids).toEqual(expect.arrayContaining(['depot-mine', 'depot-issues', 'depot-late']))
    expect(ids).not.toContain('depot-escalated')
    expect((await ok('owner', 'GET', '/dashboard/alerts')).data.map((a: { id: string }) => a.id)).not.toContain('depot-mine')
  })

  it('search finds a customer by name, code or shipment; suggestions also work before arrival; drivers and Turkey cannot act', async () => {
    const d = await w.newShipment('1000.00', 3)
    for (const q of [d.customer.name, d.customer.code, d.shipment.shipmentNumber]) {
      const { data } = await ok('lebanon', 'GET', `/depot/customers?q=${encodeURIComponent(q)}`)
      expect(data.map((r: { customer: { id: string } }) => r.customer.id), q).toContain(d.customer.id)
    }
    await prisma.customer.update({ where: { id: d.customer.id }, data: { areaId } })
    const rec = await ok('lebanon', 'POST', '/deliveries/recommend-drivers', { shipmentIds: [d.shipment.id] })
    expect(rec.drivers.find((r: { driver: { id: string } }) => r.driver.id === driverA).servesArea).toBe(true)
    expect((await call('driver', 'GET', '/depot/driver-board')).status).toBe(403)
    expect((await call('turkey', 'POST', '/depot/handover', { deliveryIds: [d.shipment.id] })).status).toBe(403)
  })
})
