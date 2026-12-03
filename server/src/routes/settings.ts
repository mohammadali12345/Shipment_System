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
    const body = z.object({ name: zName(), method: z.enum(['AIR', 'SEA', 'LAND']) }).parse(request.body)
    return serialize(await settingsService.createAirportPort(app.prisma, body, request.authUser!.id))
  })

  app.patch('/airports-ports/:id', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ name: zName().optional(), active: z.boolean().optional() }).parse(request.body)
    return serialize(await settingsService.updateAirportPort(app.prisma, id, body, request.authUser!.id))
  })

  app.patch('/pricing-rules/:id', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({
      ratePerKg: zRatePerKg().optional(),
      active: z.boolean().optional(),
      goodsTypeId: z.string().uuid().nullable().optional(),
    }).parse(request.body)
    return serialize(await settingsService.updatePricingRule(app.prisma, id, body, request.authUser!.id))
  })

  app.post('/pricing-rules', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const body = z.object({
      method: z.enum(['AIR', 'SEA', 'LAND']),
      ratePerKg: zRatePerKg(),
      currencyId: z.string().uuid(),
      goodsTypeId: z.string().uuid().nullable().optional(),
      effectiveFrom: z.string().optional(),
    }).parse(request.body)
    return serialize(await settingsService.createPricingRule(app.prisma, body, request.authUser!.id))
  })

  app.get('/customer-pricing-exceptions', { preHandler: [app.authenticate, requirePermission('settings:read')] }, async (request) => {
    const query = request.query as Record<string, string | undefined>
    const exceptions = await app.prisma.customerPricingException.findMany({
      where: { ...(query.customerId ? { customerId: query.customerId } : {}) },
      include: { customer: { select: { id: true, code: true, name: true } }, goodsType: { select: { id: true, name: true } }, currency: { select: { id: true, code: true } } },
      orderBy: [{ customer: { name: 'asc' } }, { goodsType: { name: 'asc' } }, { method: 'asc' }],
    })
    return serialize(exceptions)
  })

  app.post('/customer-pricing-exceptions', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const body = z.object({
      customerId: z.string().uuid(),
      goodsTypeId: z.string().uuid(),
      method: z.enum(['AIR', 'SEA', 'LAND']),
      ratePerKg: zRatePerKg(),
      currencyId: z.string().uuid(),
    }).parse(request.body)
    const ex = await app.prisma.customerPricingException.upsert({
      where: { customerId_goodsTypeId_method: { customerId: body.customerId, goodsTypeId: body.goodsTypeId, method: body.method } },
      update: { ratePerKg: body.ratePerKg, currencyId: body.currencyId, active: true },
      create: { ...body },
      include: { goodsType: { select: { id: true, name: true } }, currency: { select: { id: true, code: true } } },
    })
    return serialize(ex)
  })

  app.patch('/customer-pricing-exceptions/:id', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ ratePerKg: zRatePerKg().optional(), active: z.boolean().optional() }).parse(request.body)
    const ex = await app.prisma.customerPricingException.update({
      where: { id },
      data: body,
      include: { goodsType: { select: { id: true, name: true } }, currency: { select: { id: true, code: true } } },
    })
    return serialize(ex)
  })

  app.delete('/customer-pricing-exceptions/:id', { preHandler: [app.authenticate, requirePermission('settings:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    await app.prisma.customerPricingException.delete({ where: { id } })
    return { ok: true }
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
