import type { Prisma, PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { lockRow } from '../finance/concurrency.js'

type Db = Prisma.TransactionClient | PrismaClient

/**
 * Driver suggestions for a set of deliveries (assist only; staff always choose). Uses only facts in the system:
 * the driver's configured service areas, how many deliveries he already has in the same area(s), his total open
 * workload, and whether he is active. No distances or availability are invented.
 */
export async function recommendDrivers(db: Db, deliveryIds: string[], shipmentIds: string[] = []) {
  // Before arrival there is no delivery yet: the customer's own area is used.
  const notArrived = shipmentIds.length ? await db.shipment.findMany({ where: { id: { in: shipmentIds } }, select: { id: true, plannedDriverId: true, customer: { select: { areaId: true, area: { select: { name: true } } } } } }) : []
  const deliveries = [
    ...await db.delivery.findMany({ where: { id: { in: deliveryIds } }, select: { id: true, areaId: true, plannedDriverId: true, area: { select: { name: true } } } }),
    ...notArrived.map((s) => ({ id: s.id, plannedDriverId: s.plannedDriverId, areaId: s.customer.areaId, area: s.customer.area })),
  ]
  const areaIds = [...new Set(deliveries.map((d) => d.areaId).filter((x): x is string => Boolean(x)))]
  const drivers = await db.driver.findMany({
    where: { status: 'ACTIVE' },
    select: { id: true, name: true, phone: true, areas: { select: { areaId: true, area: { select: { name: true } } } } },
    orderBy: { name: 'asc' },
  })
  const open = await db.delivery.groupBy({ by: ['driverId', 'areaId'], where: { driverId: { not: null }, deliveryStatus: { in: ['ASSIGNED', 'OUT_FOR_DELIVERY', 'DELAYED', 'RESCHEDULED'] } }, _count: { _all: true } })
  const planned = deliveries.map((d) => d.plannedDriverId).filter(Boolean)
  const rows = drivers.map((drv) => {
    const serves = drv.areas.filter((a) => areaIds.includes(a.areaId)).map((a) => a.area.name)
    const nearby = open.filter((o) => o.driverId === drv.id && o.areaId && areaIds.includes(o.areaId)).reduce((t, o) => t + o._count._all, 0)
    const workload = open.filter((o) => o.driverId === drv.id).reduce((t, o) => t + o._count._all, 0)
    const isPlanned = planned.includes(drv.id)
    const score = (isPlanned ? 100 : 0) + serves.length * 20 + nearby * 5 - workload * 2
    const reasons: string[] = []
    if (isPlanned) reasons.push('already planned for these deliveries')
    if (serves.length) reasons.push(`serves ${serves.join(', ')}`)
    if (nearby) reasons.push(`${nearby} delivery(ies) already in the same area`)
    reasons.push(`${workload} open delivery(ies) in total`)
    return { driver: { id: drv.id, name: drv.name, phone: drv.phone }, score, servesArea: serves.length > 0, nearby, workload, planned: isPlanned, reasons }
  })
  rows.sort((a, b) => b.score - a.score || a.workload - b.workload || a.driver.name.localeCompare(b.driver.name))
  return { areas: [...new Set(deliveries.map((d) => d.area?.name).filter(Boolean))], drivers: rows }
}

/**
 * The company's own cargo reference for a load (carrier name, AWB / CMR / B/L / truck plate), editable until the load is
 * closed, and the actual arrival details (date and location), editable once the load arrived. Audited.
 */
export async function updateTransportDetails(
  prisma: PrismaClient,
  input: { loadId: string; carrierName?: string | null; transportReference?: string | null; arrivalLocation?: string | null; actualArrivalDate?: string | null; actorId: string },
) {
  return prisma.$transaction(async (tx) => {
    await lockRow(tx, 'loads', input.loadId)
    const load = await tx.load.findUnique({ where: { id: input.loadId } })
    if (!load) throw new AppError('LOAD_NOT_FOUND', 'Load not found.', 404)
    if (load.status === 'CLOSED') throw new AppError('LOAD_CLOSED', 'Closed loads cannot be edited.', 409)
    const data: Prisma.LoadUpdateInput = {}
    if (input.carrierName !== undefined) data.carrierName = input.carrierName?.trim() || null
    if (input.transportReference !== undefined) data.transportReference = input.transportReference?.trim() || null
    if (input.arrivalLocation !== undefined || input.actualArrivalDate !== undefined) {
      if (!load.arrivalProcessedAt) throw new AppError('LOAD_NOT_ARRIVED', 'Arrival details are recorded when the load arrives (Check in arrival).', 422)
      if (input.arrivalLocation !== undefined) data.arrivalLocation = input.arrivalLocation?.trim() || null
      if (input.actualArrivalDate) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(input.actualArrivalDate)) throw new AppError('INVALID_DATE', 'Choose the arrival date.', 422)
        if (input.actualArrivalDate > new Date().toISOString().slice(0, 10)) throw new AppError('FUTURE_DATE', 'The arrival date cannot be in the future.', 422)
        data.actualArrivalDate = new Date(`${input.actualArrivalDate}T00:00:00.000Z`)
      }
    }
    if (Object.keys(data).length === 0) throw new AppError('VALIDATION_ERROR', 'Nothing to change.', 400)
    const row = await tx.load.update({ where: { id: load.id }, data })
    await writeAudit(tx, { userId: input.actorId, action: 'UPDATE', entityType: 'Load', entityId: load.id, beforeJson: { carrierName: load.carrierName, transportReference: load.transportReference, arrivalLocation: load.arrivalLocation, actualArrivalDate: load.actualArrivalDate }, afterJson: { carrierName: row.carrierName, transportReference: row.transportReference, arrivalLocation: row.arrivalLocation, actualArrivalDate: row.actualArrivalDate } })
    return row
  })
}
