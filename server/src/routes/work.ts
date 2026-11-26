import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { serialize } from '../utils/serialize.js'
import { getWorkSummary } from '../services/workspace/workQueues.js'

/**
 * Department workspaces: queue counts per area. Read only; each queue is included only when the signed-in person
 * holds its read permission, so the same endpoint serves every role without exposing more than the lists would.
 */
export async function workRoutes(app: FastifyInstance) {
  app.get('/summary', { preHandler: [app.authenticate] }, async (request) => {
    const { area } = z.object({ area: z.enum(['turkey', 'lebanon', 'finance']) }).parse(request.query)
    if (request.authUser!.role === 'DRIVER') return serialize({ area, queues: [] })
    return serialize({ area, queues: await getWorkSummary(app.prisma, area, request.authUser!.permissions, request.authUser!.role) })
  })
}
