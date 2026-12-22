import { assertGoodsWithDriver, assertNotWithOtherDriver, closeHandover, leavePreparedBatches, lockPreparedBatchesOf } from './depotService.js'
import { assertCollectedForDelivery } from '../finance/collectionPlan.js'
import { deliveryQueueWhere } from '../workspace/workQueues.js'
import { searchCustomerIds } from '../master/customerSearch.js'
import { enforceReleaseRule, type CustomerOverride } from '../customer/customerPolicy.js'
import type { Prisma, PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { d, money, weight } from '../../utils/decimal.js'
import { assertDeliveryTransition } from '../workflow/statusTransitions.js'
import { startOfBusinessDayIso } from '../../utils/businessDate.js'
import { postDriverEarningIfNeeded } from './driverEarning.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'
import { financialTransaction, lockRow, lockRows } from '../finance/concurrency.js'
import { refreshDeliveryPaymentStatuses } from '../customer/paymentStatusRefresh.js'

export type DeliveryListInput = PaginationParams & {
  search?: string
  /** Work queue (see services/workspace/workQueues.ts). */
  queue?: string
  status?: string
  paymentStatus?: string
  driverId?: string
  areaId?: string
  loadId?: string
  customerId?: string
  method?: string
  unassigned?: boolean
  arrivalView?: boolean
}

function buildDeliveryWhere(input: DeliveryListInput, customerIds: string[] = []): Prisma.DeliveryWhereInput {
  const where: Prisma.DeliveryWhereInput = {}
  const qw = deliveryQueueWhere(input.queue)
  if (qw) where.AND = [...((Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []) as object[]), qw] as never

  if (input.status) where.deliveryStatus = input.status as Prisma.EnumDeliveryStatusFilter['equals']
  if (input.paymentStatus) where.paymentStatus = input.paymentStatus as Prisma.EnumPaymentStatusFilter['equals']
  if (input.driverId) where.driverId = input.driverId
  if (input.areaId) where.areaId = input.areaId
  if (input.loadId) where.loadId = input.loadId
  if (input.customerId) where.customerId = input.customerId
  if (input.unassigned === true) { where.driverId = null; where.deliveryStatus = 'READY' }
  if (input.unassigned === false) where.driverId = { not: null }

  if (input.method) {
    where.shipment = { method: input.method as Prisma.EnumShipmentMethodFilter['equals'] }
  }

  if (input.arrivalView) {
    where.load = { status: { in: ['ARRIVED', 'UNLOADING', 'READY_FOR_DELIVERY', 'CLOSED'] }, arrivalProcessedAt: { not: null } }
  }

  if (input.search) {
    where.OR = [
      { deliveryNumber: { contains: input.search, mode: 'insensitive' } },
      { customerPhoneSnapshot: { contains: input.search, mode: 'insensitive' } },
      { deliveryAddressSnapshot: { contains: input.search, mode: 'insensitive' } },
      { customer: { name: { contains: input.search, mode: 'insensitive' } } },
      { customer: { code: { contains: input.search, mode: 'insensitive' } } },
      // The same customer search as everywhere else: Arabic and English spellings, code without zeros, any phone form.
      ...(customerIds.length ? [{ customerId: { in: customerIds } }] : []),
      { driver: { name: { contains: input.search, mode: 'insensitive' } } },
      { driverId: null, plannedDriver: { name: { contains: input.search, mode: 'insensitive' } } },
      { shipment: { shipmentNumber: { contains: input.search, mode: 'insensitive' } } },
      { shipment: { packageBagNumber: { contains: input.search, mode: 'insensitive' } } },
      { load: { loadNumber: { contains: input.search, mode: 'insensitive' } } },
    ]
  }

  return where
}

async function buildDeliverySummary(prisma: PrismaClient, where: Prisma.DeliveryWhereInput) {
  const [ready, unassigned, assigned, outForDelivery, delayed, rescheduled, cancelled, returned, parcelAgg, weightAgg] = await Promise.all([
    prisma.delivery.count({ where: { ...where, deliveryStatus: 'READY' } }),
    prisma.delivery.count({ where: { ...where, driverId: null, deliveryStatus: 'READY' } }),
    prisma.delivery.count({ where: { ...where, deliveryStatus: 'ASSIGNED' } }),
    prisma.delivery.count({ where: { ...where, deliveryStatus: 'OUT_FOR_DELIVERY' } }),
    prisma.delivery.count({ where: { ...where, deliveryStatus: 'DELAYED' } }),
    prisma.delivery.count({ where: { ...where, deliveryStatus: 'RESCHEDULED' } }),
    prisma.delivery.count({ where: { ...where, deliveryStatus: 'CANCELLED' } }),
    prisma.delivery.count({ where: { ...where, deliveryStatus: 'RETURNED' } }),
    prisma.delivery.findMany({
      where,
      select: { shipment: { select: { parcels: true } } },
    }),
    prisma.delivery.findMany({
      where,
      select: { shipment: { select: { weightKg: true } } },
    }),
  ])

  const totalParcels = parcelAgg.reduce((sum, row) => sum + (row.shipment?.parcels ?? 0), 0)
  const totalWeightKg = weightAgg.reduce(
    (sum, row) => sum.plus(row.shipment?.weightKg?.toString() ?? '0'),
    d(0),
  )

  const remainingRows = await prisma.delivery.findMany({
    where: { ...where, paymentStatus: { in: ['UNPAID', 'PARTIAL'] }, deliveryStatus: { notIn: ['CANCELLED', 'RETURNED'] } },
    select: { amountDue: true, amountCollected: true, currency: { select: { code: true } } },
  })
  const remainingByCurrency = new Map<string, ReturnType<typeof d>>()
  for (const row of remainingRows) {
    const remaining = money(row.amountDue.toString()).minus(row.amountCollected.toString())
    if (remaining.lte(0)) continue
    const code = row.currency.code
    const current = remainingByCurrency.get(code) ?? d(0)
    remainingByCurrency.set(code, current.plus(remaining))
  }

  return {
    ready,
    unassigned,
    assigned,
    outForDelivery,
    delayed,
    rescheduled,
    cancelled,
    returned,
    total: await prisma.delivery.count({ where }),
    totalParcels,
    totalWeightKg: weight(totalWeightKg).toFixed(3),
    remainingByCurrency: [...remainingByCurrency.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([code, amount]) => ({ code, amount: money(amount).toFixed(2) })),
    unpaidCount: await prisma.delivery.count({ where: { ...where, paymentStatus: 'UNPAID' } }),
    partialCount: await prisma.delivery.count({ where: { ...where, paymentStatus: 'PARTIAL' } }),
  }
}

const deliveryInclude = {
  customer: { select: { id: true, code: true, name: true, phone: true, secondaryPhone: true, address: true, locationNotes: true } },
  driver: { select: { id: true, code: true, name: true, phone: true, status: true } },
  plannedDriver: { select: { id: true, name: true } },
  area: true,
  currency: true,
  load: { select: { id: true, loadNumber: true, method: true, status: true, actualArrivalDate: true } },
  shipment: {
    select: {
      id: true,
      shipmentNumber: true,
      packageBagNumber: true,
      description: true,
      method: true,
      parcels: true,
      pieces: true,
      weightKg: true,
      finalShippingCharge: true,
      status: true,
    },
  },
} satisfies Prisma.DeliveryInclude

export async function listDeliveries(prisma: PrismaClient, input: DeliveryListInput) {
  const where = buildDeliveryWhere(input, input.search ? await searchCustomerIds(prisma, input.search, { limit: 500 }) : [])

  const [total, data, summary] = await Promise.all([
    prisma.delivery.count({ where }),
    prisma.delivery.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { createdAt: 'desc' },
      include: deliveryInclude,
    }),
    buildDeliverySummary(prisma, where),
  ])

  const enriched = data.map((delivery) => ({
    ...delivery,
    amountDue: money(delivery.amountDue.toString()).toFixed(2),
    amountCollected: money(delivery.amountCollected.toString()).toFixed(2),
    remaining: money(delivery.amountDue.toString()).minus(delivery.amountCollected.toString()).toFixed(2),
  }))

  return { data: enriched, pagination: paginationMeta(input.page, input.pageSize, total), summary }
}

export async function getDeliveryDetail(prisma: PrismaClient, id: string) {
  const delivery = await prisma.delivery.findUnique({
    where: { id },
    include: {
      customer: true,
      driver: true,
      area: true,
      currency: true,
      shipment: { include: { depotCheck: true } },
      load: true,
      plannedDriver: { select: { id: true, name: true } },
      batchLines: { where: { batch: { status: 'HANDED_OVER' } }, orderBy: { batch: { handedOverAt: 'desc' } }, include: { batch: { select: { batchNumber: true, handedOverAt: true, driver: { select: { id: true, name: true } } } } } },
      collections: { orderBy: { collectedAt: 'desc' }, include: { currency: true, createdBy: { select: { name: true } } } },
    },
  })
  if (!delivery) throw new AppError('DELIVERY_NOT_FOUND', 'Delivery not found.', 404)
  // What each payment was for, and who is holding it: read from the ledger, never guessed.
  const legs = await prisma.ledgerEntry.findMany({
    where: { referenceType: 'COLLECTION', referenceId: { in: delivery.collections.map((c) => c.id) }, reversesEntryId: null },
    select: { referenceId: true, type: true, appliesTo: true, credit: true, account: { select: { type: true, label: true } } },
  })
  const collections = delivery.collections.map((c) => {
    const own = legs.filter((l) => l.referenceId === c.id)
    const part = (match: (l: (typeof own)[number]) => boolean) => own.filter((l) => l.account.type === 'CUSTOMER' && match(l)).reduce((t, l) => t.plus(l.credit.toString()), d(0)).toFixed(2)
    const cash = own.find((l) => l.account.type === 'INTERNAL')
    return {
      ...c,
      forShipping: part((l) => l.type === 'COLLECTION'), forGoods: part((l) => l.type === 'PAYMENT'), advance: part((l) => l.type === 'ADVANCE'),
      receivedInto: cash ? { kind: 'CASHBOX' as const, name: cash.account.label ?? 'Cashbox' } : { kind: 'DRIVER' as const, name: null },
    }
  })
  return {
    ...delivery,
    collections,
    amountDue: money(delivery.amountDue.toString()).toFixed(2),
    amountCollected: money(delivery.amountCollected.toString()).toFixed(2),
    remaining: money(delivery.amountDue.toString()).minus(delivery.amountCollected.toString()).toFixed(2),
  }
}

/**
 * Keeps the shipment's own status in step with its delivery, so the journey and lists show the
 * truth. Only moves forward or back between the delivery stages; it never touches money.
 */
async function syncShipmentWithDelivery(
  tx: Prisma.TransactionClient,
  shipmentId: string,
  deliveryStatus: 'READY' | 'ASSIGNED' | 'OUT_FOR_DELIVERY' | 'FAILED' | 'DELAYED' | 'RESCHEDULED' | 'CANCELLED' | 'RETURNED',
) {
  // Held-up deliveries stay with their driver; cancelled, returned and failed goods are back in the warehouse.
  const target =
    deliveryStatus === 'ASSIGNED' || deliveryStatus === 'DELAYED' || deliveryStatus === 'RESCHEDULED' ? 'ASSIGNED'
      : deliveryStatus === 'OUT_FOR_DELIVERY' ? 'OUT_FOR_DELIVERY'
        : 'READY_FOR_DELIVERY'
  await tx.shipment.updateMany({
    where: { id: shipmentId, status: { in: ['READY_FOR_DELIVERY', 'ASSIGNED', 'OUT_FOR_DELIVERY'], not: target } },
    data: { status: target },
  })
}

async function assertActiveDriver(prisma: PrismaClient, driverId: string) {
  const driver = await prisma.driver.findUnique({ where: { id: driverId } })
  if (!driver) throw new AppError('DRIVER_NOT_FOUND', 'Driver not found.', 404)
  if (driver.status !== 'ACTIVE') {
    throw new AppError('DRIVER_INACTIVE', 'Driver is not active.', 422)
  }
  return driver
}

/**
 * Drivers may only be assigned and start delivering once the load has been unloaded and marked Ready for Delivery.
 * Loads that were checked in before this step existed stay on Arrived until someone confirms them by hand.
 */
async function assertLoadReadyForDelivery(tx: Prisma.TransactionClient, delivery: { loadId: string | null; deliveryNumber?: string | null }) {
  if (!delivery.loadId) return
  const load = await tx.load.findUnique({ where: { id: delivery.loadId }, select: { loadNumber: true, status: true } })
  if (load && (load.status === 'ARRIVED' || load.status === 'UNLOADING')) {
    throw new AppError(
      'LOAD_NOT_READY_FOR_DELIVERY',
      `Load ${load.loadNumber} is not Ready for Delivery yet. Finish unloading and mark the load Ready for Delivery first.`,
      422,
    )
  }
}

/** Reassigning a delivery that already has a driver needs a reason (kept in the audit); goods with one driver stay with him. */
function assertReassignment(delivery: { driverId: string | null; goodsHandedOverAt: Date | null; goodsHandedOverDriverId: string | null; deliveryNumber: string | null }, driverId: string, reason: string | undefined) {
  assertNotWithOtherDriver(delivery, driverId)
  if (delivery.driverId && delivery.driverId !== driverId && (reason ?? '').trim().length < 3) {
    throw new AppError('REASSIGN_REASON_REQUIRED', `Delivery ${delivery.deliveryNumber ?? ''} already has a driver. Write why it is reassigned (at least 3 characters).`, 422)
  }
}

export async function assignDriver(
  prisma: PrismaClient,
  deliveryId: string,
  input: { driverId: string; userId: string; customerOverride?: CustomerOverride; reason?: string },
) {
  return financialTransaction(prisma, async (tx) => {
    const batches = await lockPreparedBatchesOf(tx, [deliveryId])
    await lockRow(tx, 'deliveries', deliveryId)
    const delivery = await tx.delivery.findUnique({ where: { id: deliveryId } })
    if (!delivery) throw new AppError('DELIVERY_NOT_FOUND', 'Delivery not found.', 404)

    await assertActiveDriver(prisma, input.driverId)
    assertReassignment(delivery, input.driverId, input.reason)
    await assertLoadReadyForDelivery(tx, delivery)
    await enforceReleaseRule(tx, prisma, { delivery, userId: input.userId, override: input.customerOverride })

    if (delivery.deliveryStatus === 'READY') {
      assertDeliveryTransition(delivery.deliveryStatus, 'ASSIGNED')
    } else if (!['ASSIGNED', 'FAILED', 'DELAYED', 'RESCHEDULED'].includes(delivery.deliveryStatus)) {
      throw new AppError(
        'DELIVERY_NOT_ASSIGNABLE',
        'Driver can only be assigned when delivery is Ready, Assigned, Delayed, Rescheduled or Failed.',
        422,
      )
    }

    const updated = await tx.delivery.update({
      where: { id: deliveryId },
      data: {
        driverId: input.driverId,
        deliveryStatus: delivery.deliveryStatus === 'READY' || delivery.deliveryStatus === 'FAILED'
          ? 'ASSIGNED'
          : delivery.deliveryStatus,
        assignedAt: new Date(),
        ...(delivery.deliveryStatus === 'FAILED' ? { failureReason: null, failedAt: null } : {}),
      },
    })
    if (delivery.driverId !== input.driverId) await leavePreparedBatches(tx, [deliveryId], batches)
    if (updated.deliveryStatus === 'ASSIGNED') await syncShipmentWithDelivery(tx, delivery.shipmentId, 'ASSIGNED')

    await writeAudit(tx, {
      userId: input.userId,
      action: 'ASSIGNMENT',
      entityType: 'Delivery',
      entityId: deliveryId,
      beforeJson: { driverId: delivery.driverId, deliveryStatus: delivery.deliveryStatus },
      afterJson: { driverId: updated.driverId, deliveryStatus: updated.deliveryStatus, reason: input.reason?.trim() || null },
    })

    return updated
  })
}

export async function bulkAssignDriver(
  prisma: PrismaClient,
  input: { deliveryIds: string[]; driverId: string; userId: string; customerOverride?: CustomerOverride; reason?: string },
) {
  return financialTransaction(prisma, async (tx) => {
    await assertActiveDriver(prisma, input.driverId)

    const batches = await lockPreparedBatchesOf(tx, input.deliveryIds)
    await lockRows(tx, 'deliveries', input.deliveryIds)
    const deliveries = await tx.delivery.findMany({ where: { id: { in: input.deliveryIds } } })
    if (deliveries.length !== new Set(input.deliveryIds).size) {
      throw new AppError('DELIVERY_NOT_FOUND', 'One or more deliveries not found.', 404)
    }

    const updated = []
    for (const delivery of deliveries) {
      assertReassignment(delivery, input.driverId, input.reason)
      await assertLoadReadyForDelivery(tx, delivery)
      await enforceReleaseRule(tx, prisma, { delivery, userId: input.userId, override: input.customerOverride })
      if (delivery.deliveryStatus === 'READY') {
        assertDeliveryTransition(delivery.deliveryStatus, 'ASSIGNED')
      } else if (!['ASSIGNED', 'FAILED', 'DELAYED', 'RESCHEDULED'].includes(delivery.deliveryStatus)) {
        throw new AppError(
          'DELIVERY_NOT_ASSIGNABLE',
          `Delivery ${delivery.deliveryNumber ?? delivery.id} cannot be assigned in status ${delivery.deliveryStatus}.`,
          422,
        )
      }

      const row = await tx.delivery.update({
        where: { id: delivery.id },
        data: {
          driverId: input.driverId,
          deliveryStatus: delivery.deliveryStatus === 'READY' || delivery.deliveryStatus === 'FAILED'
            ? 'ASSIGNED'
            : delivery.deliveryStatus,
          assignedAt: new Date(),
          ...(delivery.deliveryStatus === 'FAILED' ? { failureReason: null, failedAt: null } : {}),
        },
      })
      updated.push(row)
      if (row.deliveryStatus === 'ASSIGNED') await syncShipmentWithDelivery(tx, delivery.shipmentId, 'ASSIGNED')

      await writeAudit(tx, {
        userId: input.userId,
        action: 'ASSIGNMENT',
        entityType: 'Delivery',
        entityId: delivery.id,
        beforeJson: { driverId: delivery.driverId, deliveryStatus: delivery.deliveryStatus },
        afterJson: { driverId: row.driverId, deliveryStatus: row.deliveryStatus, reason: input.reason?.trim() || null },
      })
    }

    await leavePreparedBatches(tx, deliveries.filter((x) => x.driverId !== input.driverId).map((x) => x.id), batches)
    return updated
  })
}

/**
 * Pre-assign a driver to READY deliveries before the load is marked Ready for Delivery.
 * Sets plannedDriverId only — does NOT change deliveryStatus or driverId.
 * Pass driverId: null to clear a planned assignment.
 */
export async function bulkPlanDriver(
  prisma: PrismaClient,
  input: { deliveryIds: string[]; driverId: string | null; userId: string; plannedDeliveryDate?: string | null; reason?: string },
) {
  if (input.driverId) await assertActiveDriver(prisma, input.driverId)

  // The row locks only hold inside a transaction (before, they were taken outside one and released at once).
  return prisma.$transaction(async (tx) => {
    await lockRows(tx, 'deliveries', input.deliveryIds)
    const deliveries = await tx.delivery.findMany({ where: { id: { in: input.deliveryIds } } })
    if (deliveries.length !== new Set(input.deliveryIds).size) {
      throw new AppError('DELIVERY_NOT_FOUND', 'One or more deliveries not found.', 404)
    }

    const updated = []
    for (const delivery of deliveries) {
      if (!['READY'].includes(delivery.deliveryStatus)) {
        throw new AppError(
          'DELIVERY_NOT_PLANNABLE',
          `Delivery ${delivery.deliveryNumber ?? delivery.id} can only be pre-assigned when it is Ready.`,
          422,
        )
      }
      const row = await tx.delivery.update({
        where: { id: delivery.id },
        data: { plannedDriverId: input.driverId, ...(input.plannedDeliveryDate !== undefined ? { plannedDeliveryDate: input.plannedDeliveryDate ? new Date(`${input.plannedDeliveryDate}T12:00:00.000Z`) : null } : {}) },
      })
      updated.push(row)
      await writeAudit(tx, {
        userId: input.userId,
        action: 'ASSIGNMENT',
        entityType: 'Delivery',
        entityId: delivery.id,
        beforeJson: { plannedDriverId: delivery.plannedDriverId, plannedDeliveryDate: delivery.plannedDeliveryDate },
        afterJson: { plannedDriverId: row.plannedDriverId, plannedDeliveryDate: row.plannedDeliveryDate, reason: input.reason?.trim() || null },
      })
    }
    return updated
  })
}

/**
 * Plans a driver for shipments whose load has not arrived yet (they have no delivery). Only plannedDriverId is set:
 * nothing is assigned or started. When the load arrives, the new delivery keeps this driver as its planned driver.
 * Pass driverId: null to clear it.
 */
export async function bulkPlanShipmentDriver(
  prisma: PrismaClient,
  input: { shipmentIds: string[]; driverId: string | null; userId: string; plannedDeliveryDate?: string | null; reason?: string },
) {
  if (input.driverId) await assertActiveDriver(prisma, input.driverId)
  return prisma.$transaction(async (tx) => {
    await lockRows(tx, 'shipments', input.shipmentIds)
    const shipments = await tx.shipment.findMany({ where: { id: { in: input.shipmentIds } }, include: { delivery: { select: { id: true } } } })
    if (shipments.length !== new Set(input.shipmentIds).size) {
      throw new AppError('SHIPMENT_NOT_FOUND', 'One or more shipments not found.', 404)
    }
    const updated = []
    for (const s of shipments) {
      if (s.delivery) {
        throw new AppError('SHIPMENT_ALREADY_ARRIVED', `Shipment ${s.shipmentNumber} has arrived: plan its driver on the delivery instead.`, 422)
      }
      if (s.archivedAt) throw new AppError('SHIPMENT_ARCHIVED', `Shipment ${s.shipmentNumber} is archived.`, 422)
      const row = await tx.shipment.update({ where: { id: s.id }, data: { plannedDriverId: input.driverId, ...(input.plannedDeliveryDate !== undefined ? { plannedDeliveryDate: input.plannedDeliveryDate ? new Date(`${input.plannedDeliveryDate}T12:00:00.000Z`) : null } : {}) } })
      updated.push(row)
      await writeAudit(tx, {
        userId: input.userId,
        action: 'ASSIGNMENT',
        entityType: 'Shipment',
        entityId: s.id,
        beforeJson: { plannedDriverId: s.plannedDriverId, plannedDeliveryDate: s.plannedDeliveryDate },
        afterJson: { plannedDriverId: row.plannedDriverId, plannedDeliveryDate: row.plannedDeliveryDate, reason: input.reason?.trim() || null },
      })
    }
    return updated
  })
}

export async function updateDeliveryStatus(
  prisma: PrismaClient,
  deliveryId: string,
  input: {
    status: 'READY' | 'ASSIGNED' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED' | 'DELAYED' | 'RESCHEDULED' | 'CANCELLED' | 'RETURNED'
    /** Why (required for Failed, Delayed, Rescheduled, Cancelled, Returned). */
    reason?: string
    /** Old name of `reason`, kept so existing callers keep working. */
    failureReason?: string
    /** The new planned day (YYYY-MM-DD), required for Rescheduled. */
    rescheduledFor?: string
    userId: string
    driverId?: string | null
    customerOverride?: CustomerOverride
  },
) {
  return financialTransaction(prisma, async (tx) => {
    const batches = input.status === 'READY' || input.status === 'CANCELLED' ? await lockPreparedBatchesOf(tx, [deliveryId]) : []
    await lockRow(tx, 'deliveries', deliveryId)
    const delivery = await tx.delivery.findUnique({ where: { id: deliveryId } })
    if (!delivery) throw new AppError('DELIVERY_NOT_FOUND', 'Delivery not found.', 404)

    if (input.driverId && delivery.driverId !== input.driverId) {
      throw new AppError('DELIVERY_DRIVER_MISMATCH', 'Delivery is not assigned to this driver.', 403)
    }

    if (input.status === 'ASSIGNED' && delivery.deliveryStatus !== 'ASSIGNED') {
      throw new AppError('USE_ASSIGN_DRIVER', 'To give a delivery to a driver, use Assign Driver.', 422)
    }
    const reason = (input.reason ?? input.failureReason)?.trim()
    assertDeliveryTransition(delivery.deliveryStatus, input.status, reason)
    let rescheduledFor: Date | undefined
    if (input.status === 'RESCHEDULED') {
      if (!input.rescheduledFor || !/^\d{4}-\d{2}-\d{2}$/.test(input.rescheduledFor) || Number.isNaN(Date.parse(input.rescheduledFor))) {
        throw new AppError('RESCHEDULE_DATE_REQUIRED', 'Choose the new delivery date.', 422)
      }
      if (input.rescheduledFor < startOfBusinessDayIso()) {
        throw new AppError('RESCHEDULE_DATE_IN_PAST', 'The new delivery date cannot be in the past.', 422)
      }
      rescheduledFor = new Date(`${input.rescheduledFor}T12:00:00.000Z`)
    }
    if ((input.status === 'OUT_FOR_DELIVERY' || input.status === 'ASSIGNED') && delivery.deliveryStatus !== input.status) {
      await assertLoadReadyForDelivery(tx, delivery)
    }
    if (input.status === 'OUT_FOR_DELIVERY' && delivery.deliveryStatus !== 'OUT_FOR_DELIVERY') {
      await enforceReleaseRule(tx, prisma, { delivery, userId: input.userId, override: input.customerOverride })
      // Depot handover (3 Dec 2026): on a load the depot verifies, the goods must be with this driver first.
      await assertGoodsWithDriver(tx, delivery)
    }
    // A driver cannot close a delivery while the collection the office required is still outstanding.
    if (input.status === 'DELIVERED' && input.driverId) await assertCollectedForDelivery(tx, delivery.id)

    const now = new Date()
    // Plain column values (not a relation disconnect) so the status and the driver change in ONE statement and
    // the database rule "Ready has no driver, Assigned has one" is never seen half-way.
    const data: Prisma.DeliveryUncheckedUpdateInput = { deliveryStatus: input.status }
    // Back to Ready: the goods are back at the depot (no driver holds them any more).
    if (input.status === 'READY') { data.goodsHandedOverAt = null; data.goodsHandedOverById = null; data.goodsHandedOverDriverId = null }
    if (input.status === 'OUT_FOR_DELIVERY') data.outForDeliveryAt = now
    if (input.status === 'DELIVERED') data.deliveredAt = now
    if (input.status === 'FAILED') {
      data.failedAt = now
      data.failureReason = reason
    }
    if (input.status === 'DELAYED' || input.status === 'RESCHEDULED' || input.status === 'CANCELLED' || input.status === 'RETURNED') {
      data.exceptionReason = reason
      data.exceptionAt = now
      if (input.status === 'RESCHEDULED') data.rescheduledFor = rescheduledFor
    }
    if (input.status === 'READY') {
      data.driverId = null
      data.assignedAt = null
      data.outForDeliveryAt = null
      data.exceptionReason = null
      data.exceptionAt = null
      data.rescheduledFor = null
    }

    if (input.status === 'READY') await closeHandover(tx, delivery, input.userId)
    await leavePreparedBatches(tx, [deliveryId], batches)
    const updated = await tx.delivery.update({ where: { id: deliveryId }, data })

    if (input.status !== 'DELIVERED') {
      await syncShipmentWithDelivery(tx, delivery.shipmentId, input.status)
    }

    if (input.status === 'DELIVERED') {
      await tx.shipment.update({
        where: { id: delivery.shipmentId },
        data: { status: 'DELIVERED' },
      })
      await postDriverEarningIfNeeded(tx, prisma, updated, input.userId)
    }

    await writeAudit(tx, {
      userId: input.userId,
      action: 'STATUS_CHANGE',
      entityType: 'Delivery',
      entityId: deliveryId,
      beforeJson: { deliveryStatus: delivery.deliveryStatus },
      afterJson: { deliveryStatus: updated.deliveryStatus, reason, rescheduledFor: input.rescheduledFor },
    })

    // A cancelled or returned delivery takes no money: credit given to it moves to the customer's other charges.
    if (['CANCELLED', 'RETURNED', 'READY'].includes(input.status) || ['CANCELLED', 'RETURNED'].includes(delivery.deliveryStatus)) {
      await refreshDeliveryPaymentStatuses(tx, [delivery.customerId])
    }

    return updated
  })
}

export async function setDeliveryDriverEarning(
  prisma: PrismaClient,
  deliveryId: string,
  input: { amount: string; userId: string },
) {
  const delivery = await prisma.delivery.findUnique({ where: { id: deliveryId } })
  if (!delivery) throw new AppError('DELIVERY_NOT_FOUND', 'Delivery not found.', 404)
  if (delivery.driverEarningExpenseId) {
    throw new AppError('DRIVER_EARNING_LOCKED', 'Driver earning already posted for this delivery.', 409)
  }
  const amount = money(input.amount)
  if (amount.lt(0)) throw new AppError('INVALID_AMOUNT', 'Amount must be zero or greater.', 400)
  return prisma.delivery.update({
    where: { id: deliveryId },
    data: { driverEarningAmount: amount.toString() },
  })
}
