import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { serialize } from '../utils/serialize.js'
import * as settingsService from '../services/master/settingsService.js'
import { zName, zRatePerKg } from '../utils/inputRules.js'

export async function settingsRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [app.authenticate, requirePermission('settings:read')] }, async () => {
    return serialize(await settingsService.getSettingsBundle(app.prisma))
  })

  app.patch('/general/:key', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const { key } = request.params as { key: string }
    const body = z.object({ value: z.unknown().refine((v) => JSON.stringify(v ?? null).length <= 10000, 'This setting is too large.') }).parse(request.body)
    return serialize(
      await settingsService.upsertAppSetting(app.prisma, key, body.value, request.authUser!.id),
    )
  })

  app.post('/areas', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const body = z.object({ name: zName() }).parse(request.body)
    return serialize(await settingsService.createArea(app.prisma, body.name, request.authUser!.id))
  })

  app.patch('/areas/:id', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ name: zName().optional(), active: z.boolean().optional() }).parse(request.body)
    return serialize(await settingsService.updateArea(app.prisma, id, body, request.authUser!.id))
  })

  app.post('/expense-categories', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const body = z.object({ name: zName('The name', 60) }).parse(request.body)
    return serialize(await settingsService.createExpenseCategory(app.prisma, body.name, request.authUser!.id))
  })

  app.patch('/expense-categories/:id', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ name: zName('The name', 60).optional(), active: z.boolean().optional() }).parse(request.body)
    return serialize(await settingsService.updateExpenseCategory(app.prisma, id, body, request.authUser!.id))
  })

  app.post('/goods-types', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const body = z.object({ name: zName() }).parse(request.body)
    return serialize(await settingsService.createGoodsType(app.prisma, body.name, request.authUser!.id))
  })

  app.patch('/goods-types/:id', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ name: zName().optional(), active: z.boolean().optional() }).parse(request.body)
    return serialize(await settingsService.updateGoodsType(app.prisma, id, body, request.authUser!.id))
  })

  app.post('/airports-ports', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const body = z.object({ name: zName(), method: z.enum(['AIR', 'SEA']) }).parse(request.body)
    return serialize(await settingsService.createAirportPort(app.prisma, body, request.authUser!.id))
  })

  app.patch('/airports-ports/:id', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ name: zName().optional(), active: z.boolean().optional() }).parse(request.body)
    return serialize(await settingsService.updateAirportPort(app.prisma, id, body, request.authUser!.id))
  })

  app.patch('/pricing-rules/:id', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ ratePerKg: zRatePerKg().optional(), active: z.boolean().optional() }).parse(request.body)
    return serialize(await settingsService.updatePricingRule(app.prisma, id, body, request.authUser!.id))
  })

  app.patch('/currencies/:id', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z
      .object({
        name: zName().optional(),
        symbol: z.string().max(8).nullable().optional(),
        active: z.boolean().optional(),
      })
      .parse(request.body)
    return serialize(await settingsService.updateCurrency(app.prisma, id, body, request.authUser!.id))
  })

  app.patch('/number-sequences/:id', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ prefix: z.string().min(1).max(12) }).parse(request.body)
    return serialize(
      await settingsService.updateNumberSequencePrefix(app.prisma, id, body.prefix, request.authUser!.id),
    )
  })
}
