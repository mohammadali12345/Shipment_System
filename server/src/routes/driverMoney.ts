import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { optionalText } from '../utils/optionalText.js'
import { parsePagination } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import { AppError } from '../utils/errors.js'
import { normalizeMoneyString } from '../utils/moneyString.js'
import * as driverFinance from '../services/finance/driverFinance.js'

function zMoney() {
  return z.string().min(1).transform((val, ctx) => {
    try {
      return normalizeMoneyString(val)
    } catch (err) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: err instanceof AppError ? err.message : 'Invalid amount.' })
      return z.NEVER
    }
  })
}

const businessDate = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)), { message: 'Invalid date' })
  .transform((v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00.000Z`) : new Date(v)))

export async function driverMoneyRoutes(app: FastifyInstance) {
  // A driver sees only their own money: cash held, earnings, advances and shortages.
  app.get('/drivers/me/money', { preHandler: [app.authenticate, requirePermission('deliveries:read')] }, async (request) => {
    const driverId = request.authUser!.driverId
    if (!driverId) throw new AppError('FORBIDDEN', 'Your login is not linked to a driver.', 403)
    return serialize(await driverFinance.getDriverMoneyOverview(app.prisma, driverId))
  })

  app.get('/drivers/:id/money', { preHandler: [app.authenticate, requirePermission('handovers:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await driverFinance.getDriverMoneyOverview(app.prisma, id))
  })

  app.get('/handovers/overview', { preHandler: [app.authenticate, requirePermission('handovers:read')] }, async () => {
    return serialize(await driverFinance.listDriverMoneyOverview(app.prisma))
  })

  app.get('/handovers', { preHandler: [app.authenticate, requirePermission('handovers:read')] }, async (request) => {
    const query = request.query as Record<string, string | undefined>
    return serialize(await driverFinance.listHandovers(app.prisma, {
      ...parsePagination(request),
      driverId: query.driverId,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
    }))
  })

  // Hand over: by default the driver gives all the company cash they hold. Keeping earnings or
  // advances back is explicit, needs a reason and the handovers:net permission.
  app.post('/handovers', { preHandler: [app.authenticate, requirePermission('handovers:write')] }, async (request) => {
    const body = z.object({
      driverId: z.string().uuid(),
      cashboxAccountId: z.string().uuid(),
      amountReceived: zMoney().optional(),
      earningsApplied: zMoney().optional(),
      advanceApplied: zMoney().optional(),
      shortage: zMoney().optional(),
      deductionReason: z.string().max(500).optional(),
      shortageReason: z.string().max(500).optional(),
      notes: z.string().max(500).optional(),
      handedOverAt: businessDate.optional(),
      clientMutationId: z.string().max(128).optional(),
    }).parse(request.body)
    return serialize(await driverFinance.recordHandover(app.prisma, {
      ...body,
      createdById: request.authUser!.id,
      canApplyDeductions: request.authUser!.permissions.includes('handovers:net'),
    }))
  })

  const cashLeg = z.object({
    cashboxAccountId: z.string().uuid(),
    amount: zMoney(),
    description: optionalText('Driver money'),
    clientMutationId: z.string().max(128).optional(),
  })

  app.post('/drivers/:id/advances', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = cashLeg.parse(request.body)
    return serialize(await driverFinance.giveDriverAdvance(app.prisma, { ...body, driverId: id, createdById: request.authUser!.id, canApprove: request.authUser!.permissions.includes('finance:approve'), }))
  })

  app.post('/drivers/:id/advance-repayments', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = cashLeg.parse(request.body)
    return serialize(await driverFinance.repayDriverAdvance(app.prisma, { ...body, driverId: id, createdById: request.authUser!.id }))
  })

  app.post('/drivers/:id/earnings-payouts', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = cashLeg.parse(request.body)
    return serialize(await driverFinance.payDriverEarnings(app.prisma, { ...body, driverId: id, createdById: request.authUser!.id, canApprove: request.authUser!.permissions.includes('finance:approve'), }))
  })
}
