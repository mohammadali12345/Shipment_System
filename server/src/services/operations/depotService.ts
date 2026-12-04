import type { DepotCheckStatus, DepotIssueKind, Prisma, PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { nextNumber } from '../numberSequence.js'
import { lockRow, lockRows } from '../finance/concurrency.js'

/**
 * Depot (Lebanon warehouse) work, kept apart from physical arrival and from money (3 Dec 2026):
 *  - Arrival (loadService.processLoadArrival) records that the load came in and creates the deliveries and charges.
 *  - Verification here records, per shipment, how many cartons the depot actually counted, and any missing, damaged,
 *    unexpected or mismatched goods. A load is "verified" only when every shipment is checked and no discrepancy is
 *    still open (open issues must be escalated to a supervisor or resolved). Example: 277 expected, 27 checked →
 *    verified 27, remaining 250 — never "verified".
 *  - Goods handover: the depot confirms which deliveries' goods physically left with which driver. The same goods can
 *    never be with two drivers; a driver cannot start a delivery whose goods were not handed over (on loads the depot
 *    is verifying). Missing goods are never handed over and never marked delivered.
 *  - Nothing here posts money: operational statuses never create accounting entries.
 */
type Tx = Prisma.TransactionClient
type Db = Tx | PrismaClient

/** Depot supervisor rights (owner decision 4 Dec 2026): Admin and Owner by default; the Admin may grant them to a depot lead. */
const canResolve = (permissions: readonly string[]) => permissions.includes('depot:resolve')
const canVerify = (permissions: readonly string[]) => permissions.includes('depot:verify')
const ARRIVED_STATES = ['ARRIVED', 'UNLOADING', 'READY_FOR_DELIVERY'] as const

function statusOf(expected: number, received: number, damaged: number): DepotCheckStatus {
  if (received <= 0) return 'MISSING'
  if (damaged > 0) return 'DAMAGED'
  if (received < expected) return 'PARTIAL'
  return 'RECEIVED'
}

/** One load's verification picture: expected vs counted cartons, per shipment, and the open discrepancies. */
export async function getDepotLoad(db: Db, loadId: string) {
  const load = await db.load.findUnique({
    where: { id: loadId },
    select: {
      id: true, loadNumber: true, method: true, status: true, origin: true, destination: true, carrierName: true, transportReference: true,
      estimatedArrivalDate: true, actualArrivalDate: true, arrivalLocation: true, arrivalProcessedAt: true, verifiedAt: true,
      shipments: {
        orderBy: { shipmentNumber: 'asc' },
        select: {
          id: true, shipmentNumber: true, parcels: true, packageBagNumber: true, weightKg: true,
          customer: { select: { id: true, code: true, name: true } },
          delivery: { select: { id: true, deliveryNumber: true, deliveryStatus: true, driver: { select: { id: true, name: true } }, plannedDriver: { select: { id: true, name: true } }, goodsHandedOverAt: true } },
          depotCheck: true,
        },
      },
      depotIssues: { orderBy: { reportedAt: 'desc' } },
    },
  })
  if (!load) throw new AppError('LOAD_NOT_FOUND', 'Load not found.', 404)
  let expected = 0, verified = 0, missing = 0, damaged = 0, uncheckedParcels = 0, checkedShipments = 0
  for (const s of load.shipments) {
    expected += s.parcels
    if (s.depotCheck) {
      checkedShipments += 1
      verified += s.depotCheck.receivedParcels
      missing += Math.max(0, s.depotCheck.expectedParcels - s.depotCheck.receivedParcels)
      damaged += s.depotCheck.damagedParcels
    } else uncheckedParcels += s.parcels
  }
  const openIssues = load.depotIssues.filter((i) => i.status === 'OPEN').length
  return {
    ...load,
    counts: {
      expectedParcels: expected, verifiedParcels: verified, remainingParcels: uncheckedParcels, missingParcels: missing, damagedParcels: damaged,
      shipments: load.shipments.length, checkedShipments, openIssues,
      unexpected: load.depotIssues.filter((i) => i.kind === 'UNEXPECTED' && i.status !== 'RESOLVED').reduce((t, i) => t + i.parcels, 0),
    },
    verificationState: load.verifiedAt ? 'VERIFIED' : checkedShipments === 0 ? (load.arrivalProcessedAt ? 'NOT_STARTED' : 'NOT_ARRIVED') : 'IN_PROGRESS',
  }
}

/** Loads the depot should see: on the way (expected) and arrived but not yet verified. */
export async function listDepotLoads(db: Db) {
  const loads = await db.load.findMany({
    where: { OR: [{ status: 'ON_THE_WAY' }, { status: { in: [...ARRIVED_STATES] }, verifiedAt: null }, { verifiedAt: { gte: new Date(Date.now() - 3 * 86400000) } }] },
    orderBy: [{ estimatedArrivalDate: 'asc' }, { loadNumber: 'asc' }],
    select: { id: true },
  })
  const out = []
  for (const l of loads) {
    const d = await getDepotLoad(db, l.id)
    out.push({ id: d.id, loadNumber: d.loadNumber, method: d.method, status: d.status, carrierName: d.carrierName, transportReference: d.transportReference, estimatedArrivalDate: d.estimatedArrivalDate, actualArrivalDate: d.actualArrivalDate, arrivalLocation: d.arrivalLocation, verifiedAt: d.verifiedAt, verificationState: d.verificationState, counts: d.counts })
  }
  return out
}

async function assertArrived(tx: Tx, loadId: string) {
  const load = await tx.load.findUniqueOrThrow({ where: { id: loadId }, select: { loadNumber: true, status: true, arrivalProcessedAt: true, verifiedAt: true } })
  if (!load.arrivalProcessedAt || !(ARRIVED_STATES as readonly string[]).includes(load.status)) {
    throw new AppError('LOAD_NOT_ARRIVED', `Load ${load.loadNumber} has not been checked in as arrived yet. Record its arrival first; the cartons are counted after.`, 422)
  }
  return load
}

/** The depot counts one shipment's cartons. Re-counting replaces the figures (every count is in the audit log). */
export async function checkShipmentCartons(
  prisma: PrismaClient,
  input: { shipmentId: string; receivedParcels: number; damagedParcels?: number; note?: string; actorId: string },
) {
  const received = Math.floor(input.receivedParcels)
  const damagedCount = Math.floor(input.damagedParcels ?? 0)
  if (received < 0 || damagedCount < 0) throw new AppError('INVALID_COUNT', 'Counts cannot be negative.', 422)
  if (damagedCount > received) throw new AppError('INVALID_COUNT', 'Damaged cartons cannot be more than the cartons received.', 422)
  return prisma.$transaction(async (tx) => {
    const shipment = await tx.shipment.findUnique({ where: { id: input.shipmentId }, select: { id: true, shipmentNumber: true, parcels: true, loadId: true, packageBagNumber: true } })
    if (!shipment) throw new AppError('SHIPMENT_NOT_FOUND', 'Shipment not found.', 404)
    if (!shipment.loadId) throw new AppError('NOT_ON_A_LOAD', 'This shipment is not on a load.', 422)
    await lockRow(tx, 'loads', shipment.loadId)
    const load = await assertArrived(tx, shipment.loadId)
    if (load.verifiedAt) throw new AppError('LOAD_VERIFIED', `Load ${load.loadNumber} is already verified. A supervisor must reopen it before counts change.`, 409)
    if (received > shipment.parcels) {
      throw new AppError('MORE_THAN_EXPECTED', `Shipment ${shipment.shipmentNumber} expects ${shipment.parcels} carton(s). Record the extra carton(s) as an unexpected item instead.`, 422)
    }
    const status = statusOf(shipment.parcels, received, damagedCount)
    const before = await tx.depotCheck.findUnique({ where: { shipmentId: shipment.id } })
    const row = await tx.depotCheck.upsert({
      where: { shipmentId: shipment.id },
      create: { shipmentId: shipment.id, loadId: shipment.loadId, expectedParcels: shipment.parcels, receivedParcels: received, damagedParcels: damagedCount, status, note: input.note?.trim() || null, checkedById: input.actorId },
      update: { expectedParcels: shipment.parcels, receivedParcels: received, damagedParcels: damagedCount, status, note: input.note?.trim() || null, checkedById: input.actorId, checkedAt: new Date() },
    })
    // A missing or damaged result opens a discrepancy (once per shipment and kind) for the supervisor.
    const kinds: DepotIssueKind[] = []
    if (received < shipment.parcels) kinds.push('MISSING')
    if (damagedCount > 0) kinds.push('DAMAGED')
    for (const kind of kinds) {
      const open = await tx.depotIssue.findFirst({ where: { loadId: shipment.loadId, shipmentId: shipment.id, kind, status: { not: 'RESOLVED' } } })
      const parcels = kind === 'MISSING' ? shipment.parcels - received : damagedCount
      if (open) await tx.depotIssue.update({ where: { id: open.id }, data: { parcels } })
      else {
        const issueNumber = await nextNumber(tx, 'depot_issue', 'DI-', 4)
        await tx.depotIssue.create({ data: { issueNumber, loadId: shipment.loadId, shipmentId: shipment.id, kind, parcels, reference: shipment.packageBagNumber, description: kind === 'MISSING' ? `${parcels} of ${shipment.parcels} carton(s) of ${shipment.shipmentNumber} not found` : `${parcels} carton(s) of ${shipment.shipmentNumber} damaged`, reportedById: input.actorId } })
      }
    }
    await writeAudit(tx, { userId: input.actorId, action: 'UPDATE', entityType: 'DepotCheck', entityId: row.id, beforeJson: before ? { received: before.receivedParcels, damaged: before.damagedParcels, status: before.status } : undefined, afterJson: { shipmentId: shipment.id, expected: shipment.parcels, received, damaged: damagedCount, status, note: row.note } })
    return row
  })
}

/** Goods found on the load that are not on its list, or that do not match their shipment. */
export async function reportDepotIssue(prisma: PrismaClient, input: { loadId: string; kind: DepotIssueKind; parcels?: number; reference?: string; shipmentId?: string; description: string; actorId: string }) {
  const description = input.description.trim()
  if (description.length < 3) throw new AppError('DESCRIPTION_REQUIRED', 'Describe what was found.', 422)
  return prisma.$transaction(async (tx) => {
    await lockRow(tx, 'loads', input.loadId)
    await assertArrived(tx, input.loadId)
    const issueNumber = await nextNumber(tx, 'depot_issue', 'DI-', 4)
    const row = await tx.depotIssue.create({ data: { issueNumber, loadId: input.loadId, shipmentId: input.shipmentId ?? null, kind: input.kind, parcels: Math.max(0, Math.floor(input.parcels ?? 0)), reference: input.reference?.trim() || null, description, reportedById: input.actorId } })
    await writeAudit(tx, { userId: input.actorId, action: 'CREATE', entityType: 'DepotIssue', entityId: row.id, afterJson: row })
    return row
  })
}

/** Escalate to a supervisor (depot staff), or resolve with what was decided (supervisor: Admin/Owner). */
export async function updateDepotIssue(prisma: PrismaClient, input: { issueId: string; action: 'ESCALATE' | 'RESOLVE'; resolution?: string; actorId: string; actorPermissions: readonly string[] }) {
  return prisma.$transaction(async (tx) => {
    const issue = await tx.depotIssue.findUnique({ where: { id: input.issueId } })
    if (!issue) throw new AppError('NOT_FOUND', 'Discrepancy not found.', 404)
    await lockRow(tx, 'loads', issue.loadId)
    if (issue.status === 'RESOLVED') throw new AppError('ALREADY_RESOLVED', 'This discrepancy is already resolved.', 409)
    let data: Prisma.DepotIssueUpdateInput
    if (input.action === 'ESCALATE') {
      if (issue.status === 'ESCALATED') return issue
      data = { status: 'ESCALATED' }
    } else {
      if (!canResolve(input.actorPermissions)) throw new AppError('FORBIDDEN', 'Only a depot supervisor resolves a discrepancy. Escalate it instead.', 403)
      const resolution = (input.resolution ?? '').trim()
      if (resolution.length < 5) throw new AppError('RESOLUTION_REQUIRED', 'Write what was decided (at least 5 characters).', 422)
      data = { status: 'RESOLVED', resolution, resolvedById: input.actorId, resolvedAt: new Date() }
    }
    const row = await tx.depotIssue.update({ where: { id: issue.id }, data })
    await writeAudit(tx, { userId: input.actorId, action: input.action === 'RESOLVE' ? 'APPROVAL' : 'STATUS_CHANGE', entityType: 'DepotIssue', entityId: issue.id, beforeJson: { status: issue.status }, afterJson: { status: row.status, resolution: row.resolution } })
    return row
  })
}

/** Marks the load verified only when every shipment is counted and no discrepancy is still open. */
export async function completeLoadVerification(prisma: PrismaClient, input: { loadId: string; actorId: string; actorPermissions: readonly string[] }) {
  if (!canVerify(input.actorPermissions)) throw new AppError('FORBIDDEN', 'Only a depot supervisor completes a load verification.', 403)
  return prisma.$transaction(async (tx) => {
    await lockRow(tx, 'loads', input.loadId)
    const load = await assertArrived(tx, input.loadId)
    if (load.verifiedAt) return tx.load.findUniqueOrThrow({ where: { id: input.loadId } })
    const view = await getDepotLoad(tx, input.loadId)
    const unchecked = view.shipments.filter((s) => !s.depotCheck)
    if (unchecked.length) {
      throw new AppError('NOT_ALL_CHECKED', `${view.counts.verifiedParcels} of ${view.counts.expectedParcels} carton(s) verified; ${unchecked.length} shipment(s) (${view.counts.remainingParcels} carton(s)) still to count. The load is not verified.`, 422)
    }
    if (view.counts.openIssues > 0) {
      throw new AppError('OPEN_DISCREPANCIES', `${view.counts.openIssues} discrepanc${view.counts.openIssues === 1 ? 'y is' : 'ies are'} still open. Escalate or resolve them before completing the verification.`, 422)
    }
    const row = await tx.load.update({ where: { id: input.loadId }, data: { verifiedAt: new Date(), verifiedById: input.actorId } })
    await writeAudit(tx, { userId: input.actorId, action: 'STATUS_CHANGE', entityType: 'Load', entityId: input.loadId, afterJson: { verified: true, counts: view.counts } })
    return row
  })
}

/** Supervisor reopens a verified load (counts can change again). */
export async function reopenLoadVerification(prisma: PrismaClient, input: { loadId: string; reason: string; actorId: string; actorPermissions: readonly string[] }) {
  if (!canVerify(input.actorPermissions)) throw new AppError('FORBIDDEN', 'Only a depot supervisor reopens a verified load.', 403)
  if (input.reason.trim().length < 5) throw new AppError('REASON_REQUIRED', 'Write why the verification is reopened.', 422)
  return prisma.$transaction(async (tx) => {
    await lockRow(tx, 'loads', input.loadId)
    const row = await tx.load.update({ where: { id: input.loadId }, data: { verifiedAt: null, verifiedById: null } })
    await writeAudit(tx, { userId: input.actorId, action: 'STATUS_CHANGE', entityType: 'Load', entityId: input.loadId, afterJson: { verified: false, reason: input.reason.trim() } })
    return row
  })
}

/**
 * True when the goods of this load leave the depot only through a handover: every load created from 4 Dec 2026 on
 * (owner decision), and an older load once the depot counted any carton or verified it.
 */
export async function depotInUse(db: Db, loadId: string | null) {
  if (!loadId) return false
  const load = await db.load.findUnique({ where: { id: loadId }, select: { verifiedAt: true, depotHandoverRequired: true, _count: { select: { depotChecks: true } } } })
  return Boolean(load && (load.depotHandoverRequired || load.verifiedAt || load._count.depotChecks > 0))
}

/** Why the goods of a delivery cannot be handed over now (null = they can). */
async function handoverBlock(tx: Tx, delivery: { id: string; shipmentId: string; driverId: string | null; deliveryStatus: string; goodsHandedOverAt: Date | null; goodsHandedOverDriverId: string | null; deliveryNumber: string | null }) {
  const label = delivery.deliveryNumber ?? delivery.id
  if (!delivery.driverId) return `${label}: no driver is assigned (a planned driver only plans; assign the driver first).`
  if (!['ASSIGNED', 'DELAYED', 'RESCHEDULED'].includes(delivery.deliveryStatus)) return `${label}: status ${delivery.deliveryStatus.toLowerCase().replace(/_/g, ' ')} does not allow a handover.`
  if (delivery.goodsHandedOverAt && delivery.goodsHandedOverDriverId && delivery.goodsHandedOverDriverId !== delivery.driverId) return `${label}: the goods are with another driver. Take them back to the depot first.`
  const check = await tx.depotCheck.findUnique({ where: { shipmentId: delivery.shipmentId } })
  if (!check) return `${label}: the cartons were not counted at the depot yet.`
  if (check.status === 'MISSING') return `${label}: the goods are missing at the depot; they cannot be handed over.`
  if (check.status !== 'RECEIVED') {
    const open = await tx.depotIssue.findFirst({ where: { shipmentId: delivery.shipmentId, status: { not: 'RESOLVED' } } })
    if (open) return `${label}: the goods have an unresolved ${open.kind.toLowerCase()} discrepancy (${open.issueNumber}). A supervisor must resolve it first.`
  }
  return null
}

/** The depot confirms the goods of these deliveries physically left with their assigned driver. */
export async function handOverGoods(prisma: PrismaClient, input: { deliveryIds: string[]; actorId: string }) {
  const ids = [...new Set(input.deliveryIds)]
  if (ids.length === 0) throw new AppError('NOTHING_SELECTED', 'Select the deliveries whose goods are handed over.', 422)
  return prisma.$transaction(async (tx) => {
    await lockRows(tx, 'deliveries', ids)
    const rows = await tx.delivery.findMany({ where: { id: { in: ids } } })
    if (rows.length !== ids.length) throw new AppError('DELIVERY_NOT_FOUND', 'One or more deliveries were not found.', 404)
    const problems: string[] = []
    for (const d of rows) {
      if (d.goodsHandedOverAt && d.goodsHandedOverDriverId === d.driverId) continue // idempotent
      const why = await handoverBlock(tx, d)
      if (why) problems.push(why)
    }
    if (problems.length) throw new AppError('HANDOVER_BLOCKED', problems.join(' '), 422, { problems })
    const now = new Date()
    const out = []
    for (const d of rows) {
      if (d.goodsHandedOverAt && d.goodsHandedOverDriverId === d.driverId) { out.push(d); continue }
      const row = await tx.delivery.update({ where: { id: d.id }, data: { goodsHandedOverAt: now, goodsHandedOverById: input.actorId, goodsHandedOverDriverId: d.driverId } })
      await writeAudit(tx, { userId: input.actorId, action: 'HANDOVER', entityType: 'Delivery', entityId: d.id, afterJson: { goodsHandedOverTo: d.driverId, at: now.toISOString() } })
      out.push(row)
    }
    return out
  })
}

/** Goods come back to the depot (e.g. before reassigning to another driver). */
export async function returnGoodsToDepot(prisma: PrismaClient, input: { deliveryId: string; reason: string; actorId: string }) {
  if (input.reason.trim().length < 3) throw new AppError('REASON_REQUIRED', 'Write why the goods came back to the depot.', 422)
  return prisma.$transaction(async (tx) => {
    await lockRow(tx, 'deliveries', input.deliveryId)
    const d = await tx.delivery.findUnique({ where: { id: input.deliveryId } })
    if (!d) throw new AppError('DELIVERY_NOT_FOUND', 'Delivery not found.', 404)
    if (!d.goodsHandedOverAt) throw new AppError('NOT_HANDED_OVER', 'These goods were not handed over to a driver.', 422)
    if (['OUT_FOR_DELIVERY', 'DELIVERED'].includes(d.deliveryStatus)) throw new AppError('GOODS_ON_ROUTE', 'The driver has started or finished this delivery. Record a failed or returned delivery instead.', 422)
    const row = await tx.delivery.update({ where: { id: d.id }, data: { goodsHandedOverAt: null, goodsHandedOverById: null, goodsHandedOverDriverId: null } })
    await writeAudit(tx, { userId: input.actorId, action: 'HANDOVER', entityType: 'Delivery', entityId: d.id, beforeJson: { goodsHandedOverTo: d.goodsHandedOverDriverId }, afterJson: { goodsBackAtDepot: true, reason: input.reason.trim() } })
    return row
  })
}

/** Used by the delivery status change: on a load the depot verifies, the goods must be with the driver before he starts. */
export async function assertGoodsWithDriver(tx: Tx, delivery: { loadId: string | null; driverId: string | null; goodsHandedOverAt: Date | null; goodsHandedOverDriverId: string | null; deliveryNumber: string | null }) {
  if (!(await depotInUse(tx, delivery.loadId))) return
  if (!delivery.goodsHandedOverAt || delivery.goodsHandedOverDriverId !== delivery.driverId) {
    throw new AppError('GOODS_NOT_HANDED_OVER', `The depot has not handed the goods of ${delivery.deliveryNumber ?? 'this delivery'} to this driver yet. Collect them at the depot first.`, 422)
  }
}

/** Used by driver (re)assignment: goods already with one driver cannot be given to another. */
export function assertNotWithOtherDriver(delivery: { goodsHandedOverAt: Date | null; goodsHandedOverDriverId: string | null; deliveryNumber: string | null }, driverId: string) {
  if (delivery.goodsHandedOverAt && delivery.goodsHandedOverDriverId && delivery.goodsHandedOverDriverId !== driverId) {
    throw new AppError('GOODS_WITH_OTHER_DRIVER', `The goods of ${delivery.deliveryNumber ?? 'this delivery'} are already with another driver. Take them back to the depot before reassigning.`, 409)
  }
}

/** The depot's driver board: every driver with assigned or planned deliveries, and what each must take. */
export async function depotDriverBoard(db: Db) {
  const deliveries = await db.delivery.findMany({
    where: { deliveryStatus: { in: ['READY', 'ASSIGNED', 'DELAYED', 'RESCHEDULED', 'OUT_FOR_DELIVERY'] }, OR: [{ driverId: { not: null } }, { plannedDriverId: { not: null } }] },
    select: {
      id: true, deliveryNumber: true, deliveryStatus: true, driverId: true, plannedDriverId: true, plannedDeliveryDate: true, goodsHandedOverAt: true, goodsHandedOverDriverId: true,
      deliveryAddressSnapshot: true, customerPhoneSnapshot: true, loadId: true,
      area: { select: { name: true } },
      customer: { select: { id: true, code: true, name: true } },
      shipment: { select: { id: true, shipmentNumber: true, parcels: true, packageBagNumber: true, depotCheck: { select: { status: true, receivedParcels: true } } } },
      driver: { select: { id: true, name: true, phone: true } },
      plannedDriver: { select: { id: true, name: true, phone: true } },
    },
    orderBy: [{ deliveryNumber: 'asc' }],
  })
  const byDriver = new Map<string, { driver: { id: string; name: string; phone: string | null }; assigned: typeof deliveries; planned: typeof deliveries }>()
  for (const d of deliveries) {
    const drv = d.driver ?? d.plannedDriver
    if (!drv) continue
    const row = byDriver.get(drv.id) ?? { driver: drv, assigned: [], planned: [] }
    if (d.driverId) row.assigned.push(d)
    else row.planned.push(d)
    byDriver.set(drv.id, row)
  }
  return [...byDriver.values()].sort((a, b) => a.driver.name.localeCompare(b.driver.name))
}
