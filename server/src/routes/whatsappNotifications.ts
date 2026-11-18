import type { FastifyInstance } from 'fastify'
import { requirePermission } from '../middleware/auth.js'
import { parsePagination } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import { AppError } from '../utils/errors.js'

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

    return serialize({
      data,
      meta: {
        page: pagination.page,
        pageSize: pagination.take,
        total,
        totalPages: Math.ceil(total / pagination.take),
      },
    })
  })

  // Get a single notification record (full detail including error messages).
  app.get('/:id', { preHandler: [app.authenticate, requirePermission('orders:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    const notification = await app.prisma.whatsappNotification.findUnique({ where: { id } })
    if (!notification) throw new AppError('NOT_FOUND', 'Notification not found.', 404)
    return serialize(notification)
  })
}
