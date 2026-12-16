import type { FastifyInstance } from 'fastify'
import { requirePermission } from '../middleware/auth.js'
import { paginationMeta, parsePagination } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import { AppError } from '../utils/errors.js'
import { getWabaConfig, retryNotificationNow } from '../services/notifications/whatsapp.js'

export async function whatsappNotificationRoutes(app: FastifyInstance) {
  // List notifications with optional filters.
  // Requires orders:read (operations staff) or higher permission.
  app.get('/', { preHandler: [app.authenticate, requirePermission('orders:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>

    const where: Record<string, unknown> = {}
    if (query.entityType) where.entityType = query.entityType
    if (query.entityId) where.entityId = query.entityId
    if (query.status) where.status = query.status
    if (query.templateName) where.templateName = query.templateName

    const [total, data] = await Promise.all([
      app.prisma.whatsappNotification.count({ where }),
      app.prisma.whatsappNotification.findMany({
        where,
        skip: pagination.skip,
        take: pagination.take,
        orderBy: { createdAt: 'desc' },
      }),
    ])

    // `pagination` is what the screens read (the page never showed its page buttons); `meta` is kept for older callers.
    const meta = paginationMeta(pagination.page, pagination.take, total)
    return serialize({ data, pagination: meta, meta })
  })

  // Get a single notification record (full detail including error messages).
  app.get('/:id', { preHandler: [app.authenticate, requirePermission('orders:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    const notification = await app.prisma.whatsappNotification.findUnique({ where: { id } })
    if (!notification) throw new AppError('NOT_FOUND', 'Notification not found.', 404)
    return serialize(notification)
  })

  // "Try again": send now with the customer's current WhatsApp number (after fixing a wrong number, or after Meta
  // was down). A message already accepted by WhatsApp is never sent twice.
  app.post('/:id/retry', { preHandler: [app.authenticate, requirePermission('orders:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    if (!getWabaConfig()) {
      throw new AppError('WHATSAPP_NOT_CONFIGURED', 'Automatic WhatsApp is not set up on this system yet.', 409)
    }
    const result = await retryNotificationNow(app.prisma, id)
    if (!result) throw new AppError('NOT_FOUND', 'Notification not found.', 404)
    const row = await app.prisma.whatsappNotification.findUnique({ where: { id: result.notificationId } })
    return serialize(row)
  })
}
