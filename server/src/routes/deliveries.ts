import { collectionViews, setCollectionInstruction, type CollectionView } from '../services/finance/collectionPlan.js'
import { driverGoods } from '../services/operations/depotViews.js'
import { recommendDrivers } from '../services/operations/dispatchService.js'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { AppError } from '../utils/errors.js'
import { assertPermissionGranted } from '../auth/permissions.js'
import { parsePagination, parseSearch } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import { customerOverrideFrom } from '../utils/customerOverride.js'
import * as deliveryService from '../services/operations/deliveryService.js'
import { DELIVERY_DISPATCH_ONLY } from '../services/workflow/statusTransitions.js'
import { zMoney } from '../utils/inputRules.js'
import { allocateCustomerCredit, leftAtDoor } from '../services/customer/customerCredit.js'
import { driverScope } from '../utils/driverScope.js'
import { d, money } from '../utils/decimal.js'

/** P0-2: adds the customer's office shipping payment share and what is still to collect at the door. */
async function withOfficeCredit<T extends { id: string; customerId: string; amountDue: unknown; amountCollected: unknown }>(
  prisma: FastifyInstance['prisma'],
  rows: T[],
): Promise<Array<T & { officeCredit: string; depositCredit: string; creditNoteCredit: string; remainingAtDoor: string }>> {
  // Office shipping payments and deposits/customer credit given to each delivery (customerCredit.ts).
  const credit = await allocateCustomerCredit(prisma, rows.map((r) => r.customerId))
  return rows.map((r) => {
    const c = credit.byDelivery.get(r.id)
    return {
      ...r,
      officeCredit: (c?.office ?? money(0)).toFixed(2),
      depositCredit: (c?.deposit ?? money(0)).toFixed(2),
      creditNoteCredit: (c?.credited ?? money(0)).toFixed(2),
      remainingAtDoor: leftAtDoor({ amountDue: String(r.amountDue), amountCollected: String(r.amountCollected) }, c).toFixed(2),
    }
  })
}

/**
 * What the office decided the driver collects (collectionPlan.ts). Finance, Admin and dispatch see the full breakdown;
 * a driver sees ONE amount (and never internal costs: goods value, rates, merchant prices).
 */
async function withCollection<T extends { id: string }>(prisma: FastifyInstance['prisma'], rows: T[]) {
  const views = await collectionViews(prisma, rows.map((r) => r.id))
  return rows.map((r) => ({ ...r, collection: views.get(r.id) ?? null }))
}

type Row = Record<string, any>
function forDriver(r: Row) {
  const c = r.collection as CollectionView | null
  const shippingLeft = money(c?.shippingLeft ?? r.remainingAtDoor ?? '0')
  const closed = ['CANCELLED', 'RETURNED'].includes(r.deliveryStatus)
  const collected = money(c?.collectedTotal ?? r.amountCollected ?? '0')
  // Goods money taken at the door counts as paid too, so the card still adds up after the driver collected it.
  const alreadyPaid = closed ? collected : money(d(String(r.amountDue)).minus(shippingLeft).plus(c?.goodsCollected ?? '0'))
  const withGoods = c?.instruction === 'FULL' || c?.instruction === 'PARTIAL_ALLOWED' || c?.instruction === 'SPECIAL_AMOUNT'
  const total = closed ? alreadyPaid : money(alreadyPaid.plus(withGoods ? c!.fullAmount : shippingLeft))
  const pick = (o: Row | null | undefined, keys: string[]) => (o ? Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]])) : null)
  return {
    ...pick(r, ['id', 'deliveryNumber', 'deliveryStatus', 'paymentStatus', 'driverId', 'plannedDeliveryDate', 'rescheduledFor', 'failureReason', 'exceptionReason', 'notes', 'deliveryAddressSnapshot', 'customerPhoneSnapshot', 'customerNameSnapshot', 'goodsHandedOverAt', 'customerId', 'loadId', 'shipmentId', 'amountDue', 'amountCollected', 'createdAt', 'updatedAt', 'version', 'driverEarningAmount', 'deliveredAt', 'failedAt', 'assignedAt']),
    customer: pick(r.customer, ['id', 'code', 'name', 'phone', 'secondaryPhone', 'address', 'locationNotes']),
    area: pick(r.area, ['id', 'name']),
    currency: pick(r.currency, ['id', 'code', 'symbol']),
    load: pick(r.load, ['id', 'loadNumber', 'status']),
    driver: pick(r.driver, ['id', 'name']),
    shipment: pick(r.shipment, ['id', 'shipmentNumber', 'packageBagNumber', 'parcels', 'pieces', 'weightKg', 'method', 'description', 'status']),
    collections: Array.isArray(r.collections) ? r.collections.map((x: Row) => pick(x, ['id', 'collectionNumber', 'amount', 'paymentMethod', 'collectedAt', 'reversedAt', 'currency'])) : undefined,
    remainingAtDoor: c ? c.toCollectNow : r.remainingAtDoor,
    driverCard: {
      total: total.toFixed(2),
      alreadyPaid: alreadyPaid.toFixed(2),
      toCollect: c?.toCollectNow ?? shippingLeft.toFixed(2),
      /** All money taken from the customer on this delivery. */
      collected: collected.toFixed(2),
      /** The two parts of the money (owner request, 22 Dec 2026). Goods show what is unpaid even when not collected now. */
      shipping: money(r.amountDue).toFixed(2),
      shippingLeft: closed ? '0.00' : shippingLeft.toFixed(2),
      goodsPaid: c?.goodsCollected ?? '0.00',
      goodsLeft: closed ? '0.00' : c?.goodsLeft ?? '0.00',
      goodsAsked: withGoods,
      partialAllowed: c?.partialAllowed ?? false,
      mustCollect: c?.mustCollectBeforeDelivered ?? false,
      instruction: c?.instruction ?? null,
      note: withGoods && money(c!.toCollectNow).isZero() ? null : c?.instruction === 'NONE_ON_ACCOUNT' ? 'Do not collect: the amount stays on the customer account.' : c?.instruction === 'PARTIAL_ALLOWED' ? 'The customer may pay part; collect what they give.' : c?.instruction === 'SPECIAL_AMOUNT' ? 'Collect exactly this amount (approved by the office).' : c?.instruction === 'FULL' ? 'Collect the full amount before handing over.' : null,
    },
  }
}

export async function deliveryRoutes(app: FastifyInstance) {
  // Rule 5 (owner decision 25 Nov 2026): compensation for a cancelled / returned delivery — Admin or Owner, with reason.
  app.post('/:id/driver-compensation', { preHandler: [app.authenticate, requirePermission('deliveries:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ amount: z.string().min(1).max(30), reason: z.string().max(1000) }).parse(request.body)
    const { grantDriverCompensation } = await import('../services/operations/driverEarning.js')
    return serialize(await grantDriverCompensation(app.prisma, { deliveryId: id, ...body, actorId: request.authUser!.id, actorRole: request.authUser!.role }))
  })

  app.get('/', { preHandler: [app.authenticate, requirePermission('deliveries:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    const driverId = driverScope(request) ?? query.driverId

    const unassigned = query.assignment === 'unassigned'
      ? true
      : query.assignment === 'assigned'
        ? false
        : undefined

    const page = await deliveryService.listDeliveries(app.prisma, {
      queue: (request.query as Record<string, string | undefined>).queue,
      ...pagination,
      search: parseSearch(request),
      status: query.status,
      paymentStatus: query.paymentStatus,
      driverId: driverId ?? undefined,
      areaId: query.areaId,
      loadId: query.loadId,
      customerId: query.customerId,
      method: query.method,
      unassigned,
      arrivalView: query.view === 'arrival',
    })
    const rows = await withCollection(app.prisma, await withOfficeCredit(app.prisma, page.data))
    if (request.authUser!.role !== 'DRIVER') return serialize({ ...page, data: rows })
    const goods = await driverGoods(app.prisma, rows.map((r) => r.id))
    return serialize({ ...page, data: rows.map((r) => ({ ...forDriver(r), goods: goods.get(r.id) ?? null })) })
  })

  app.post('/bulk-assign-driver', { preHandler: [app.authenticate, requirePermission('deliveries:assign')] }, async (request) => {
    const body = z.object({
      deliveryIds: z.array(z.string().uuid()).min(1).max(200),
      driverId: z.string().uuid(),
      overrideReason: z.string().max(500).optional(),
      reason: z.string().max(500).optional(),
    }).parse(request.body)
    const deliveries = await deliveryService.bulkAssignDriver(app.prisma, {
      deliveryIds: body.deliveryIds,
      driverId: body.driverId,
      reason: body.reason,
      userId: request.authUser!.id,
      customerOverride: customerOverrideFrom(request, body.overrideReason),
    })
    return serialize({ data: deliveries })
  })

  app.post('/bulk-plan-driver', { preHandler: [app.authenticate, requirePermission('deliveries:assign')] }, async (request) => {
    const body = z.object({
      deliveryIds: z.array(z.string().uuid()).min(1).max(200),
      driverId: z.string().uuid().nullable(),
      plannedDeliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      reason: z.string().max(500).optional(),
    }).parse(request.body)
    const deliveries = await deliveryService.bulkPlanDriver(app.prisma, {
      deliveryIds: body.deliveryIds,
      driverId: body.driverId,
      plannedDeliveryDate: body.plannedDeliveryDate,
      reason: body.reason,
      userId: request.authUser!.id,
    })
    return serialize({ data: deliveries })
  })

  // Plans a driver for shipments whose load has not arrived yet. Nothing is activated (requirement 12).
  app.post('/bulk-plan-shipment-driver', { preHandler: [app.authenticate, requirePermission('deliveries:assign')] }, async (request) => {
    const body = z.object({
      shipmentIds: z.array(z.string().uuid()).min(1).max(200),
      driverId: z.string().uuid().nullable(),
      plannedDeliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      reason: z.string().max(500).optional(),
    }).parse(request.body)
    const shipments = await deliveryService.bulkPlanShipmentDriver(app.prisma, {
      shipmentIds: body.shipmentIds,
      driverId: body.driverId,
      plannedDeliveryDate: body.plannedDeliveryDate,
      reason: body.reason,
      userId: request.authUser!.id,
    })
    return serialize({ data: shipments })
  })

  // Warehouse distribution view: deliveries grouped by driver, sorted by driver name → area → customer.
  // Must be registered BEFORE /:id to prevent Fastify matching the literal string as an id param.
  app.get('/warehouse-distribution', { preHandler: [app.authenticate, requirePermission('deliveries:read')] }, async (request) => {
    const query = request.query as Record<string, string | undefined>
    const where: Record<string, unknown> = {
      deliveryStatus: { in: ['READY', 'ASSIGNED'] },
    }
    const ownDriver = driverScope(request)
    if (ownDriver) where.driverId = ownDriver
    else if (query.driverId) where.driverId = query.driverId
    if (query.loadId) where.loadId = query.loadId
    if (query.status) where.deliveryStatus = query.status

    const deliveries = await app.prisma.delivery.findMany({
      where,
      include: {
        driver: { select: { id: true, name: true } },
        plannedDriver: { select: { id: true, name: true } },
        customer: { select: { id: true, code: true, name: true, phone: true } },
        area: { select: { id: true, name: true } },
        shipment: {
          select: {
            id: true,
            shipmentNumber: true,
            parcels: true,
            weightKg: true,
            method: true,
          },
        },
        currency: { select: { id: true, code: true } },
      },
      orderBy: [
        { driver: { name: 'asc' } },
        { area: { name: 'asc' } },
        { customer: { name: 'asc' } },
      ],
    })

    const groups: Record<string, {
      driverId: string | null
      driverName: string
      deliveries: typeof deliveries
    }> = {}
    for (const d of deliveries) {
      const key = d.driverId ?? '__unassigned__'
      if (!groups[key]) {
        groups[key] = {
          driverId: d.driverId,
          driverName: d.driver?.name ?? 'Unassigned',
          deliveries: [],
        }
      }
      groups[key].deliveries.push(d)
    }

    return serialize(Object.values(groups).sort((a, b) =>
      a.driverName === 'Unassigned' ? 1 : b.driverName === 'Unassigned' ? -1 : a.driverName.localeCompare(b.driverName),
    ))
  })

  // Driver suggestions (assist only). Registered before /:id.
  app.post('/recommend-drivers', { preHandler: [app.authenticate, requirePermission('deliveries:assign')] }, async (request) => {
    const body = z.object({ deliveryIds: z.array(z.string().uuid()).max(200).default([]), shipmentIds: z.array(z.string().uuid()).max(200).default([]) }).refine((b) => b.deliveryIds.length + b.shipmentIds.length > 0, 'Select at least one delivery or shipment.').parse(request.body)
    return serialize(await recommendDrivers(app.prisma, body.deliveryIds, body.shipmentIds))
  })

  // What the driver collects at the door (dispatch sets FULL; a manager approves anything less, with a reason).
  app.put('/:id/collection-instruction', { preHandler: [app.authenticate, requirePermission('deliveries:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({
      instruction: z.enum(['FULL', 'PARTIAL_ALLOWED', 'NONE_ON_ACCOUNT', 'SPECIAL_AMOUNT']).nullable(),
      amount: z.string().max(30).optional(),
      reason: z.string().max(500).optional(),
    }).parse(request.body)
    if (request.authUser!.role === 'DRIVER') throw new AppError('FORBIDDEN', 'Drivers cannot change what is collected. Call the office.', 403)
    await setCollectionInstruction(app.prisma, { deliveryId: id, ...body, actorId: request.authUser!.id, actorPermissions: request.authUser!.permissions })
    const [view] = await withCollection(app.prisma, [{ id }])
    return serialize(view.collection)
  })

  app.get('/:id', { preHandler: [app.authenticate, requirePermission('deliveries:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    const ownDriver = driverScope(request)
    const detail = await deliveryService.getDeliveryDetail(app.prisma, id)
    if (ownDriver && detail.driverId !== ownDriver) {
      throw new AppError('FORBIDDEN', 'Delivery is not assigned to you.', 403)
    }
    const [withCredit] = await withCollection(app.prisma, await withOfficeCredit(app.prisma, [detail]))
    return serialize(request.authUser!.role === 'DRIVER' ? forDriver(withCredit) : withCredit)
  })

  app.post('/:id/assign-driver', { preHandler: [app.authenticate, requirePermission('deliveries:assign')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ driverId: z.string().uuid(), overrideReason: z.string().max(500).optional(), reason: z.string().max(500).optional() }).parse(request.body)
    const delivery = await deliveryService.assignDriver(app.prisma, id, {
      driverId: body.driverId,
      reason: body.reason,
      userId: request.authUser!.id,
      customerOverride: customerOverrideFrom(request, body.overrideReason),
    })
    return serialize(delivery)
  })

  app.patch('/:id/driver-earning', { preHandler: [app.authenticate, requirePermission('deliveries:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ amount: zMoney({ allowZero: true }) }).parse(request.body)
    if (request.authUser!.role === 'DRIVER') {
      throw new (await import('../utils/errors.js')).AppError('FORBIDDEN', 'Drivers cannot set earning amount.', 403)
    }
    const delivery = await deliveryService.setDeliveryDriverEarning(app.prisma, id, {
      amount: body.amount,
      userId: request.authUser!.id,
    })
    return serialize(delivery)
  })

  app.patch('/:id/status', { preHandler: [app.authenticate, requirePermission('deliveries:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({
      status: z.enum(['READY', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED', 'DELAYED', 'RESCHEDULED', 'CANCELLED', 'RETURNED']),
      failureReason: z.string().max(500).optional(),
      reason: z.string().max(500).optional(),
      rescheduledFor: z.string().optional(),
      overrideReason: z.string().max(500).optional(),
    }).parse(request.body)
    const { role, driverId, permissions } = request.authUser!
    // A delivery is given to a driver only through Assign Driver, which always names the driver.
    if (body.status === 'ASSIGNED') {
      throw new AppError('USE_ASSIGN_DRIVER', 'To give a delivery to a driver, use Assign Driver.', 422)
    }
    if (role === 'DRIVER') {
      if (!driverId) throw new AppError('FORBIDDEN', 'This account is not linked to a driver.', 403)
      if (body.status === 'READY') throw new AppError('FORBIDDEN', 'Drivers cannot take a delivery back to Ready.', 403)
    }
    // Taking a delivery away from its driver, moving it to a new day, cancelling it or marking it returned are dispatch
    // decisions. A driver may mark their own delivery Delayed (with a reason) but nothing more.
    if (DELIVERY_DISPATCH_ONLY.includes(body.status)) {
      if (role === 'DRIVER') throw new AppError('FORBIDDEN', 'Only the Lebanon office can do this. Mark it Delayed and tell the office.', 403)
      assertPermissionGranted(permissions, 'deliveries:assign')
    }
    const delivery = await deliveryService.updateDeliveryStatus(app.prisma, id, {
      status: body.status,
      failureReason: body.failureReason,
      reason: body.reason,
      rescheduledFor: body.rescheduledFor,
      customerOverride: customerOverrideFrom(request, body.overrideReason),
      userId: request.authUser!.id,
      driverId: role === 'DRIVER' ? driverId : undefined,
    })
    return serialize(delivery)
  })

}
