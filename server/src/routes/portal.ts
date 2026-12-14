import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { serialize } from '../utils/serialize.js'
import { zBusinessDate, zMoney, zOptionalText, zText } from '../utils/inputRules.js'
import { generateCustomerStatementPdf } from '../services/documents/documentService.js'
import { sendPdf } from './documents.js'
import * as portal from '../services/portal/portalService.js'
import * as admin from '../services/portal/portalAdminService.js'

/** The customer's own page. Every answer is for the customer linked to the signed-in login, never another. */
export async function portalRoutes(app: FastifyInstance) {
  const self = { preHandler: [app.authenticate, requirePermission('portal:self')] }
  const me = (request: { authUser?: { customerId?: string | null } }) => request.authUser?.customerId
  app.get('/summary', self, async (request) => serialize(await portal.portalSummary(app.prisma, me(request))))
  app.get('/shipments', self, async (request) => serialize(await portal.portalShipments(app.prisma, me(request))))
  app.get('/orders', self, async (request) => serialize(await portal.portalOrders(app.prisma, me(request))))
  app.get('/statement', self, async (request) => serialize(await portal.portalStatement(app.prisma, me(request))))
  app.get('/statement.pdf', self, async (request, reply) => {
    await portal.portalSummary(app.prisma, me(request)) // refuses a closed or unlinked account first
    return sendPdf(reply, await generateCustomerStatementPdf(app.prisma, me(request)!, {}))
  })
  app.get('/payment-notices', self, async (request) => serialize(await portal.portalNotices(app.prisma, me(request))))
  app.post('/payment-notices', { ...self, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request) => {
    const body = z.object({
      amount: zMoney(),
      method: z.enum(portal.NOTICE_METHODS),
      reference: zOptionalText(100, 'The reference'),
      note: zOptionalText(500, 'The note'),
      paidOn: zBusinessDate({ maxFutureDays: 0, label: 'The payment date' }),
    }).parse(request.body)
    return serialize(await portal.sendPaymentNotice(app.prisma, { ...body, customerId: me(request), userId: request.authUser!.id }))
  })
}

/** Staff: a customer's login, and the payment notices customers send. */
export async function portalAdminRoutes(app: FastifyInstance) {
  const idOf = (request: { params: unknown }) => z.object({ id: z.string().uuid() }).parse(request.params).id
  app.get('/customers/:id/portal-account', { preHandler: [app.authenticate, requirePermission('customers:read')] }, async (request) => serialize(await admin.portalAccount(app.prisma, idOf(request))))
  app.post('/customers/:id/portal-account', { preHandler: [app.authenticate, requirePermission('customers:override')] }, async (request) =>
    serialize(await admin.issuePortalPassword(app.prisma, request.authUser!.id, idOf(request))))
  app.patch('/customers/:id/portal-account', { preHandler: [app.authenticate, requirePermission('customers:override')] }, async (request) => {
    const { active } = z.object({ active: z.boolean() }).parse(request.body)
    return serialize(await admin.setPortalActive(app.prisma, request.authUser!.id, idOf(request), active))
  })
  app.get('/payment-notices', { preHandler: [app.authenticate, requirePermission('finance:read')] }, async (request) => {
    const q = z.object({ status: z.enum(['PENDING', 'CONFIRMED', 'REJECTED']).optional(), customerId: z.string().uuid().optional() }).parse(request.query)
    return serialize(await admin.listPaymentNotices(app.prisma, q))
  })
  app.post('/payment-notices/:id/confirm', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const body = z.object({ appliesTo: z.enum(['SHIPPING', 'GOODS']), amount: zMoney().optional(), cashboxAccountId: z.string().uuid().optional(), note: zOptionalText(300, 'The note') }).parse(request.body)
    return serialize(await admin.confirmPaymentNotice(app.prisma, { ...body, id: idOf(request), actorId: request.authUser!.id, canApprove: request.authUser!.permissions.includes('finance:approve') }))
  })
  app.post('/payment-notices/:id/reject', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const { reason } = z.object({ reason: zText({ min: 3, max: 300, label: 'The reason' }) }).parse(request.body)
    return serialize(await admin.rejectPaymentNotice(app.prisma, { id: idOf(request), actorId: request.authUser!.id, reason }))
  })
}
