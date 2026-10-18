import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { archivedWhenInactive, assertArchiveRight } from '../utils/recordRights.js'
import { parsePagination, parseSearch } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import * as merchantService from '../services/master/merchantService.js'
import { MAX_ADDRESS, MAX_NOTE, MAX_REFERENCE, emptyToNull, emptyToUndefined, zMoney, zName, zOptionalPhone, zOptionalText, zPhone, zRatePerKg, zText, zValidDateString, zWholeNumber } from '../utils/inputRules.js'

export async function merchantRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [app.authenticate, requirePermission('merchants:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    return serialize(await merchantService.listMerchants(app.prisma, {
      ...pagination,
      search: parseSearch(request),
      status: query.status,
      merchantType: query.merchantType,
    }))
  })

  app.get('/:id/delete-eligibility', { preHandler: [app.authenticate, requirePermission('merchants:write'), requirePermission('records:delete')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await merchantService.getMerchantDeleteEligibility(app.prisma, id))
  })

  app.get('/:id', { preHandler: [app.authenticate, requirePermission('merchants:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await merchantService.getMerchantDetail(app.prisma, id))
  })

  app.post('/', { preHandler: [app.authenticate, requirePermission('merchants:write')] }, async (request) => {
    const body = z.object({
      name: zName(),
      phone: zOptionalPhone(),
      address: zOptionalText(MAX_ADDRESS, 'The address'),
      notes: zOptionalText(MAX_NOTE, 'The notes'),
      merchantType: z.enum(['MERCHANT', 'SUPPLIER', 'TRADER']).optional(),
    }).parse(request.body)
    return serialize(await merchantService.createMerchant(app.prisma, {
      ...body,
      userId: request.authUser!.id,
    }))
  })

  app.patch('/:id', { preHandler: [app.authenticate, requirePermission('merchants:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({
      name: zName().optional(),
      phone: zOptionalPhone(),
      address: zOptionalText(MAX_ADDRESS, 'The address'),
      notes: zOptionalText(MAX_NOTE, 'The notes'),
      status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
      merchantType: z.enum(['MERCHANT', 'SUPPLIER', 'TRADER']).optional(),
    }).parse(request.body)
    if (body.status !== undefined) {
      const current = await app.prisma.merchant.findUnique({ where: { id }, select: { status: true } })
      assertArchiveRight(request, { before: current?.status, after: body.status, isArchived: archivedWhenInactive })
    }
    return serialize(await merchantService.updateMerchant(app.prisma, id, {
      ...body,
      userId: request.authUser!.id,
    }))
  })

  app.delete('/:id', { preHandler: [app.authenticate, requirePermission('merchants:write'), requirePermission('records:delete')] }, async (request) => {
    const { id } = request.params as { id: string }
    await merchantService.deleteMerchantSafe(app.prisma, id, request.authUser!.id)
    return serialize({ ok: true })
  })
}
