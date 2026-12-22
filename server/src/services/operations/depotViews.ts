import type { Prisma, PrismaClient } from '@prisma/client'
import type { Permission } from '../../auth/permissions.js'
import { businessDate, dbDateFromDay } from '../../utils/businessDay.js'
import { collectionViews, type CollectionView } from '../finance/collectionPlan.js'
import { DELIVERY_QUEUES, lateDeliveries } from '../workspace/workQueues.js'
import { cartonRange, cartonSource, cartonsHere, depotInUse, getDepotLoad } from './depotService.js'
import { searchCustomerIds } from '../master/customerSearch.js'
import { getAccountBalancesBatch } from '../finance/accountBalance.js'
import { d as dec, weight } from '../../utils/decimal.js'

/** Read-only depot screens: driver board, customers, returned goods, today's work, and who did what. The only ledger figure is the customer's balance (owner request, 22 Dec 2026). */

type CollectionRule = 'REQUIRED' | 'PARTIAL' | 'WAIVED_NOW' | 'NOTHING_DUE'

/** The one amount the driver asks for, and whether it is required, partial or waived for now. */
function collectionFor(view: CollectionView | undefined, currency: string) {
  const amount = view?.toCollectNow ?? '0.00'
  const rule: CollectionRule = view?.instruction === 'NONE_ON_ACCOUNT' ? 'WAIVED_NOW' : Number(amount) <= 0 ? 'NOTHING_DUE' : view?.partialAllowed ? 'PARTIAL' : 'REQUIRED'
  return { amount, currency, rule }
}

const customerSelect = { id: true, code: true, name: true, phone: true, secondaryPhone: true, address: true, city: true, locationNotes: true, area: { select: { name: true } } } as const

export type CustomerBalance = { currency: string; balance: string }
/** What each customer owes (positive) or has in credit (negative), per currency. A settled account is left out. */
async function customerBalances(db: PrismaClient, customerIds: string[]): Promise<Record<string, CustomerBalance[]>> {
  const ids = [...new Set(customerIds)]
  if (!ids.length) return {}
  const accounts = await db.account.findMany({ where: { type: 'CUSTOMER', customerId: { in: ids } }, select: { id: true, customerId: true, currency: { select: { code: true } } }, orderBy: { createdAt: 'asc' } })
  const rows = await getAccountBalancesBatch(db, accounts.map((a) => a.id))
  const out: Record<string, CustomerBalance[]> = Object.fromEntries(ids.map((id) => [id, []]))
  for (const a of accounts) {
    const balance = rows.get(a.id)?.balance ?? '0.00'
    if (Number(balance) !== 0) out[a.customerId!].push({ currency: a.currency.code, balance })
  }
  return out
}

const deliverySelect = {
  id: true, deliveryNumber: true, deliveryStatus: true, driverId: true, plannedDriverId: true, plannedDeliveryDate: true, rescheduledFor: true, goodsHandedOverAt: true, goodsHandedOverDriverId: true,
  deliveryAddressSnapshot: true, customerPhoneSnapshot: true, loadId: true, failureReason: true, exceptionReason: true,
  area: { select: { name: true } },
  currency: { select: { code: true } },
  load: { select: { id: true, loadNumber: true, status: true } },
  customer: { select: customerSelect },
  driver: { select: { id: true, name: true } },
  shipment: {
    select: {
      id: true, shipmentNumber: true, packageBagNumber: true, description: true, weightKg: true, ...cartonSource,
      depotCheck: { select: { status: true, receivedParcels: true, receivedCartons: true, damagedParcels: true, checkedAt: true } },
    },
  },
  batchLines: {
    orderBy: { batch: { preparedAt: 'desc' } },
    select: { cartons: true, returnedAt: true, returnCondition: true, returnCartons: true, batch: { select: { id: true, batchNumber: true, status: true, handedOverAt: true } } },
  },
} satisfies Prisma.DeliverySelect
type DeliveryRow = Prisma.DeliveryGetPayload<{ select: typeof deliverySelect }>

const lastReturn = (d: Pick<DeliveryRow, 'batchLines'>) =>
  d.batchLines.filter((l) => l.returnedAt).sort((a, b) => b.returnedAt!.getTime() - a.returnedAt!.getTime())[0]

/** Why the goods cannot leave now (the same rules the handover enforces), or null when they are ready. */
function notReady(d: DeliveryRow, issue: { issueNumber: string; kind: string } | undefined): string | null {
  const check = d.shipment.depotCheck
  if (!check) return 'Not counted at the depot yet'
  const back = lastReturn(d)
  if (back && !back.returnCondition) return 'Came back: record the condition first'
  if (cartonsHere(check, back) <= 0) return 'Goods missing at the depot'
  if (issue) return `${issue.kind === 'MISSING' ? 'Missing' : issue.kind === 'DAMAGED' ? 'Damaged' : 'Wrong'} goods: ${issue.issueNumber} waits for the supervisor`
  return null
}

async function shapeDeliveries(db: PrismaClient, rows: DeliveryRow[]) {
  const [views, issues] = await Promise.all([
    collectionViews(db, rows.map((r) => r.id)),
    db.depotIssue.findMany({ where: { status: { not: 'RESOLVED' }, shipmentId: { in: rows.map((r) => r.shipment.id) } }, select: { shipmentId: true, issueNumber: true, kind: true } }),
  ])
  return rows.map((row) => {
    const { batchLines, shipment: { receiving, ...shipment }, currency, ...d } = row
    const back = lastReturn(row)
    const out = d.goodsHandedOverAt ? batchLines.find((l) => l.batch.status === 'HANDED_OVER' && !l.returnedAt) : undefined
    const prepared = batchLines.find((l) => l.batch.status === 'PREPARED')
    return {
      ...d,
      shipment: { ...shipment, cartons: cartonRange({ ...shipment, receiving }) },
      cartonsAtDepot: d.goodsHandedOverAt || !shipment.depotCheck ? 0 : cartonsHere(shipment.depotCheck, back),
      /** How many cartons went out last time (what must come back on a return). */
      cartonsSent: (out ?? back)?.cartons.length || shipment.parcels,
      handedOver: d.goodsHandedOverAt ? { batchNumber: out?.batch.batchNumber ?? null, cartons: out?.cartons ?? [] } : null,
      preparedIn: prepared ? { id: prepared.batch.id, batchNumber: prepared.batch.batchNumber } : null,
      notReady: d.goodsHandedOverAt ? null : notReady(row, issues.find((i) => i.shipmentId === shipment.id)),
      collection: collectionFor(views.get(d.id), currency.code),
    }
  })
}

/** Every active driver (and any other who still has goods or work): assigned deliveries, goods still with them, and what is planned before arrival. */
export async function depotDriverBoard(db: PrismaClient) {
  const noDriver = { AND: [DELIVERY_QUEUES['no-driver'], { deliveryStatus: 'READY' as const, driverId: null, plannedDriverId: null, goodsHandedOverDriverId: null }] }
  const [drivers, rows, plannedShipments, batches, waitingRows, waitingTotal] = await Promise.all([
    db.driver.findMany({ select: { id: true, name: true, phone: true, status: true, areas: { select: { area: { select: { name: true } } } } }, orderBy: { name: 'asc' } }),
    db.delivery.findMany({
      where: {
        OR: [
          { deliveryStatus: { in: ['READY', 'ASSIGNED', 'DELAYED', 'RESCHEDULED', 'OUT_FOR_DELIVERY'] }, OR: [{ driverId: { not: null } }, { plannedDriverId: { not: null } }] },
          { deliveryStatus: { in: ['FAILED', 'RETURNED', 'CANCELLED'] }, goodsHandedOverAt: { not: null } },
        ],
      },
      select: deliverySelect, orderBy: [{ deliveryNumber: 'asc' }],
    }),
    db.shipment.findMany({
      where: { plannedDriverId: { not: null }, delivery: { is: null }, archivedAt: null },
      select: { id: true, shipmentNumber: true, weightKg: true, plannedDriverId: true, plannedDeliveryDate: true, ...cartonSource, customer: { select: customerSelect }, load: { select: { id: true, loadNumber: true, status: true, estimatedArrivalDate: true } } },
      orderBy: { shipmentNumber: 'asc' },
    }),
    db.depotBatch.findMany({ where: { status: 'PREPARED' }, orderBy: { preparedAt: 'asc' }, select: { id: true, batchNumber: true, driverId: true, note: true, preparedAt: true, preparedById: true, lines: { select: { deliveryId: true } } } }),
    // The newest ones only, so the page stays fast; the Deliveries tab lists them all.
    db.delivery.findMany({ where: noDriver, select: deliverySelect, orderBy: [{ createdAt: 'desc' }], take: 200 }),
    db.delivery.count({ where: noDriver }),
  ])
  const [deliveries, waiting, names, balances] = await Promise.all([
    shapeDeliveries(db, rows), shapeDeliveries(db, waitingRows), userNames(db, batches.map((b) => b.preparedById)),
    customerBalances(db, [...rows, ...waitingRows, ...plannedShipments].map((r) => r.customer.id)),
  ])
  const data = drivers.map(({ areas, ...driver }) => ({
    driver: { ...driver, areas: areas.map((a) => a.area.name) },
    assigned: deliveries.filter((d) => (d.goodsHandedOverDriverId ?? d.driverId) === driver.id),
    planned: deliveries.filter((d) => !d.driverId && !d.goodsHandedOverDriverId && d.plannedDriverId === driver.id),
    beforeArrival: plannedShipments.filter((s) => s.plannedDriverId === driver.id).map(({ receiving, ...s }) => ({ ...s, cartons: cartonRange({ ...s, receiving }) })),
    batches: batches.filter((b) => b.driverId === driver.id).map(({ lines, preparedById, ...b }) => ({ ...b, preparedBy: names.get(preparedById ?? '') ?? null, deliveryIds: lines.map((l) => l.deliveryId) })),
  })).filter((r) => r.driver.status === 'ACTIVE' || r.assigned.length || r.planned.length || r.beforeArrival.length)
  return { data, waiting, waitingTotal, balances }
}

/** For the driver's own job list: which cartons are with him, or wait for him at the depot. */
export async function driverGoods(db: PrismaClient, deliveryIds: string[]) {
  const rows = await db.delivery.findMany({
    where: { id: { in: deliveryIds } },
    select: {
      id: true, loadId: true, driverId: true, goodsHandedOverAt: true, goodsHandedOverDriverId: true, shipment: { select: { ...cartonSource, depotCheck: { select: { receivedParcels: true, checkedAt: true } } } },
      batchLines: { where: { batch: { status: 'HANDED_OVER' } }, orderBy: { batch: { handedOverAt: 'desc' } }, take: 1, select: { cartons: true, returnedAt: true, returnCartons: true } },
    },
  })
  const loadIds = [...new Set(rows.map((r) => r.loadId))]
  const viaDepot = new Map(await Promise.all(loadIds.map(async (id) => [id, await depotInUse(db, id)] as const)))
  return new Map(rows.map((r) => {
    const withDriver = Boolean(r.goodsHandedOverAt && r.goodsHandedOverDriverId === r.driverId)
    const { from, to } = cartonRange(r.shipment)
    const last = r.batchLines[0]
    const handed = withDriver && last && !last.returnedAt ? last.cartons : []
    const cartons = handed.length ? handed : Array.from({ length: to - from + 1 }, (_, i) => from + i)
    const check = r.shipment.depotCheck
    // Some cartons missing: how many wait for him is known, their numbers only at the handover.
    return [r.id, { withDriver, pickUpAtDepot: !withDriver && Boolean(viaDepot.get(r.loadId)), count: withDriver || !check ? cartons.length : cartonsHere(check, last?.returnedAt ? last : null), cartons }]
  }))
}

/**
 * Customers with goods on the way, at the depot or with a driver, each one once with all their goods, total weight and
 * balance. A search also finds goods already delivered. With `customerId`: that one customer (the carton checklist).
 */
export async function depotCustomers(db: PrismaClient, q: string, customerId?: string) {
  const ci = { contains: q, mode: 'insensitive' as const }
  const sent = { archivedAt: null, load: { is: { status: { notIn: ['PREPARING', 'LOADING'] } } } } satisfies Prisma.ShipmentWhereInput
  const waiting = { status: { not: 'DELIVERED' } } satisfies Prisma.ShipmentWhereInput
  const match: Prisma.ShipmentWhereInput = customerId ? { customerId, ...waiting }
    : q ? { OR: [{ shipmentNumber: ci }, { packageBagNumber: ci }, { customerId: { in: await searchCustomerIds(db, q) } }] } : waiting
  // First who, then all of their goods: the cartons, weight and count of a customer are never cut by the row limit.
  const found = await db.shipment.findMany({ where: { AND: [sent, match] }, orderBy: { createdAt: 'desc' }, take: 200, select: { customerId: true } })
  const shipments = await db.shipment.findMany({
    where: { AND: [sent, { customerId: { in: [...new Set(found.map((s) => s.customerId))] } }, { OR: [waiting, match] }] },
    orderBy: [{ createdAt: 'desc' }], take: 2000,
    select: {
      id: true, shipmentNumber: true, status: true, packageBagNumber: true, description: true, pieces: true, weightKg: true, ...cartonSource,
      goodsType: { select: { name: true } }, customer: { select: customerSelect }, plannedDriver: { select: { id: true, name: true } },
      load: { select: { id: true, loadNumber: true, method: true, status: true, estimatedArrivalDate: true, arrivalProcessedAt: true, verifiedAt: true } },
      depotCheck: { select: { status: true, receivedParcels: true, receivedCartons: true, damagedParcels: true, note: true, checkedAt: true } },
      delivery: { select: { id: true, deliveryNumber: true, deliveryStatus: true, goodsHandedOverAt: true, currency: { select: { code: true } }, driver: { select: { id: true, name: true } }, plannedDriver: { select: { id: true, name: true } } } },
    },
  })
  const [views, balances] = await Promise.all([
    collectionViews(db, shipments.flatMap((s) => (s.delivery ? [s.delivery.id] : []))),
    customerBalances(db, shipments.map((s) => s.customer.id)),
  ])
  const shaped = shipments.map(({ customer, receiving, delivery, ...s }) => ({
    customer,
    shipment: {
      ...s, cartons: cartonRange({ ...s, receiving }),
      delivery: delivery ? { ...delivery, collection: collectionFor(views.get(delivery.id), delivery.currency.code) } : null,
    },
  }))
  const out = new Map<string, { customer: (typeof shaped)[number]['customer']; parcels: number; kg: ReturnType<typeof dec>; shipments: Array<(typeof shaped)[number]['shipment']> }>()
  for (const { customer, shipment } of shaped) {
    const row = out.get(customer.id) ?? { customer, parcels: 0, kg: dec(0), shipments: [] }
    row.parcels += shipment.parcels
    row.kg = row.kg.plus(shipment.weightKg.toString())
    row.shipments.push(shipment)
    out.set(customer.id, row)
  }
  return {
    data: [...out.values()].map(({ kg, ...r }) => ({ ...r, weightKg: weight(kg).toFixed(3), balances: balances[r.customer.id] ?? [] })).sort((a, b) => a.customer.name.localeCompare(b.customer.name)),
    truncated: found.length === 200,
  }
}

/** Goods still with the driver after the delivery ended without success, and goods back without a recorded condition. */
const TO_TAKE_BACK = { goodsHandedOverAt: { not: null }, deliveryStatus: { in: ['FAILED', 'RETURNED', 'CANCELLED'] } } satisfies Prisma.DeliveryWhereInput
/** A driver is assigned and the goods are still at the depot. */
const TO_HAND_OVER = { deliveryStatus: { in: ['ASSIGNED', 'DELAYED', 'RESCHEDULED'] }, driverId: { not: null }, goodsHandedOverAt: null, OR: [{ load: { is: { depotHandoverRequired: true } } }, { shipment: { depotCheck: { isNot: null } } }] } satisfies Prisma.DeliveryWhereInput
const TO_CHECK = { batchLines: { some: { returnedAt: { not: null }, returnCondition: null } } } satisfies Prisma.DeliveryWhereInput

/** Goods the depot must take back or check, and the returns recorded in the last 30 days. */
export async function depotReturns(db: PrismaClient) {
  const [waiting, done] = await Promise.all([
    db.delivery.findMany({ where: { OR: [TO_TAKE_BACK, TO_CHECK] }, select: deliverySelect, orderBy: { updatedAt: 'desc' } }),
    db.depotBatchLine.findMany({
      where: { returnCondition: { not: null }, returnedAt: { gte: new Date(Date.now() - 30 * 86400000) } }, orderBy: { returnedAt: 'desc' }, take: 100,
      select: {
        id: true, cartons: true, returnedAt: true, returnedById: true, returnCondition: true, returnCartons: true, returnNote: true,
        batch: { select: { batchNumber: true, driver: { select: { id: true, name: true } } } },
        delivery: { select: { id: true, deliveryNumber: true, customer: { select: { id: true, code: true, name: true } }, shipment: { select: { id: true, shipmentNumber: true, parcels: true } } } },
      },
    }),
  ])
  const names = await userNames(db, done.map((l) => l.returnedById))
  return { waiting: await shapeDeliveries(db, waiting), done: done.map(({ returnedById, ...l }) => ({ ...l, returnedBy: names.get(returnedById ?? '') ?? null })) }
}

/** Handovers of the last 30 days: which cartons left with whom, and who handed them over. */
export async function depotHandovers(db: PrismaClient) {
  const rows = await db.depotBatch.findMany({
    where: { status: 'HANDED_OVER', handedOverAt: { gte: new Date(Date.now() - 30 * 86400000) } }, orderBy: { handedOverAt: 'desc' }, take: 100,
    select: {
      id: true, batchNumber: true, note: true, preparedById: true, handedOverById: true, handedOverAt: true, driver: { select: { id: true, name: true } },
      lines: { select: { id: true, cartons: true, returnedAt: true, delivery: { select: { id: true, deliveryNumber: true, customer: { select: { id: true, code: true, name: true } }, shipment: { select: { id: true, shipmentNumber: true } } } } } },
    },
  })
  const names = await userNames(db, rows.flatMap((r) => [r.preparedById, r.handedOverById]))
  return rows.map(({ preparedById, handedOverById, ...r }) => ({ ...r, preparedBy: names.get(preparedById ?? '') ?? null, handedOverBy: names.get(handedOverById ?? '') ?? null }))
}

async function userNames(db: PrismaClient, ids: Array<string | null>) {
  const wanted = [...new Set(ids.filter((x): x is string => Boolean(x)))]
  return new Map((wanted.length ? await db.user.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]))
}

/** The load with the names of who counted, reported, resolved and verified, and its history (from the audit log). */
export async function depotLoadDetail(db: PrismaClient, loadId: string) {
  const load = await getDepotLoad(db, loadId)
  const shipmentOf = new Map(load.shipments.map((s) => [s.id, s]))
  const who = (s: { customer: { name: string; code: string } }) => `${s.customer.name} (${s.customer.code})`
  const checks = new Map(load.shipments.flatMap((s) => (s.depotCheck ? [[s.depotCheck.id, `${who(s)}, ${s.shipmentNumber}`] as const] : [])))
  const issues = new Map(load.depotIssues.map((i) => [i.id, i]))
  const deliveries = new Map(load.shipments.flatMap((s) => (s.delivery ? [[s.delivery.id, `${who(s)}, ${s.delivery.deliveryNumber ?? s.shipmentNumber}`] as const] : [])))
  const [audit, names] = await Promise.all([
    db.auditLog.findMany({
      where: {
        OR: [
          { entityType: 'Load', entityId: loadId },
          { entityType: 'DepotCheck', entityId: { in: [...checks.keys()] } },
          { entityType: 'DepotIssue', entityId: { in: [...issues.keys()] } },
          { entityType: 'Delivery', action: 'HANDOVER', entityId: { in: [...deliveries.keys()] } },
        ],
      },
      orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, entityType: true, entityId: true, action: true, afterJson: true, createdAt: true, user: { select: { name: true } } },
    }),
    userNames(db, [load.verifiedById, ...load.shipments.map((s) => s.depotCheck?.checkedById ?? null), ...load.depotIssues.flatMap((i) => [i.reportedById, i.resolvedById])]),
  ])
  const history = audit.flatMap((a) => {
    const j = (a.afterJson && typeof a.afterJson === 'object' && !Array.isArray(a.afterJson) ? a.afterJson : {}) as Record<string, unknown>
    let text = ''
    if (a.entityType === 'DepotCheck') text = `Counted ${checks.get(a.entityId)}: ${j.received} of ${j.expected} carton(s)${Number(j.damaged) ? `, ${j.damaged} damaged` : ''}`
    else if (a.entityType === 'DepotIssue') text = `${issues.get(a.entityId)?.issueNumber} ${a.action === 'CREATE' ? 'reported' : j.status === 'RESOLVED' ? `resolved: ${j.resolution}` : 'sent to the supervisor'}`
    else if (a.entityType === 'Delivery') {
      text = j.goodsBackAtDepot
        ? `${deliveries.get(a.entityId)} back at the depot${j.condition ? ` (${String(j.condition).toLowerCase()})` : ''}`
        : `${deliveries.get(a.entityId)} handed to the driver${Array.isArray(j.cartons) ? `, ${j.cartons.length} carton(s)` : ''}`
    }
    else if (a.action === 'ASSIGNMENT') text = j.depotAssignee ? `Given to ${j.depotAssignee} to receive and count` : 'Task taken back'
    else if (j.verified === true) text = 'Verification completed'
    else if (j.verified === false) text = `Verification reopened: ${j.reason}`
    else if (typeof j.status === 'string') text = `Load status: ${j.status.toLowerCase().replace(/_/g, ' ')}`
    return text ? [{ id: a.id, at: a.createdAt, by: a.user?.name ?? null, text }] : []
  })
  return {
    ...load,
    balances: await customerBalances(db, load.shipments.map((s) => s.customer.id)),
    verifiedBy: names.get(load.verifiedById ?? '') ?? null,
    shipments: load.shipments.map((s) => ({ ...s, depotCheck: s.depotCheck ? { ...s.depotCheck, checkedBy: names.get(s.depotCheck.checkedById) ?? null } : null })),
    depotIssues: load.depotIssues.map((i) => ({ ...i, shipmentNumber: shipmentOf.get(i.shipmentId ?? '')?.shipmentNumber ?? null, customer: shipmentOf.get(i.shipmentId ?? '')?.customer ?? null, reportedBy: names.get(i.reportedById) ?? null, resolvedBy: names.get(i.resolvedById ?? '') ?? null })),
    history,
  }
}

type Alert = { level: 'danger' | 'warning'; text: string }
export type DepotTask = { key: string; label: string; hint: string; count: number; tone: 'todo' | 'problem' | 'waiting'; to: string; alert?: Alert | false; customers?: Array<{ id: string; name: string; code: string }> }

/** The first customers behind each delivery task, so the Today page says who is waiting, not only how many. */
export async function depotTaskCustomers(db: PrismaClient): Promise<Record<string, NonNullable<DepotTask['customers']>>> {
  const first = async (where: Prisma.DeliveryWhereInput) =>
    (await db.delivery.findMany({ where, distinct: ['customerId'], orderBy: { createdAt: 'asc' }, take: 4, select: { customer: { select: { id: true, name: true, code: true } } } })).map((d) => d.customer)
  const [toHandOver, returns, late, failed, noDriver, batches] = await Promise.all([
    first(TO_HAND_OVER), first({ OR: [TO_TAKE_BACK, TO_CHECK] }), first(lateDeliveries()), first(DELIVERY_QUEUES.failed), first(DELIVERY_QUEUES['no-driver']),
    first({ batchLines: { some: { batch: { status: 'PREPARED' } } } }),
  ])
  return { 'to-hand-over': toHandOver, returns, late, failed, 'no-driver': noDriver, batches }
}

/** Today's depot work, counted live. The bell uses the same counts, so an alert always matches what the page shows. */
export async function depotTasks(db: PrismaClient, permissions: readonly Permission[], userId?: string): Promise<DepotTask[]> {
  const supervisor = permissions.includes('depot:resolve')
  const today = dbDateFromDay(businessDate(new Date()))
  const notVerified = { arrivalProcessedAt: { not: null }, verifiedAt: null, status: { in: ['ARRIVED', 'UNLOADING', 'READY_FOR_DELIVERY'] } } satisfies Prisma.LoadWhereInput
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
  const when = (count: number, level: Alert['level'], text: string): Alert | false => count > 0 && { level, text }
  const [mine, overdue, toCheckIn, toVerify, stale, open, escalated, missing, batches, toHandOver, returns, late, failed, noDriver] = await Promise.all([
    userId ? db.load.count({ where: { depotAssigneeId: userId, verifiedAt: null, status: { not: 'CLOSED' } } }) : 0,
    db.load.count({ where: { status: 'ON_THE_WAY', estimatedArrivalDate: { lt: today } } }),
    db.load.count({ where: { status: 'ARRIVED', arrivalProcessedAt: null } }),
    db.load.count({ where: notVerified }),
    // Loads from before the depot rules may never be counted: only loads the depot must handle raise an alert.
    db.load.count({ where: { AND: [notVerified, { arrivalProcessedAt: { lt: new Date(Date.now() - 86400000) } }, { OR: [{ depotHandoverRequired: true }, { depotChecks: { some: {} } }] }] } }),
    db.depotIssue.count({ where: { status: 'OPEN' } }),
    db.depotIssue.count({ where: { status: 'ESCALATED' } }),
    db.depotIssue.count({ where: { status: { not: 'RESOLVED' }, kind: 'MISSING' } }),
    db.depotBatch.count({ where: { status: 'PREPARED' } }),
    db.delivery.count({ where: TO_HAND_OVER }),
    db.delivery.count({ where: { OR: [TO_TAKE_BACK, TO_CHECK] } }),
    db.delivery.count({ where: lateDeliveries() }),
    db.delivery.count({ where: DELIVERY_QUEUES.failed }),
    db.delivery.count({ where: DELIVERY_QUEUES['no-driver'] }),
  ])
  return [
    { key: 'mine', label: 'Loads given to me', hint: 'Receive and count them', count: mine, tone: 'todo', to: '/depot?tab=loads&show=mine', alert: when(mine, 'warning', `${n(mine, 'load is', 'loads are')} given to you to receive and count`) },
    { key: 'overdue', label: 'Loads past their arrival date', hint: 'Expected earlier, still on the way', count: overdue, tone: 'problem', to: '/depot?tab=loads&show=expected', alert: when(overdue, 'warning', `${n(overdue, 'load is', 'loads are')} past the expected arrival date`) },
    { key: 'to-check-in', label: 'Loads to check in', hint: 'Arrived, deliveries not made yet', count: toCheckIn, tone: 'todo', to: '/depot?tab=loads&show=to-count' },
    { key: 'to-verify', label: 'Loads to count and verify', hint: 'Not everything is accounted for', count: toVerify, tone: 'todo', to: '/depot?tab=loads&show=to-count', alert: when(stale, 'warning', `${n(stale, 'load arrived over a day ago and is', 'loads arrived over a day ago and are')} not verified`) },
    { key: 'issues', label: 'Open discrepancies', hint: 'Send them to the supervisor', count: open, tone: 'problem', to: '/depot?tab=loads&show=issues', alert: when(missing, 'danger', `${n(missing, 'report', 'reports')} of missing goods not resolved`) },
    { key: 'escalated', label: 'With the supervisor', hint: supervisor ? 'Waiting for your decision' : 'Waiting for a decision', count: escalated, tone: supervisor ? 'todo' : 'waiting', to: '/depot?tab=loads&show=issues', alert: supervisor && when(escalated, 'danger', `${n(escalated, 'depot discrepancy waits', 'depot discrepancies wait')} for your decision`) },
    { key: 'no-driver', label: 'Deliveries without a driver', hint: 'Load ready, choose a driver', count: noDriver, tone: 'todo', to: '/depot?tab=deliveries&status=no-driver' },
    { key: 'batches', label: 'Batches prepared', hint: 'Waiting for the driver', count: batches, tone: 'todo', to: '/depot?tab=drivers' },
    { key: 'to-hand-over', label: 'Deliveries to hand over', hint: 'Driver assigned, goods still here', count: toHandOver, tone: 'todo', to: '/depot?tab=drivers' },
    { key: 'returns', label: 'Returned goods to receive', hint: 'Record their condition', count: returns, tone: 'problem', to: '/depot?tab=returns', alert: when(returns, 'warning', `${n(returns, 'returned delivery', 'returned deliveries')} to receive at the depot`) },
    { key: 'late', label: 'Late deliveries', hint: 'Delayed or past their planned day', count: late, tone: 'problem', to: '/depot?tab=deliveries&status=late', alert: when(late, 'danger', `${n(late, 'delivery is', 'deliveries are')} late`) },
    { key: 'failed', label: 'Failed deliveries', hint: 'Plan again or take back', count: failed, tone: 'problem', to: '/depot?tab=deliveries&status=failed' },
  ]
}
