import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { archivedWhenNotActive, assertArchiveRight } from '../utils/recordRights.js'
import { parsePagination, parseSearch } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import * as driverService from '../services/master/driverService.js'
import { MAX_ADDRESS, MAX_NOTE, MAX_REFERENCE, emptyToNull, emptyToUndefined, zMoney, zName, zOptionalPhone, zOptionalText, zPhone, zRatePerKg, zText, zValidDateString, zWholeNumber } from '../utils/inputRules.js'

const createDriverSchema = z.object({
  name: zName(),
  phone: zPhone(),
  areaIds: z.array(z.string().uuid()).min(1).max(100),
  notes: zOptionalText(MAX_NOTE, 'The notes'),
  defaultDeliveryEarning: z.preprocess(emptyToUndefined, zMoney({ allowZero: true }).optional()),
})

const updateDriverSchema = createDriverSchema.partial().extend({
  status: z.enum(['ACTIVE', 'UNAVAILABLE', 'OFF_DUTY']).optional(),
})

export async function driverRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [app.authenticate, requirePermission('drivers:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    return serialize(await driverService.listDrivers(app.prisma, {
      ...pagination,
      search: parseSearch(request),
      status: query.status,
      areaId: query.areaId,
    }))
  })

  app.get('/:id/delete-eligibility', { preHandler: [app.authenticate, requirePermission('drivers:write'), requirePermission('records:delete')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await driverService.getDriverDeleteEligibility(app.prisma, id))
  })

  app.get('/:id', { preHandler: [app.authenticate, requirePermission('drivers:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await driverService.getDriverDetail(app.prisma, id))
  })

  app.post('/', { preHandler: [app.authenticate, requirePermission('drivers:write')] }, async (request) => {
    const body = createDriverSchema.parse(request.body)
    const driver = await driverService.createDriver(app.prisma, {
      ...body,
      userId: request.authUser!.id,
    })
    return serialize(driver)
  })

  app.patch('/:id', { preHandler: [app.authenticate, requirePermission('drivers:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = updateDriverSchema.parse(request.body)
    if (body.status !== undefined) {
      const current = await app.prisma.driver.findUnique({ where: { id }, select: { status: true } })
      assertArchiveRight(request, { before: current?.status, after: body.status, isArchived: archivedWhenNotActive })
    }
    const driver = await driverService.updateDriver(app.prisma, id, {
      ...body,
      userId: request.authUser!.id,
    })
    return serialize(driver)
  })

  app.delete('/:id', { preHandler: [app.authenticate, requirePermission('drivers:write'), requirePermission('records:delete')] }, async (request) => {
    const { id } = request.params as { id: string }
    await driverService.deleteDriverSafe(app.prisma, id, request.authUser!.id)
    return serialize({ ok: true })
  })
}
