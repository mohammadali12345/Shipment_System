import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { goodsMoneyHidden } from '../auth/moneyVisibility.js'
import { assertPermissionGranted } from '../auth/permissions.js'
import { optionalText } from '../utils/optionalText.js'
import { parsePagination, parseSearch } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import * as shipmentLoadService from '../services/operations/shipmentLoadService.js'
import { customerOverrideFrom } from '../utils/customerOverride.js'
import * as shipmentManagementService from '../services/operations/shipmentManagementService.js'
import * as loadService from '../services/operations/loadService.js'
import { MAX_ADDRESS, MAX_NOTE, MAX_REFERENCE, emptyToNull, emptyToUndefined, zMoney, zName, zOptionalPhone, zOptionalText, zPhone, zRatePerKg, zText, zValidDateString, zWholeNumber } from '../utils/inputRules.js'
import { MAX_NAME } from '../utils/inputRules.js'
import { zWeightKg } from '../utils/validation.js'
import { notifyShipmentDispatched } from '../services/notifications/whatsapp.js'
import { AppError } from '../utils/errors.js'
import { issueCreditNote, listCreditNotes, CREDIT_NOTE_ROLES } from '../services/finance/creditNoteService.js'
import { reverseEvent } from '../services/finance/reversalService.js'

const assignLoadSchema = z.object({
  shipmentIds: z.array(z.string().uuid()).min(1),
  loadId: z.string().uuid(),
})

const createShipmentDirectSchema = z.object({
  customerId: z.string().uuid(),
  merchantId: z.string().uuid(),
  goodsTypeId: z.string().uuid(),
  method: z.enum(['AIR', 'SEA', 'LAND']),
  description: optionalText('Goods'),
  parcels: zWholeNumber({ min: 1, max: 100000, label: 'Parcels' }),
  pieces: zWholeNumber({ min: 1, max: 1000000, label: 'Pieces' }),
  weightKg: z.string().min(1).max(30),
  goodsValue: z.string().max(30).optional(),
  noGoodsValue: z.boolean().optional(),
  goodsCurrencyId: z.string().uuid(),
  shippingCurrencyId: z.string().uuid(),
  deliveryFee: z.preprocess(emptyToUndefined, zMoney({ allowZero: true }).optional()),
  additionalFees: z.preprocess(emptyToUndefined, zMoney({ allowZero: true }).optional()),
  discount: z.preprocess(emptyToUndefined, zMoney({ allowZero: true }).optional()),
  manualRateOverride: z.boolean().optional(),
  manualRateOverrideReason: zOptionalText(MAX_NOTE, 'The reason'),
  shippingRatePerKg: z.preprocess(emptyToUndefined, zRatePerKg().optional()),
  externalDocumentNumber: zOptionalText(MAX_REFERENCE, 'The document number'),
  loadId: z.string().uuid().optional(),
  receivedAt: z.string().datetime().optional(),
  clientMutationId: z.string().max(128).optional(),
  overrideReason: z.string().max(500).optional(),
})

export async function shipmentRoutes(app: FastifyInstance) {
  // ─── Shipping credit notes (owner decisions 25 Nov 2026) ───
  app.get('/:id/credit-notes', { preHandler: [app.authenticate, requirePermission('customers:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize({ data: await listCreditNotes(app.prisma, { shipmentId: id }), canIssue: (CREDIT_NOTE_ROLES as readonly string[]).includes(request.authUser!.role) })
  })
  app.post('/:id/credit-notes', { preHandler: [app.authenticate, requirePermission('invoices:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({
      amount: z.string().min(1).max(30),
      reason: z.string().max(1000),
      exceptional: z.boolean().optional(),
      clientMutationId: z.string().max(128).optional(),
    }).parse(request.body)
    return serialize(await issueCreditNote(app.prisma, { shipmentId: id, ...body, actorId: request.authUser!.id, actorRole: request.authUser!.role }))
  })
  app.post('/:id/credit-notes/:entryId/reverse', { preHandler: [app.authenticate, requirePermission('invoices:write')] }, async (request) => {
    const { id, entryId } = request.params as { id: string; entryId: string }
    const body = z.object({ reason: z.string().max(1000) }).parse(request.body)
    const role = request.authUser!.role
    if (!(CREDIT_NOTE_ROLES as readonly string[]).includes(role)) throw new AppError('FORBIDDEN', 'Only the Admin or the Owner can reverse a credit note.', 403)
    const entry = await app.prisma.ledgerEntry.findUnique({ where: { id: entryId }, select: { referenceId: true } })
    if (!entry || entry.referenceId !== id) throw new AppError('NOT_FOUND', 'Credit note not found on this shipment.', 404)
    return serialize(await reverseEvent(app.prisma, { kind: 'CREDIT_NOTE', id: entryId, reason: body.reason, actorId: request.authUser!.id, actorRole: role }))
  })

  app.get('/', { preHandler: [app.authenticate, requirePermission('shipments:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    const unassigned = query.loadAssignment === 'unassigned'
      ? true
      : query.loadAssignment === 'assigned'
        ? false
        : undefined
    return serialize(await shipmentLoadService.listShipments(app.prisma, {
      queue: (request.query as Record<string, string | undefined>).queue,
      ...pagination,
      search: parseSearch(request),
      status: query.status,
      loadId: query.loadId,
      customerId: query.customerId,
      method: query.method,
      unassigned,
      includeArchived: query.includeArchived === 'true',
    }))
  })

  app.post('/', { preHandler: [app.authenticate, requirePermission('shipments:write')] }, async (request) => {
    const { overrideReason, ...body } = createShipmentDirectSchema.parse(request.body)
    const shipment = await shipmentLoadService.createShipment(app.prisma, {
      ...body,
      receivedAt: body.receivedAt ? new Date(body.receivedAt) : undefined,
      createdById: request.authUser!.id,
      customerOverride: customerOverrideFrom(request, overrideReason),
    })
    return serialize(shipment)
  })

  app.get('/:id/delete-eligibility', { preHandler: [app.authenticate, requirePermission('shipments:write'), requirePermission('records:delete')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await shipmentManagementService.getShipmentDeleteEligibility(app.prisma, id))
  })

  app.get('/:id/edit-policy', { preHandler: [app.authenticate, requirePermission('shipments:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await shipmentManagementService.getShipmentEditPolicy(app.prisma, id))
  })

  app.get('/:id', { preHandler: [app.authenticate, requirePermission('shipments:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await shipmentLoadService.getShipmentDetail(app.prisma, id))
  })

  const updateShipmentSchema = z.object({
    description: zName('The description', 300).optional(),
    externalDocumentNumber: z.string().max(MAX_REFERENCE).nullable().optional(),
    packageBagNumber: z.string().max(MAX_REFERENCE).nullable().optional(),
    airportReference: z.string().max(MAX_REFERENCE).nullable().optional(),
    receivedAt: z.string().datetime().optional(),
    merchantId: z.string().uuid().optional(),
    customerId: z.string().uuid().optional(),
    method: z.enum(['AIR', 'SEA', 'LAND']).optional(),
    goodsTypeId: z.string().uuid().optional(),
    parcels: zWholeNumber({ min: 1, max: 100000, label: 'Parcels' }).optional(),
    pieces: zWholeNumber({ min: 1, max: 1000000, label: 'Pieces' }).optional(),
    weightKg: z.string().max(30).optional(),
    goodsValue: z.string().max(30).optional(),
    noGoodsValue: z.boolean().optional(),
    deliveryFee: z.preprocess(emptyToUndefined, zMoney({ allowZero: true }).optional()),
    additionalFees: z.preprocess(emptyToUndefined, zMoney({ allowZero: true }).optional()),
    discount: z.preprocess(emptyToUndefined, zMoney({ allowZero: true }).optional()),
    manualRateOverride: z.boolean().optional(),
    manualRateOverrideReason: z.string().max(MAX_NOTE).nullable().optional(),
    shippingRatePerKg: z.preprocess(emptyToUndefined, zRatePerKg().optional()),
  })

  app.patch('/:id', { preHandler: [app.authenticate, requirePermission('shipments:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = updateShipmentSchema.parse(request.body)
    return serialize(
      await shipmentManagementService.updateShipmentManaged(app.prisma, id, {
        ...body,
        receivedAt: body.receivedAt ? new Date(body.receivedAt) : undefined,
        userId: request.authUser!.id,
      }),
    )
  })

  app.post('/:id/confirm', { preHandler: [app.authenticate, requirePermission('shipments:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await shipmentManagementService.confirmShipment(app.prisma, id, request.authUser!.id))
  })

  // Records staff confirmation that dispatch notification was sent AND triggers automated WABA send.
  // Template: shipment_dispatched — must be approved in Meta Business Suite (ar language).
  // Variables: {{1}} customer name, {{2}} shipment number, {{3}} method (جوي / بحري)
  app.post('/:id/confirm-whatsapp', { preHandler: [app.authenticate, requirePermission('shipments:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const shipment = await app.prisma.shipment.findUnique({
      where: { id },
      select: {
        id: true,
        shipmentNumber: true,
        method: true,
        customer: { select: { name: true, whatsApp: true } },
      },
    })
    if (!shipment) throw new AppError('NOT_FOUND', 'Shipment not found.', 404)

    const updated = await app.prisma.shipment.update({
      where: { id },
      data: { whatsappNotifiedAt: new Date() },
      select: { id: true, whatsappNotifiedAt: true },
    })

    void notifyShipmentDispatched(
      app.prisma,
      id,
      shipment.customer.whatsApp,
      shipment.customer.name,
      shipment.shipmentNumber,
      shipment.method,
    ).catch((err) => request.log.error({ err }, 'whatsapp send failed'))

    return serialize(updated)
  })

  app.post('/:id/archive', { preHandler: [app.authenticate, requirePermission('shipments:write'), requirePermission('records:archive')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await shipmentManagementService.archiveShipment(app.prisma, id, request.authUser!.id))
  })

  app.post('/:id/restore', { preHandler: [app.authenticate, requirePermission('shipments:write'), requirePermission('records:archive')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await shipmentManagementService.restoreShipment(app.prisma, id, request.authUser!.id))
  })

  app.delete('/:id', { preHandler: [app.authenticate, requirePermission('shipments:write'), requirePermission('records:delete')] }, async (request) => {
    const { id } = request.params as { id: string }
    await shipmentManagementService.deleteShipmentSafe(app.prisma, id, request.authUser!.id)
    return serialize({ ok: true })
  })

  app.post('/assign-load', { preHandler: [app.authenticate, requirePermission('shipments:write')] }, async (request) => {
    const body = assignLoadSchema.parse(request.body)
    const shipments = await shipmentLoadService.assignShipmentsToLoad(app.prisma, {
      ...body,
      userId: request.authUser!.id,
    })
    return serialize({ data: shipments })
  })

  app.post('/unassign-load', { preHandler: [app.authenticate, requirePermission('shipments:write')] }, async (request) => {
    const body = assignLoadSchema.parse(request.body)
    const shipments = await shipmentLoadService.unassignShipmentsFromLoad(app.prisma, {
      ...body,
      userId: request.authUser!.id,
    })
    return serialize({ data: shipments })
  })
}

export async function loadRoutes(app: FastifyInstance) {
  const createLoadSchema = z.object({
    method: z.enum(['AIR', 'SEA', 'LAND']),
    origin: zOptionalText(MAX_NAME, 'The origin'),
    destination: zOptionalText(MAX_NAME, 'The destination'),
    airportPortId: z.string().uuid().optional(),
    departureDate: z.preprocess(emptyToUndefined, zValidDateString({ maxFutureDays: 400, label: 'The departure date' }).optional()),
    estimatedArrivalDate: z.preprocess(emptyToUndefined, zValidDateString({ maxFutureDays: 400, label: 'The expected arrival date' }).optional()),
    capacityKg: z.preprocess(emptyToUndefined, zWeightKg().optional()),
    notes: zOptionalText(MAX_NOTE, 'The notes'),
    clientMutationId: z.string().max(128).optional(),
  })

  app.get('/', { preHandler: [app.authenticate, requirePermission('loads:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    return serialize(await shipmentLoadService.listLoads(app.prisma, {
      queue: (request.query as Record<string, string | undefined>).queue,
      ...pagination,
      search: parseSearch(request),
      status: query.status,
      method: query.method,
      needsProcessing: query.needsProcessing === 'true',
      arrivalProcessed: query.arrivalProcessed === 'true' ? true : query.arrivalProcessed === 'false' ? false : undefined,
    }))
  })

  app.post('/', { preHandler: [app.authenticate, requirePermission('loads:write')] }, async (request) => {
    const body = createLoadSchema.parse(request.body)
    const load = await shipmentLoadService.createLoad(app.prisma, {
      method: body.method,
      origin: body.origin,
      destination: body.destination,
      airportPortId: body.airportPortId,
      departureDate: body.departureDate ? new Date(body.departureDate) : undefined,
      estimatedArrivalDate: body.estimatedArrivalDate ? new Date(body.estimatedArrivalDate) : undefined,
      capacityKg: body.capacityKg,
      notes: body.notes,
      clientMutationId: body.clientMutationId,
      createdById: request.authUser!.id,
    })
    return serialize(load)
  })

  app.get('/:id', { preHandler: [app.authenticate, requirePermission('loads:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    const load = await shipmentLoadService.getLoadDetail(app.prisma, id)
    // Depot staff see the load and its goods, not what the load costs or earns (the profit figures are hidden in app.ts).
    if (goodsMoneyHidden(request.authUser!.permissions)) return serialize({ ...load, expenses: [], derived: { ...load.derived, expensesByCurrency: [] } })
    return serialize(load)
  })

  app.patch('/:id', { preHandler: [app.authenticate, requirePermission('loads:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({
      origin: z.string().max(MAX_NAME).nullable().optional(),
      destination: z.string().max(MAX_NAME).nullable().optional(),
      airportPortId: z.string().uuid().nullable().optional(),
      departureDate: z.preprocess(emptyToNull, zValidDateString({ maxFutureDays: 400, label: 'The departure date' }).nullable().optional()),
      estimatedArrivalDate: z.preprocess(emptyToNull, zValidDateString({ maxFutureDays: 400, label: 'The expected arrival date' }).nullable().optional()),
      capacityKg: z.preprocess(emptyToNull, zWeightKg().nullable().optional()),
      notes: z.string().max(MAX_NOTE).nullable().optional(),
    }).parse(request.body)
    const { updateLoadMetadata } = await import('../services/operations/loadService.js')
    const load = await updateLoadMetadata(app.prisma, id, {
      origin: body.origin,
      destination: body.destination,
      airportPortId: body.airportPortId,
      departureDate: body.departureDate != null && body.departureDate !== ''
        ? new Date(body.departureDate)
        : body.departureDate === null
          ? null
          : undefined,
      estimatedArrivalDate: body.estimatedArrivalDate != null && body.estimatedArrivalDate !== ''
        ? new Date(body.estimatedArrivalDate)
        : body.estimatedArrivalDate === null
          ? null
          : undefined,
      capacityKg: body.capacityKg,
      notes: body.notes,
    }, request.authUser!.id)
    return serialize(load)
  })

  app.get('/:id/delete-eligibility', { preHandler: [app.authenticate, requirePermission('loads:write'), requirePermission('records:delete')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await loadService.getLoadDeleteEligibility(app.prisma, id))
  })

  app.delete('/:id', { preHandler: [app.authenticate, requirePermission('loads:write'), requirePermission('records:delete')] }, async (request) => {
    const { id } = request.params as { id: string }
    await loadService.deleteLoadSafe(app.prisma, id, request.authUser!.id)
    return serialize({ ok: true })
  })

  app.patch('/:id/status', { preHandler: [app.authenticate] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ status: z.enum(['PREPARING', 'LOADING', 'ON_THE_WAY', 'ARRIVED', 'UNLOADING', 'READY_FOR_DELIVERY', 'CLOSED']) }).parse(request.body)
    // Unloading and Ready for Delivery are done by the Lebanon side; the other steps stay with loads:write.
    assertPermissionGranted(request.authUser!.permissions, body.status === 'UNLOADING' || body.status === 'READY_FOR_DELIVERY' ? 'arrival:write' : 'loads:write')
    const { updateLoadStatus } = await import('../services/operations/loadService.js')
    const load = await updateLoadStatus(app.prisma, id, body.status, request.authUser!.id)
    return serialize(load)
  })

  app.post('/:id/process-arrival', { preHandler: [app.authenticate, requirePermission('arrival:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ clientMutationId: z.string().max(128).optional() }).parse(request.body ?? {})
    const { processLoadArrival } = await import('../services/operations/loadService.js')
    const result = await processLoadArrival(app.prisma, id, request.authUser!.id, body.clientMutationId)
    return serialize(result)
  })
}
