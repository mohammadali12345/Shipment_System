import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { serialize } from '../utils/serialize.js'
import * as depot from '../services/operations/depotService.js'
import * as views from '../services/operations/depotViews.js'
import { updateTransportDetails } from '../services/operations/dispatchService.js'
import { addGoodsCostAdjustment, listGoodsCostAdjustments } from '../services/finance/goodsCostService.js'
import { canSeeCustomerMoney, customerMoneySummary, visibleMoney } from '../services/customer/moneySummary.js'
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
    return serialize(await views.depotLoadDetail(app.prisma, loadId))
  })
  app.post('/depot/shipments/:shipmentId/check', { preHandler: [app.authenticate, requirePermission('arrival:write')] }, async (request) => {
    const { shipmentId } = request.params as { shipmentId: string }
    const body = z.object({ receivedParcels: z.number().int().min(0).max(100000), damagedParcels: z.number().int().min(0).max(100000).optional(), cartons: z.array(z.number().int().min(0)).max(5000).optional(), countedAt: z.coerce.date().optional(), note: z.string().max(1000).optional() }).parse(request.body)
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
  const cartonItems = z.array(z.object({ deliveryId: z.string().uuid(), cartons: z.array(z.number().int().min(1).max(1_000_000)).max(5000).optional() })).min(1).max(300)
  app.get('/depot/tasks', { preHandler: [app.authenticate, requirePermission('arrival:read')] }, async (request) => {
    const [tasks, customers] = await Promise.all([views.depotTasks(app.prisma, request.authUser!.permissions, actor(request).id), views.depotTaskCustomers(app.prisma)])
    return serialize({ data: tasks.map(({ key, label, hint, count, tone, to }) => ({ key, label, hint, count, tone, to, customers: customers[key] ?? [] })) })
  })
  app.get('/depot/driver-board', { preHandler: [app.authenticate, requirePermission('arrival:read')] }, async () => serialize(await views.depotDriverBoard(app.prisma)))
  app.get('/depot/customers', { preHandler: [app.authenticate, requirePermission('arrival:read')] }, async (request) => {
    const { q, customerId } = z.object({ q: z.string().max(100).optional(), customerId: z.string().uuid().optional() }).parse(request.query)
    return serialize(await views.depotCustomers(app.prisma, (q ?? '').trim(), customerId))
  })
  app.get('/depot/returns', { preHandler: [app.authenticate, requirePermission('arrival:read')] }, async () => serialize(await views.depotReturns(app.prisma)))
  app.get('/depot/handovers', { preHandler: [app.authenticate, requirePermission('arrival:read')] }, async () => serialize({ data: await views.depotHandovers(app.prisma) }))
  // A supervisor gives a load to a depot worker.
  app.get('/depot/staff', { preHandler: [app.authenticate, requirePermission('depot:verify')] }, async () => serialize({ data: await depot.depotStaff(app.prisma) }))
  app.put('/depot/loads/:loadId/assignee', { preHandler: [app.authenticate, requirePermission('depot:verify')] }, async (request) => {
    const { loadId } = request.params as { loadId: string }
    const { userId } = z.object({ userId: z.string().uuid().nullable() }).parse(request.body)
    return serialize(await depot.assignDepotLoad(app.prisma, { loadId, userId, actorId: actor(request).id }))
  })
  // Batches: prepared for one driver, then handed over once with the exact cartons.
  app.post('/depot/batches', { preHandler: [app.authenticate, requirePermission('arrival:write')] }, async (request) => {
    const body = z.object({ deliveryIds: z.array(z.string().uuid()).min(1).max(300), note: z.string().max(1000).optional() }).parse(request.body)
    return serialize(await depot.prepareBatch(app.prisma, { ...body, actorId: actor(request).id }))
  })
  app.post('/depot/batches/:batchId/handover', { preHandler: [app.authenticate, requirePermission('arrival:write')] }, async (request) => {
    const { batchId } = request.params as { batchId: string }
    const { items } = z.object({ items: cartonItems }).parse(request.body)
    return serialize(await depot.handOverBatch(app.prisma, { batchId, items, actorId: actor(request).id }))
  })
  app.post('/depot/batches/:batchId/cancel', { preHandler: [app.authenticate, requirePermission('arrival:write')] }, async (request) => {
    const { batchId } = request.params as { batchId: string }
    return serialize(await depot.cancelBatch(app.prisma, { batchId, actorId: actor(request).id }))
  })
  app.post('/depot/handover', { preHandler: [app.authenticate, requirePermission('arrival:write')] }, async (request) => {
    const body = z.union([z.object({ items: cartonItems }), z.object({ deliveryIds: z.array(z.string().uuid()).min(1).max(300) })]).parse(request.body)
    const items = 'items' in body ? body.items : body.deliveryIds.map((deliveryId) => ({ deliveryId }))
    return serialize(await depot.handOverGoods(app.prisma, { items, actorId: actor(request).id }))
  })
  app.post('/depot/deliveries/:deliveryId/return', { preHandler: [app.authenticate, requirePermission('arrival:write')] }, async (request) => {
    const { deliveryId } = request.params as { deliveryId: string }
    const body = z.object({ reason: z.string().max(1000), condition: z.enum(['GOOD', 'DAMAGED', 'INCOMPLETE']).optional(), cartons: z.number().int().min(0).max(100000).optional() }).parse(request.body)
    return serialize(await depot.returnGoodsToDepot(app.prisma, { deliveryId, ...body, actorId: actor(request).id }))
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

  // ─── Customer money summary (receiving / dispatch). Amounts for Finance and the staff who work with the customer (canSeeCustomerMoney). ───
  app.get('/customer-money/:customerId', { preHandler: [app.authenticate, requirePermission('customers:read')] }, async (request) => {
    const { customerId } = request.params as { customerId: string }
    const summary = await customerMoneySummary(app.prisma, customerId)
    const permissions = request.authUser!.permissions
    if (canSeeCustomerMoney(permissions)) return serialize({ customerId, currencies: visibleMoney(summary.currencies, permissions), amountsVisible: true })
    return serialize({ customerId, amountsVisible: false, currencies: summary.currencies.map((c) => ({ currencyId: c.currencyId, currency: c.currency, status: c.status, goodsUnpaid: c.goodsUnpaid })) })
  })

  // ─── Weight correction before arrival ───
  app.post('/shipment-weight/:shipmentId', { preHandler: [app.authenticate, requirePermission('shipments:write')] }, async (request) => {
    const { shipmentId } = request.params as { shipmentId: string }
    const body = z.object({ weightKg: z.string().min(1).max(20), reason: z.string().max(1000) }).parse(request.body)
    return serialize(await correctShipmentWeight(app.prisma, shipmentId, { ...body, userId: actor(request).id }))
  })
}
