import type { FastifyInstance } from 'fastify'
import { requirePermission } from '../middleware/auth.js'
import { serialize } from '../utils/serialize.js'
import { getMoneyOverview } from '../services/analytics/moneyOverviewService.js'

export async function moneyRoutes(app: FastifyInstance) {
  // One read-only snapshot of the company's money, in plain terms.
  app.get('/overview', { preHandler: [app.authenticate, requirePermission('finance:sensitive')] }, async () =>
    serialize(await getMoneyOverview(app.prisma)),
  )
}
