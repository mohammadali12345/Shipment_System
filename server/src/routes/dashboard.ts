import type { FastifyInstance } from 'fastify'
import { requirePermission } from '../middleware/auth.js'
import { serialize } from '../utils/serialize.js'
import { getDashboard } from '../services/analytics/dashboardService.js'
import { getAlerts, getTodayOverview } from '../services/analytics/todayService.js'

export async function dashboardRoutes(app: FastifyInstance) {
  // Real alerts for the bell, limited by permission.
  app.get('/alerts', { preHandler: [app.authenticate] }, async (request) => {
    const { role, permissions } = request.authUser!
    return serialize({ data: await getAlerts(app.prisma, role, permissions) })
  })

  // What this person needs to see first, limited to what their permissions allow.
  app.get('/today', { preHandler: [app.authenticate] }, async (request) => {
    const { role, permissions } = request.authUser!
    if (role === 'DRIVER') return serialize({ role, turkey: null, lebanon: null, drivers: null, money: null, costsThisMonth: null })
    return serialize(await getTodayOverview(app.prisma, role, permissions))
  })

  app.get('/', { preHandler: [app.authenticate] }, async (request) => {
    return serialize(
      await getDashboard(
        app.prisma,
        request.authUser!.role,
        request.authUser!.driverId,
        request.authUser!.permissions,
      ),
    )
  })
}
