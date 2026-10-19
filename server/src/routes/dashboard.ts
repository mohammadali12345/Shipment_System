import type { FastifyInstance } from 'fastify'
import { requirePermission } from '../middleware/auth.js'
import { serialize } from '../utils/serialize.js'
import { getDashboard } from '../services/analytics/dashboardService.js'
import { getAlerts, getTodayOverview } from '../services/analytics/todayService.js'
import { cachedSummary } from '../utils/responseCache.js'
import { env } from '../config/env.js'

export async function dashboardRoutes(app: FastifyInstance) {
  // Home and the bell are summaries: a few seconds old is fine, and any saved change empties the cache at once.
  const ttl = env.DASHBOARD_CACHE_SECONDS
  const who = (u: { id: string; role: string; driverId?: string | null; permissions: string[] }) => `${u.role}:${u.driverId ?? ''}:${[...u.permissions].sort().join(',')}`
  // Real alerts for the bell, limited by permission.
  app.get('/alerts', { preHandler: [app.authenticate] }, async (request) => {
    const { role, permissions } = request.authUser!
    return serialize({ data: await cachedSummary(`alerts:${who(request.authUser!)}`, ttl, () => getAlerts(app.prisma, role, permissions)) })
  })

  // What this person needs to see first, limited to what their permissions allow.
  app.get('/today', { preHandler: [app.authenticate] }, async (request) => {
    const { role, permissions } = request.authUser!
    if (role === 'DRIVER') return serialize({ role, turkey: null, lebanon: null, drivers: null, money: null, costsThisMonth: null })
    return serialize(await cachedSummary(`today:${who(request.authUser!)}`, ttl, () => getTodayOverview(app.prisma, role, permissions)))
  })

  app.get('/', { preHandler: [app.authenticate] }, async (request) => {
    const u = request.authUser!
    return serialize(await cachedSummary(`dashboard:${who(u)}`, ttl, () => getDashboard(app.prisma, u.role, u.driverId, u.permissions)))
  })
}
