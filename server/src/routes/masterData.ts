import { listExpenseCategories } from '../services/master/settingsService.js'
import { getGoodsCommissionDefault, getTransferFeeDefault } from '../services/master/settingsService.js'
import type { FastifyInstance } from 'fastify'
import { requirePermission } from '../middleware/auth.js'
import { parsePagination, parseSearch } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'

export async function masterDataRoutes(app: FastifyInstance) {
  app.get('/areas', { preHandler: [app.authenticate, requirePermission('customers:read')] }, async () => {
    return serialize(await app.prisma.area.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } }))
  })

  app.get('/goods-types', { preHandler: [app.authenticate, requirePermission('receiving:read')] }, async () => {
    return serialize(await app.prisma.goodsType.findMany({ where: { active: true }, orderBy: { name: 'asc' } }))
  })

  // Currency codes are not sensitive and every form that handles money needs them (receiving, shipments, expenses),
  // so any signed-in user may read the list. Without it Turkey and Lebanon staff saw "No currency configured".
  app.get('/currencies', { preHandler: [app.authenticate] }, async () => {
    return serialize(await app.prisma.currency.findMany({ where: { active: true }, orderBy: { code: 'asc' } }))
  })

  // The standard commission on goods the company funds, so the receiving screen can pre-fill it.
  app.get('/goods-commission', { preHandler: [app.authenticate] }, async () => {
    return { percent: await getGoodsCommissionDefault(app.prisma) }
  })

  // The standard money-transfer fee charged to customers, so the goods and payment screens can pre-fill it.
  app.get('/transfer-fee', { preHandler: [app.authenticate] }, async () => {
    return { percent: await getTransferFeeDefault(app.prisma) }
  })

  // Every form that records an expense needs the category list, so any signed-in user may read it.
  // Company-loss categories (system only) are left out of the pickers unless a filter asks for every category.
  app.get('/expense-categories', { preHandler: [app.authenticate] }, async (request) => {
    const all = (request.query as { includeSystem?: string }).includeSystem === 'true'
    return serialize(all ? await app.prisma.expenseCategoryDef.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }) : await listExpenseCategories(app.prisma))
  })

  app.get('/airports-ports', { preHandler: [app.authenticate, requirePermission('loads:read')] }, async () => {
    return serialize(await app.prisma.airportPort.findMany({ where: { active: true }, orderBy: { name: 'asc' } }))
  })

  app.get('/pricing-rules', { preHandler: [app.authenticate, requirePermission('shipments:read')] }, async () => {
    return serialize(await app.prisma.pricingRule.findMany({
      where: { active: true },
      include: { currency: true },
      orderBy: { method: 'asc' },
    }))
  })
}
