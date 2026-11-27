import { dayBound } from '../utils/businessDay.js'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { parsePagination } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import { getReport } from '../services/analytics/reportService.js'

export async function reportRoutes(app: FastifyInstance) {
  app.get('/:reportKey', { preHandler: [app.authenticate, requirePermission('reports:read')] }, async (request) => {
    const { reportKey } = request.params as { reportKey: string }
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    return serialize(
      await getReport(
        app.prisma,
        reportKey,
        {
          dateFrom: dayBound(query.dateFrom, 'from'),
          dateTo: dayBound(query.dateTo, 'to'),
          currencyId: query.currencyId,
          driverId: query.driverId,
          customerId: query.customerId,
          category: query.category,
        },
        request.authUser!.permissions,
        pagination,
      ),
    )
  })
}
