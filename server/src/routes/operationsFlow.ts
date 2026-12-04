import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { serialize } from '../utils/serialize.js'
import { canViewFinancialSensitive } from '../auth/resolvePermissions.js'
import * as depot from '../services/operations/depotService.js'
import { updateTransportDetails } from '../services/operations/dispatchService.js'
import { addGoodsCostAdjustment, listGoodsCostAdjustments } from '../services/finance/goodsCostService.js'
import { customerMoneySummary } from '../services/customer/moneySummary.js'
import { correctShipmentWeight } from '../services/operations/shipmentManagementService.js'

/**
 * Operations workflow (3 Dec 2026): the Lebanon depot (expected loads, carton checks, discrepancies, verification,
 * driver board and goods handover), load transport details, additional goods costs, the customer money summary for
 * receiving staff, and weight correction before arrival.
 */
export async function operationsFlowRoutes(app: FastifyInstance) {
  const actor = (request: { authUser?: { id: string; role: string; permissions: readonly string[] } }) => request.authUser!

  // ─── Depot ───
  app.get('/depot/loads', { preHandler: [app.authenticate, requirePermission('arrival:read')] }, async () => serialize({ data: await depot.listDepotLoads(app.prisma) }))
  app.get('/depot/loads/:loadId', { preHandler: [app.authenticate, requirePermission('arrival:read')] }, async (request) => {
    const { loadId } = request.params as { loadId: string }
    return serialize(await depot.getDepotLoad(app.prisma, loadId))
  })
  app.post('/depot/shipments/:shipmentId/check', { preHandler: [app.authenticate, requirePermission('arrival:write')] }, async (request) => {
    const { shipmentId } = request.params as { shipmentId: string }
    const body = z.object({ receivedParcels: z.number().int().min(0).max(100000), damagedParcels: z.number().int().min(0).max(100000).optional(), note: z.string().max(1000).optional() }).parse(request.body)
    return serialize(await depot.checkShipmentCartons(app.prisma, { shipmentId, ...body, actorId: actor(request).id }))
  })
  app.post('/depot/loads/:loadId/issues', { preHandler: [app.authenticate, requirePermission('arrival:write')] }, async (request) => {
    const { loadId } = request.params as { loadId: string }
    const body = z.object({ kind: z.enum(['MISSING', 'DAMAGED', 'UNEXPECTED', 'MISMATCH']), parcels: z.number().int().min(0).max(100000).optional(), reference: z.string().max(200).optional(), shipmentId: z.string().uuid().optional(), description: z.string().max(1000) }).parse(request.body)
    return serialize(await depot.reportDepotIssue(app.prisma, { loadId, ...body, actorId: actor(request).id }))
  })
  app.post('/depot/issues/:issueId', { preHandler: [app.authenticate, requirePermission('arrival:write')] }, async (request) => {
    const { issueId } = request.params as { issueId: string }
    const body = z.object({ action: z.enum(['ESCALATE', 'RESOLVE']), resolution: z.string().max(1000).optional() }).parse(request.body)
    return serialize(await depot.updateDepotIssue(app.prisma, { issueId, ...body, actorId: actor(request).id, actorPermissions: actor(request).permissions }))
  })
  app.post('/depot/loads/:loadId/complete', { preHandler: [app.authenticate, requirePermission('depot:verify')] }, async (request) => {
    const { loadId } = request.params as { loadId: string }
    return serialize(await depot.completeLoadVerification(app.prisma, { loadId, actorId: actor(request).id, actorPermissions: actor(request).permissions }))
  })
  app.post('/depot/loads/:loadId/reopen', { preHandler: [app.authenticate, requirePermission('depot:verify')] }, async (request) => {
    const { loadId } = request.params as { loadId: string }
    const body = z.object({ reason: z.string().max(1000) }).parse(request.body)
    return serialize(await depot.reopenLoadVerification(app.prisma, { loadId, reason: body.reason, actorId: actor(request).id, actorPermissions: actor(request).permissions }))
  })
  app.get('/depot/driver-board', { preHandler: [app.authenticate, requirePermission('arrival:read')] }, async () => serialize({ data: await depot.depotDriverBoard(app.prisma) }))
  app.post('/depot/handover', { preHandler: [app.authenticate, requirePermission('arrival:write')] }, async (request) => {
    const body = z.object({ deliveryIds: z.array(z.string().uuid()).min(1).max(300) }).parse(request.body)
    return serialize(await depot.handOverGoods(app.prisma, { deliveryIds: body.deliveryIds, actorId: actor(request).id }))
  })
  app.post('/depot/deliveries/:deliveryId/return', { preHandler: [app.authenticate, requirePermission('arrival:write')] }, async (request) => {
    const { deliveryId } = request.params as { deliveryId: string }
    const body = z.object({ reason: z.string().max(1000) }).parse(request.body)
    return serialize(await depot.returnGoodsToDepot(app.prisma, { deliveryId, reason: body.reason, actorId: actor(request).id }))
  })

  // ─── Load transport reference and actual arrival details ───
  // The cargo reference is set by whoever plans the load (Turkey); the actual arrival by the Lebanon office.
  app.patch('/load-transport/:loadId', { preHandler: [app.authenticate, requirePermission('loads:write')] }, async (request) => {
    const { loadId } = request.params as { loadId: string }
    const body = z.object({ carrierName: z.string().max(200).nullable().optional(), transportReference: z.string().max(200).nullable().optional() }).parse(request.body)
    return serialize(await updateTransportDetails(app.prisma, { loadId, ...body, actorId: actor(request).id }))
  })
  app.patch('/load-arrival-details/:loadId', { preHandler: [app.authenticate, requirePermission('arrival:write')] }, async (request) => {
    const { loadId } = request.params as { loadId: string }
    const body = z.object({ arrivalLocation: z.string().max(200).nullable().optional(), actualArrivalDate: z.string().max(10).nullable().optional() }).parse(request.body)
    return serialize(await updateTransportDetails(app.prisma, { loadId, ...body, actorId: actor(request).id }))
  })

  // ─── Additional goods cost (company-funded goods) ───
  app.get('/goods-costs/receiving/:receivingId', { preHandler: [app.authenticate, requirePermission('receiving:read')] }, async (request) => {
    const { receivingId } = request.params as { receivingId: string }
    return serialize({ data: await listGoodsCostAdjustments(app.prisma, receivingId) })
  })
  app.post('/goods-costs/receiving/:receivingId', { preHandler: [app.authenticate, requirePermission('receiving:write')] }, async (request) => {
    const { receivingId } = request.params as { receivingId: string }
    const body = z.object({
      amount: z.string().min(1).max(30), reason: z.string().max(1000), reference: z.string().max(200).nullable().optional(),
      receivingLineId: z.string().uuid().nullable().optional(), merchantId: z.string().uuid().nullable().optional(), clientMutationId: z.string().max(100).optional(),
    }).parse(request.body)
    return serialize(await addGoodsCostAdjustment(app.prisma, receivingId, { ...body, createdById: actor(request).id }))
  })

  // ─── Customer money summary (receiving / dispatch). Amounts only with the finance-sensitive right. ───
  app.get('/customer-money/:customerId', { preHandler: [app.authenticate, requirePermission('customers:read')] }, async (request) => {
    const { customerId } = request.params as { customerId: string }
    const summary = await customerMoneySummary(app.prisma, customerId)
    if (canViewFinancialSensitive(request.authUser!.permissions)) return serialize({ ...summary, amountsVisible: true })
    return serialize({ customerId, amountsVisible: false, currencies: summary.currencies.map((c) => ({ currencyId: c.currencyId, currency: c.currency, status: c.status })) })
  })

  // ─── Weight correction before arrival ───
  app.post('/shipment-weight/:shipmentId', { preHandler: [app.authenticate, requirePermission('shipments:write')] }, async (request) => {
    const { shipmentId } = request.params as { shipmentId: string }
    const body = z.object({ weightKg: z.string().min(1).max(20), reason: z.string().max(1000) }).parse(request.body)
    return serialize(await correctShipmentWeight(app.prisma, shipmentId, { ...body, userId: actor(request).id }))
  })
}
