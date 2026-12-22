import type { DepotCheckStatus, DepotIssueKind, Prisma, PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { resolveEffectivePermissions } from '../../auth/resolvePermissions.js'
import { AppError } from '../../utils/errors.js'
import { nextNumber } from '../numberSequence.js'
import { lockRow, lockRows } from '../finance/concurrency.js'

/**
 * Depot (Lebanon warehouse) work, kept apart from physical arrival and from money (3 Dec 2026):
 *  - Arrival (loadService.processLoadArrival) records that the load came in and creates the deliveries and charges.
 *  - Verification here records, per shipment, how many cartons the depot actually counted, and any missing, damaged,
 *    unexpected or mismatched goods. A load is "verified" only when every shipment is checked and every
 *    discrepancy is resolved by a supervisor (10 Dec 2026). Example: 277 expected, 27 checked →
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

/**
 * The carton numbers of a shipment: the customer's own running parcel numbers (#4–#6) when the shipment is that
 * customer's whole receiving, otherwise 1..n inside the shipment.
 */
export const cartonSource = { parcels: true, customerId: true, receiving: { select: { customerId: true, customerParcelSeq: true, parcels: true } } } as const
export function cartonRange(s: { parcels: number; customerId: string; receiving: { customerId: string; customerParcelSeq: number; parcels: number } | null }) {
  const own = s.receiving && s.receiving.customerId === s.customerId && s.receiving.parcels === s.parcels
  const from = own ? s.receiving!.customerParcelSeq : 1
  return { from, to: from + Math.max(1, s.parcels) - 1, customerNumbers: Boolean(own) }
}

const depotLoadSelect = {
  id: true, loadNumber: true, method: true, status: true, origin: true, destination: true, carrierName: true, transportReference: true,
  departureDate: true, estimatedArrivalDate: true, actualArrivalDate: true, arrivalLocation: true, arrivalProcessedAt: true, verifiedAt: true, verifiedById: true,
  depotAssignee: { select: { id: true, name: true } },
  shipments: {
    orderBy: { shipmentNumber: 'asc' },
    select: {
      id: true, shipmentNumber: true, packageBagNumber: true, weightKg: true, pieces: true, description: true, ...cartonSource,
      goodsType: { select: { name: true } },
      plannedDriver: { select: { id: true, name: true } },
      customer: { select: { id: true, code: true, name: true, phone: true, secondaryPhone: true, address: true, city: true, locationNotes: true, areaId: true, area: { select: { name: true } } } },
      delivery: { select: { id: true, deliveryNumber: true, deliveryStatus: true, driver: { select: { id: true, name: true } }, plannedDriver: { select: { id: true, name: true } }, goodsHandedOverAt: true } },
      depotCheck: true,
    },
  },
  depotIssues: { orderBy: { reportedAt: 'desc' } },
} satisfies Prisma.LoadSelect

function toDepotLoad(load: Prisma.LoadGetPayload<{ select: typeof depotLoadSelect }>) {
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
    shipments: load.shipments.map(({ receiving, ...s }) => ({ ...s, cartons: cartonRange({ ...s, receiving }) })),
    counts: {
      expectedParcels: expected, verifiedParcels: verified, remainingParcels: uncheckedParcels, missingParcels: missing, damagedParcels: damaged,
      shipments: load.shipments.length, customers: new Set(load.shipments.map((s) => s.customer.id)).size, checkedShipments, openIssues,
      escalatedIssues: load.depotIssues.filter((i) => i.status === 'ESCALATED').length,
      unexpected: load.depotIssues.filter((i) => i.kind === 'UNEXPECTED' && i.status !== 'RESOLVED').reduce((t, i) => t + i.parcels, 0),
    },
    verificationState: load.verifiedAt ? 'VERIFIED' : checkedShipments === 0 ? (load.arrivalProcessedAt ? 'NOT_STARTED' : 'NOT_ARRIVED') : 'IN_PROGRESS',
  }
}

/** One load's verification picture: expected vs counted cartons, per shipment, and the discrepancies. */
export async function getDepotLoad(db: Db, loadId: string) {
  const load = await db.load.findUnique({ where: { id: loadId }, select: depotLoadSelect })
  if (!load) throw new AppError('LOAD_NOT_FOUND', 'Load not found.', 404)
  return toDepotLoad(load)
}

/** Loads the depot should see: on the way (expected), arrived but not yet verified, verified lately, or with an unresolved discrepancy. */
export async function listDepotLoads(db: Db) {
  const loads = await db.load.findMany({
    where: { OR: [{ status: 'ON_THE_WAY' }, { status: { in: [...ARRIVED_STATES] }, verifiedAt: null }, { verifiedAt: { gte: new Date(Date.now() - 3 * 86400000) } }, { depotIssues: { some: { status: { not: 'RESOLVED' } } } }] },
    orderBy: [{ estimatedArrivalDate: 'asc' }, { loadNumber: 'asc' }],
    select: depotLoadSelect,
  })
  return loads.map((l) => {
    const { shipments, depotIssues: _issues, ...d } = toDepotLoad(l)
    const inside = new Map<string, { id: string; name: string; code: string; parcels: number }>()
    for (const s of shipments) {
      const row = inside.get(s.customer.id) ?? { id: s.customer.id, name: s.customer.name, code: s.customer.code, parcels: 0 }
      row.parcels += s.parcels
      inside.set(s.customer.id, row)
    }
    // Small searchable text so the list can be filtered by customer, code, phone, shipment or bag number.
    return { ...d, customers: [...inside.values()].sort((a, b) => a.name.localeCompare(b.name)), searchText: shipments.map((s) => [s.shipmentNumber, s.packageBagNumber, s.customer.name, s.customer.code, s.customer.phone].filter(Boolean).join(' ')).join(' | ').toLowerCase() }
  })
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
  input: {
    shipmentId: string
    receivedParcels: number
    damagedParcels?: number
    /** Which carton numbers were ticked. Left out when only the number was typed. */
    cartons?: number[]
    /** When the cartons were counted, for a count made with no connection and sent later. */
    countedAt?: Date
    note?: string
    actorId: string
  },
) {
  const received = Math.floor(input.receivedParcels)
  const damagedCount = Math.floor(input.damagedParcels ?? 0)
  if (received < 0 || damagedCount < 0) throw new AppError('INVALID_COUNT', 'Counts cannot be negative.', 422)
  if (damagedCount > received) throw new AppError('INVALID_COUNT', 'Damaged cartons cannot be more than the cartons received.', 422)
  const ticked = input.cartons ? [...new Set(input.cartons)].sort((a, b) => a - b) : []
  if (input.cartons && ticked.length !== received) throw new AppError('INVALID_COUNT', `${ticked.length} carton number(s) ticked but ${received} counted.`, 422)
  const now = new Date()
  // A device clock that runs ahead never puts a count in the future.
  const countedAt = input.countedAt && input.countedAt < now ? input.countedAt : now
  return prisma.$transaction(async (tx) => {
    const shipment = await tx.shipment.findUnique({ where: { id: input.shipmentId }, select: { id: true, shipmentNumber: true, loadId: true, packageBagNumber: true, ...cartonSource } })
    if (!shipment) throw new AppError('SHIPMENT_NOT_FOUND', 'Shipment not found.', 404)
    if (!shipment.loadId) throw new AppError('NOT_ON_A_LOAD', 'This shipment is not on a load.', 422)
    await lockRow(tx, 'loads', shipment.loadId)
    const load = await assertArrived(tx, shipment.loadId)
    if (load.verifiedAt) throw new AppError('LOAD_VERIFIED', `Load ${load.loadNumber} is already verified. A supervisor must reopen it before counts change.`, 409)
    if (received > shipment.parcels) {
      throw new AppError('MORE_THAN_EXPECTED', `Shipment ${shipment.shipmentNumber} expects ${shipment.parcels} carton(s). Record the extra carton(s) as an unexpected item instead.`, 422)
    }
    const { from, to } = cartonRange(shipment)
    if (ticked.some((c) => c < from || c > to)) throw new AppError('INVALID_COUNT', `The cartons of ${shipment.shipmentNumber} are #${from}–#${to}.`, 422)
    const status = statusOf(shipment.parcels, received, damagedCount)
    const before = await tx.depotCheck.findUnique({ where: { shipmentId: shipment.id } })
    // Counted offline and sent later: a newer count by someone else is never overwritten by the old one.
    if (input.countedAt && before && before.checkedAt > countedAt) {
      throw new AppError('COUNTED_SINCE', `${shipment.shipmentNumber} was counted again after this count (${before.receivedParcels} of ${shipment.parcels}). The newer count is kept; check the cartons again if it is wrong.`, 409)
    }
    const figures = { expectedParcels: shipment.parcels, receivedParcels: received, damagedParcels: damagedCount, receivedCartons: ticked, status, note: input.note?.trim() || null, checkedById: input.actorId, checkedAt: countedAt }
    const row = await tx.depotCheck.upsert({
      where: { shipmentId: shipment.id },
      create: { shipmentId: shipment.id, loadId: shipment.loadId, ...figures },
      update: figures,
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
    await writeAudit(tx, { userId: input.actorId, action: 'UPDATE', entityType: 'DepotCheck', entityId: row.id, beforeJson: before ? { received: before.receivedParcels, damaged: before.damagedParcels, status: before.status } : undefined, afterJson: { shipmentId: shipment.id, expected: shipment.parcels, received, damaged: damagedCount, ...(ticked.length ? { cartons: ticked } : {}), status, note: row.note } })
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

/** Marks the load verified only when every shipment is counted and every discrepancy is resolved. */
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
    // Everything must be accounted for (owner, 10 Dec 2026): an escalated discrepancy still waits for a decision.
    const waiting = view.counts.openIssues + view.counts.escalatedIssues
    if (waiting > 0) {
      throw new AppError('OPEN_DISCREPANCIES', `${waiting} discrepanc${waiting === 1 ? 'y is' : 'ies are'} not resolved yet. A supervisor resolves every one before the verification is completed.`, 422)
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

const withCartons = { shipment: { select: cartonSource }, customer: { select: { name: true, code: true } } } as const
type HandoverDelivery = Prisma.DeliveryGetPayload<{ include: typeof withCartons }>
/** How messages name a delivery: the customer first, then the delivery number. */
const nameOf = (d: { deliveryNumber: string | null; customer: { name: string; code: string } }) => `${d.customer.name} (${d.customer.code})${d.deliveryNumber ? `, ${d.deliveryNumber}` : ''}`

/** Cartons of this delivery that are in the depot now: what came back last time, otherwise what was counted at arrival. */
async function cartonsAtDepot(tx: Tx, deliveryId: string, check: { receivedParcels: number; checkedAt: Date }) {
  const last = await tx.depotBatchLine.findFirst({ where: { deliveryId, returnedAt: { not: null } }, orderBy: { returnedAt: 'desc' }, select: { returnedAt: true, returnCartons: true, returnCondition: true } })
  return { here: cartonsHere(check, last), returnUnchecked: Boolean(last && !last.returnCondition) }
}

/** The newest figure wins: what came back from the driver, or a recount made after it (a lost carton was found). */
export function cartonsHere(check: { receivedParcels: number; checkedAt: Date }, back: { returnedAt: Date | null; returnCartons: number | null } | null | undefined) {
  return back?.returnCartons != null && !(back.returnedAt && check.checkedAt > back.returnedAt) ? back.returnCartons : check.receivedParcels
}

/** Locks the prepared batches of these deliveries. Call it before locking the deliveries (the handover's lock order). */
export async function lockPreparedBatchesOf(tx: Tx, deliveryIds: string[]) {
  const ids = (await tx.depotBatch.findMany({ where: { status: 'PREPARED', lines: { some: { deliveryId: { in: deliveryIds } } } }, select: { id: true } })).map((b) => b.id)
  await lockRows(tx, 'depot_batches', ids)
  return ids
}

/** A delivery that changed driver, or no longer leaves, is taken out of its prepared batch. An empty batch is closed. */
export async function leavePreparedBatches(tx: Tx, deliveryIds: string[], batchIds: string[]) {
  if (!deliveryIds.length || !batchIds.length) return
  await tx.depotBatchLine.deleteMany({ where: { deliveryId: { in: deliveryIds }, batch: { status: 'PREPARED' } } })
  await tx.depotBatch.updateMany({ where: { id: { in: batchIds }, status: 'PREPARED', lines: { none: {} } }, data: { status: 'CANCELLED', cancelledAt: new Date() } })
}

/** Checks one delivery and works out exactly which cartons leave. Returns the reason when it cannot be handed over. */
async function planHandover(tx: Tx, d: HandoverDelivery, chosen: number[] | undefined): Promise<{ why: string } | { cartons: number[] }> {
  const label = nameOf(d)
  if (!d.driverId) return { why: `${label}: no driver is assigned (a planned driver only plans; assign the driver first).` }
  if (d.goodsHandedOverAt && d.goodsHandedOverDriverId !== d.driverId) return { why: `${label}: the goods are with another driver. Take them back to the depot first.` }
  if (!['ASSIGNED', 'DELAYED', 'RESCHEDULED'].includes(d.deliveryStatus)) return { why: `${label}: status ${d.deliveryStatus.toLowerCase().replace(/_/g, ' ')} does not allow a handover.` }
  const check = await tx.depotCheck.findUnique({ where: { shipmentId: d.shipmentId } })
  if (!check) return { why: `${label}: the cartons were not counted at the depot yet.` }
  const { here, returnUnchecked } = await cartonsAtDepot(tx, d.id, check)
  if (returnUnchecked) return { why: `${label}: the goods came back from a driver. Record their condition (Returned goods) before they leave again.` }
  if (here <= 0) return { why: `${label}: the goods are missing at the depot; they cannot be handed over.` }
  const open = await tx.depotIssue.findFirst({ where: { shipmentId: d.shipmentId, status: { not: 'RESOLVED' } } })
  if (open) return { why: `${label}: the goods have an unresolved ${open.kind.toLowerCase()} discrepancy (${open.issueNumber}). A supervisor must resolve it first.` }
  const { from, to } = cartonRange(d.shipment)
  const all = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  if (!chosen) {
    if (here < all.length) return { why: `${label}: only ${here} of ${all.length} cartons are at the depot. Choose which carton numbers leave.` }
    return { cartons: all }
  }
  const cartons = [...new Set(chosen)].sort((x, y) => x - y)
  if (cartons.some((c) => c < from || c > to)) return { why: `${label}: its cartons are #${from}–#${to}.` }
  if (cartons.length !== here) return { why: `${label}: ${here} carton(s) are at the depot but ${cartons.length} were confirmed. Check them again.` }
  return { cartons }
}

/** Hands goods to their assigned drivers: one recorded batch per driver (or the prepared batch), all or nothing. */
async function handOverInTx(tx: Tx, input: { items: Array<{ deliveryId: string; cartons?: number[] }>; actorId: string; batch?: { id: string; driverId: string } }) {
  const chosen = new Map(input.items.map((i) => [i.deliveryId, i.cartons]))
  const ids = [...chosen.keys()]
  if (ids.length === 0) throw new AppError('NOTHING_SELECTED', 'Select the deliveries whose goods are handed over.', 422)
  // Always lock the batches before the deliveries (the same order as handing over a prepared batch).
  const waitingIn = await lockPreparedBatchesOf(tx, ids)
  await lockRows(tx, 'deliveries', ids)
  const rows = await tx.delivery.findMany({ where: { id: { in: ids } }, include: withCartons })
  if (rows.length !== ids.length) throw new AppError('DELIVERY_NOT_FOUND', 'One or more deliveries were not found.', 404)
  const problems: string[] = []
  const ready: Array<{ d: (typeof rows)[number]; cartons: number[] }> = []
  for (const d of rows) {
    // Already with this driver: never handed over twice, no second record.
    if (d.goodsHandedOverAt && d.goodsHandedOverDriverId === d.driverId) continue
    if (input.batch && d.driverId !== input.batch.driverId) { problems.push(`${nameOf(d)}: it now belongs to another driver.`); continue }
    const plan = await planHandover(tx, d, chosen.get(d.id))
    if ('why' in plan) problems.push(plan.why)
    else ready.push({ d, cartons: plan.cartons })
  }
  if (problems.length) throw new AppError('HANDOVER_BLOCKED', problems.join(' '), 422, { problems })
  const now = new Date()
  // Goods leaving now are no longer waiting in a prepared batch.
  await tx.depotBatchLine.deleteMany({ where: { deliveryId: { in: ids }, batch: { status: 'PREPARED' } } })
  const byDriver = new Map<string, typeof ready>()
  for (const r of ready) byDriver.set(r.d.driverId!, [...(byDriver.get(r.d.driverId!) ?? []), r])
  for (const [driverId, list] of byDriver) {
    const done = { status: 'HANDED_OVER' as const, handedOverAt: now, handedOverById: input.actorId }
    const batch = input.batch
      ? await tx.depotBatch.update({ where: { id: input.batch.id }, data: done })
      : await tx.depotBatch.create({ data: { batchNumber: await nextNumber(tx, 'depot_batch', 'DB-', 4), driverId, preparedById: input.actorId, preparedAt: now, ...done } })
    for (const { d, cartons } of list) {
      await tx.depotBatchLine.create({ data: { batchId: batch.id, deliveryId: d.id, cartons } })
      await tx.delivery.update({ where: { id: d.id }, data: { goodsHandedOverAt: now, goodsHandedOverById: input.actorId, goodsHandedOverDriverId: d.driverId } })
      await writeAudit(tx, { userId: input.actorId, action: 'HANDOVER', entityType: 'Delivery', entityId: d.id, afterJson: { goodsHandedOverTo: d.driverId, at: now.toISOString(), batch: batch.batchNumber, cartons } })
    }
  }
  // A prepared batch whose last delivery left another way has nothing to hand over.
  await tx.depotBatch.updateMany({ where: { id: { in: waitingIn }, status: 'PREPARED', lines: { none: {} } }, data: { status: 'CANCELLED', cancelledAt: now } })
  return tx.delivery.findMany({ where: { id: { in: ids } } })
}

/** The depot confirms the goods of these deliveries physically left with their assigned driver. */
export async function handOverGoods(prisma: PrismaClient, input: { items: Array<{ deliveryId: string; cartons?: number[] }>; actorId: string }) {
  return prisma.$transaction((tx) => handOverInTx(tx, input), { timeout: 60_000 })
}

/** Groups assigned deliveries of one driver to get them ready. Nothing leaves and no status changes. */
export async function prepareBatch(prisma: PrismaClient, input: { deliveryIds: string[]; note?: string; actorId: string }) {
  const ids = [...new Set(input.deliveryIds)]
  if (ids.length === 0) throw new AppError('NOTHING_SELECTED', 'Select the deliveries to prepare.', 422)
  return prisma.$transaction(async (tx) => {
    await lockRows(tx, 'deliveries', ids)
    const rows = await tx.delivery.findMany({ where: { id: { in: ids } }, include: { customer: { select: { name: true, code: true } }, batchLines: { where: { batch: { status: 'PREPARED' } }, include: { batch: { select: { batchNumber: true } } } } } })
    if (rows.length !== ids.length) throw new AppError('DELIVERY_NOT_FOUND', 'One or more deliveries were not found.', 404)
    for (const d of rows) {
      const label = nameOf(d)
      if (!d.driverId || !['ASSIGNED', 'DELAYED', 'RESCHEDULED'].includes(d.deliveryStatus)) throw new AppError('NOT_ASSIGNED', `${label}: assign a driver before preparing it.`, 422)
      if (d.goodsHandedOverAt) throw new AppError('ALREADY_HANDED_OVER', `${label}: the goods are already with a driver.`, 409)
      if (d.batchLines.length) throw new AppError('ALREADY_IN_BATCH', `${label} is already in batch ${d.batchLines[0].batch.batchNumber}.`, 409)
    }
    if (new Set(rows.map((d) => d.driverId)).size > 1) throw new AppError('ONE_DRIVER_PER_BATCH', 'A batch is for one driver. Select deliveries of the same driver.', 422)
    const batch = await tx.depotBatch.create({ data: { batchNumber: await nextNumber(tx, 'depot_batch', 'DB-', 4), driverId: rows[0].driverId!, note: input.note?.trim() || null, preparedById: input.actorId, lines: { create: ids.map((deliveryId) => ({ deliveryId })) } } })
    await writeAudit(tx, { userId: input.actorId, action: 'CREATE', entityType: 'DepotBatch', entityId: batch.id, afterJson: { batchNumber: batch.batchNumber, driverId: batch.driverId, deliveries: ids.length } })
    return batch
  })
}

async function lockPreparedBatch(tx: Tx, batchId: string) {
  await lockRow(tx, 'depot_batches', batchId)
  const batch = await tx.depotBatch.findUnique({ where: { id: batchId }, include: { lines: { select: { deliveryId: true } } } })
  if (!batch) throw new AppError('BATCH_NOT_FOUND', 'Batch not found.', 404)
  return batch
}

/** Hands a prepared batch over with the confirmed cartons. Deliveries not confirmed stay at the depot, out of the batch. */
export async function handOverBatch(prisma: PrismaClient, input: { batchId: string; items: Array<{ deliveryId: string; cartons?: number[] }>; actorId: string }) {
  return prisma.$transaction(async (tx) => {
    const batch = await lockPreparedBatch(tx, input.batchId)
    if (batch.status === 'HANDED_OVER') return batch // a repeated click never hands over twice
    if (batch.status !== 'PREPARED') throw new AppError('BATCH_CANCELLED', `Batch ${batch.batchNumber} was cancelled.`, 409)
    const inBatch = new Set(batch.lines.map((l) => l.deliveryId))
    if (input.items.some((i) => !inBatch.has(i.deliveryId))) throw new AppError('NOT_IN_BATCH', `A chosen delivery is not in batch ${batch.batchNumber}.`, 422)
    await handOverInTx(tx, { items: input.items, actorId: input.actorId, batch })
    await tx.depotBatchLine.deleteMany({ where: { batchId: batch.id, deliveryId: { notIn: input.items.map((i) => i.deliveryId) } } })
    return tx.depotBatch.findUniqueOrThrow({ where: { id: batch.id }, include: { lines: { select: { deliveryId: true } } } })
  }, { timeout: 60_000 })
}

export async function cancelBatch(prisma: PrismaClient, input: { batchId: string; actorId: string }) {
  return prisma.$transaction(async (tx) => {
    const batch = await lockPreparedBatch(tx, input.batchId)
    if (batch.status !== 'PREPARED') throw new AppError('BATCH_CLOSED', 'Only a prepared batch can be cancelled. Goods already handed over are taken back one by one.', 409)
    const row = await tx.depotBatch.update({ where: { id: batch.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } })
    await writeAudit(tx, { userId: input.actorId, action: 'STATUS_CHANGE', entityType: 'DepotBatch', entityId: batch.id, afterJson: { status: 'CANCELLED' } })
    return row
  })
}

type HandedDelivery = { id: string; driverId: string | null; goodsHandedOverAt: Date | null; goodsHandedOverById: string | null; goodsHandedOverDriverId: string | null }

/** The handover record of goods that are out now. Handovers made before batches existed get their record here. */
async function outLine(tx: Tx, d: HandedDelivery) {
  const line = await tx.depotBatchLine.findFirst({ where: { deliveryId: d.id, returnedAt: null, batch: { status: 'HANDED_OVER' } }, orderBy: { batch: { handedOverAt: 'desc' } } })
  if (line || !d.goodsHandedOverAt) return line
  const driverId = d.goodsHandedOverDriverId ?? d.driverId
  if (!driverId) return null
  const batch = await tx.depotBatch.create({ data: { batchNumber: await nextNumber(tx, 'depot_batch', 'DB-', 4), driverId, status: 'HANDED_OVER', preparedById: d.goodsHandedOverById, preparedAt: d.goodsHandedOverAt, handedOverById: d.goodsHandedOverById, handedOverAt: d.goodsHandedOverAt } })
  return tx.depotBatchLine.create({ data: { batchId: batch.id, deliveryId: d.id } })
}

/** The office put a delivery back to Ready: its goods are back; the depot still has to record their condition. */
export async function closeHandover(tx: Tx, d: HandedDelivery, actorId: string) {
  if (!d.goodsHandedOverAt) return
  const line = await outLine(tx, d)
  if (line) await tx.depotBatchLine.update({ where: { id: line.id }, data: { returnedAt: new Date(), returnedById: actorId } })
}

export type ReturnInput = { deliveryId: string; reason: string; condition?: 'GOOD' | 'DAMAGED' | 'INCOMPLETE'; cartons?: number; actorId: string }

/**
 * The depot takes goods back from a driver (failed, returned or cancelled delivery, or before a reassignment) and
 * records their condition. Damaged or incomplete goods open a discrepancy; they cannot leave again until it is resolved.
 */
export async function returnGoodsToDepot(prisma: PrismaClient, input: ReturnInput) {
  const reason = input.reason.trim()
  if (reason.length < 3) throw new AppError('REASON_REQUIRED', 'Write why the goods came back to the depot.', 422)
  return prisma.$transaction(async (tx) => {
    await lockRow(tx, 'deliveries', input.deliveryId)
    const d = await tx.delivery.findUnique({ where: { id: input.deliveryId }, include: withCartons })
    if (!d) throw new AppError('DELIVERY_NOT_FOUND', 'Delivery not found.', 404)
    if (d.goodsHandedOverAt && ['OUT_FOR_DELIVERY', 'DELIVERED'].includes(d.deliveryStatus)) throw new AppError('GOODS_ON_ROUTE', 'The driver has started or finished this delivery. Record a failed or returned delivery instead.', 422)
    const line = d.goodsHandedOverAt
      ? await outLine(tx, d)
      : await tx.depotBatchLine.findFirst({ where: { deliveryId: d.id, returnedAt: { not: null }, returnCondition: null }, orderBy: { returnedAt: 'desc' } })
    if (!line) throw new AppError('NOT_HANDED_OVER', 'These goods were not handed over to a driver.', 422)
    const sent = line.cartons.length || d.shipment.parcels
    const condition = input.condition ?? 'GOOD'
    const back = input.cartons ?? (condition === 'INCOMPLETE' ? -1 : sent)
    if (back < 0 || back > sent) throw new AppError('INVALID_COUNT', `${sent} carton(s) went out. Enter how many came back.`, 422)
    if (condition === 'INCOMPLETE' ? back === sent : condition === 'GOOD' && back < sent) throw new AppError('CONDITION_MISMATCH', condition === 'GOOD' ? `${sent - back} carton(s) did not come back: choose Incomplete.` : 'All cartons came back: choose Good or Damaged.', 422)
    await tx.depotBatchLine.update({ where: { id: line.id }, data: { returnedAt: line.returnedAt ?? new Date(), returnedById: input.actorId, returnCondition: condition, returnCartons: back, returnNote: reason } })
    const row = await tx.delivery.update({ where: { id: d.id }, data: { goodsHandedOverAt: null, goodsHandedOverById: null, goodsHandedOverDriverId: null } })
    if (d.loadId) {
      const kinds: Array<[DepotIssueKind, number, string]> = []
      if (back < sent) kinds.push(['MISSING', sent - back, `${sent - back} of ${sent} carton(s) of ${d.deliveryNumber ?? 'the delivery'} did not come back from the driver: ${reason}`])
      if (condition === 'DAMAGED') kinds.push(['DAMAGED', back, `Goods of ${d.deliveryNumber ?? 'the delivery'} came back damaged: ${reason}`])
      for (const [kind, parcels, description] of kinds) {
        const issue = await tx.depotIssue.create({ data: { issueNumber: await nextNumber(tx, 'depot_issue', 'DI-', 4), loadId: d.loadId, shipmentId: d.shipmentId, kind, parcels, description, reportedById: input.actorId } })
        await writeAudit(tx, { userId: input.actorId, action: 'CREATE', entityType: 'DepotIssue', entityId: issue.id, afterJson: issue })
      }
    }
    await writeAudit(tx, { userId: input.actorId, action: 'HANDOVER', entityType: 'Delivery', entityId: d.id, beforeJson: { goodsHandedOverTo: d.goodsHandedOverDriverId }, afterJson: { goodsBackAtDepot: true, condition, cartons: back, reason } })
    return row
  })
}

/** Supervisor gives a load to a depot worker to receive and count (a task, not a right). */
export async function assignDepotLoad(prisma: PrismaClient, input: { loadId: string; userId: string | null; actorId: string }) {
  if (input.userId && !(await depotStaff(prisma)).some((u) => u.id === input.userId)) throw new AppError('NOT_DEPOT_STAFF', 'Choose an active person who may work at the depot.', 422)
  return prisma.$transaction(async (tx) => {
    await lockRow(tx, 'loads', input.loadId)
    const before = await tx.load.findUnique({ where: { id: input.loadId }, select: { depotAssigneeId: true } })
    if (!before) throw new AppError('LOAD_NOT_FOUND', 'Load not found.', 404)
    const row = await tx.load.update({ where: { id: input.loadId }, data: { depotAssigneeId: input.userId }, select: { id: true, depotAssignee: { select: { id: true, name: true } } } })
    await writeAudit(tx, { userId: input.actorId, action: 'ASSIGNMENT', entityType: 'Load', entityId: input.loadId, beforeJson: before, afterJson: { depotAssigneeId: input.userId, depotAssignee: row.depotAssignee?.name ?? null } })
    return row
  })
}

/** Active people who may record depot work. */
export async function depotStaff(prisma: PrismaClient) {
  const users = await prisma.user.findMany({ where: { active: true, role: { not: 'DRIVER' } }, select: { id: true, name: true, role: true, permissionGrants: true, permissionDenies: true }, orderBy: { name: 'asc' } })
  return users.filter((u) => resolveEffectivePermissions(u.role, u.permissionGrants, u.permissionDenies).includes('arrival:write')).map(({ id, name }) => ({ id, name }))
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
