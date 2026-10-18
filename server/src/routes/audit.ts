import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { parsePagination } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import { zId, zValidDateString } from '../utils/inputRules.js'
import { auditFilterOptions, listAudit } from '../services/audit/auditViewService.js'

const queryShape = z.object({
  entityType: z.string().max(60).optional(),
  entityId: zId().optional(),
  userId: zId().optional(),
  action: z.string().max(40).optional(),
  from: zValidDateString({ maxFutureDays: 1, label: 'The start date' }).optional(),
  to: zValidDateString({ maxFutureDays: 1, label: 'The end date' }).optional(),
  search: z.string().max(100).optional(),
})

/** The audit log: who did what and when. Needs the audit right; security events are for the Admin only. */
export async function auditRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [app.authenticate, requirePermission('audit:read')] }, async (request) => {
    const raw = request.query as Record<string, string | undefined>
    const clean = Object.fromEntries(Object.entries(raw).filter(([k, v]) => ['entityType', 'entityId', 'userId', 'action', 'from', 'to', 'search'].includes(k) && v != null && v !== ''))
    const q = queryShape.parse(clean)
    return serialize(
      await listAudit(
        app.prisma,
        {
          ...parsePagination(request, 50),
          ...q,
          from: q.from ? new Date(q.from.length === 10 ? `${q.from}T00:00:00.000Z` : q.from) : undefined,
          to: q.to ? new Date(q.to.length === 10 ? `${q.to}T23:59:59.999Z` : q.to) : undefined,
        },
        { role: request.authUser!.role },
      ),
    )
  })

  app.get('/filters', { preHandler: [app.authenticate, requirePermission('audit:read')] }, async (request) => {
    return serialize(await auditFilterOptions(app.prisma, { role: request.authUser!.role }))
  })
}
