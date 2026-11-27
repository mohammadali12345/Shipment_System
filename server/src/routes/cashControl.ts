import { cashboxDayStatus, closeCashboxDay, reopenCashboxDay } from '../services/finance/cashboxDayService.js'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission, writeAudit } from '../middleware/auth.js'
import { AppError } from '../utils/errors.js'
import { parseMoneyInput } from '../utils/moneyString.js'
import { parsePagination } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import * as cashControl from '../services/finance/cashControlService.js'
import { runDataChecks } from '../services/finance/dataChecks.js'
import { APPROVAL_THRESHOLDS_KEY, readApprovalThresholds } from '../services/finance/limits.js'
import { REVERSAL_KINDS, listReversals, reverseEvent } from '../services/finance/reversalService.js'

function zMoney(options: { allowZero?: boolean } = {}) {
  return z.string().min(1).transform((val, ctx) => {
    try {
      return parseMoneyInput(val, options)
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

export async function cashControlRoutes(app: FastifyInstance) {
  // ── Reversals (D-1) ────────────────────────────────────────────────────────
  app.post('/reversals', { preHandler: [app.authenticate, requirePermission('finance:reverse')] }, async (request) => {
    const body = z.object({
      kind: z.enum(REVERSAL_KINDS),
      id: z.string().uuid(),
      reason: z.string().max(1000),
    }).parse(request.body)
    return serialize(await reverseEvent(app.prisma, { ...body, actorId: request.authUser!.id, actorRole: request.authUser!.role }))
  })

  app.get('/reversals', { preHandler: [app.authenticate, requirePermission('finance:read')] }, async (request) => {
    const query = request.query as Record<string, string | undefined>
    return serialize(await listReversals(app.prisma, { ...parsePagination(request), kind: query.kind, originalId: query.originalId }))
  })

  // ── Cashbox funding, withdrawals, counts (D-3) ─────────────────────────────
  app.get('/cash/summary', { preHandler: [app.authenticate, requirePermission('finance:read')] }, async () => {
    return serialize({ data: await cashControl.getCashSummary(app.prisma) })
  })

  app.get('/cash/movements', { preHandler: [app.authenticate, requirePermission('finance:read')] }, async (request) => {
    const query = request.query as Record<string, string | undefined>
    return serialize(await cashControl.listCashMovements(app.prisma, { ...parsePagination(request), accountId: query.accountId }))
  })

  app.post('/cash/movements', { preHandler: [app.authenticate, requirePermission('cash:write')] }, async (request) => {
    const body = z.object({
      kind: z.enum(['OPENING_BALANCE', 'OWNER_INJECTION', 'COMPANY_INJECTION', 'OWNER_WITHDRAWAL']),
      accountId: z.string().uuid(),
      amount: zMoney(),
      person: z.string().max(120).optional(),
      reason: z.string().max(1000),
      occurredAt: businessDate.optional(),
      clientMutationId: z.string().max(100).optional(),
      confirmDuplicate: z.boolean().optional(),
    }).parse(request.body)
    return serialize(await cashControl.recordCashMovement(app.prisma, {
      ...body,
      canApprove: request.authUser!.permissions.includes('finance:approve'),
      createdById: request.authUser!.id,
    }))
  })

  app.get('/cash/counts', { preHandler: [app.authenticate, requirePermission('finance:read')] }, async (request) => {
    const query = request.query as Record<string, string | undefined>
    return serialize(await cashControl.listCashCounts(app.prisma, { ...parsePagination(request), accountId: query.accountId, status: query.status }))
  })

  app.post('/cash/counts', { preHandler: [app.authenticate, requirePermission('cash:count')] }, async (request) => {
    const body = z.object({
      accountId: z.string().uuid(),
      countedAmount: zMoney({ allowZero: true }),
      explanation: z.string().max(500).optional(),
      countedAt: businessDate.optional(),
      clientMutationId: z.string().max(100).optional(),
    }).parse(request.body)
    return serialize(await cashControl.recordCashCount(app.prisma, { ...body, createdById: request.authUser!.id }))
  })

  app.post('/cash/counts/:id/decision', { preHandler: [app.authenticate, requirePermission('finance:approve')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ decision: z.enum(['APPROVE', 'REJECT']), note: z.string().max(500).optional() }).parse(request.body)
    return serialize(await cashControl.decideCashCount(app.prisma, {
      countId: id,
      ...body,
      actorId: request.authUser!.id,
      actorRole: request.authUser!.role,
    }))
  })

  // ── Data checks ────────────────────────────────────────────────────────────
  // ─── Daily cashbox closing (owner decisions C1–C6, 27 Nov 2026) ───
  app.get('/cash/days/:accountId', { preHandler: [app.authenticate, requirePermission('finance:read')] }, async (request) => {
    const { accountId } = request.params as { accountId: string }
    return serialize(await cashboxDayStatus(app.prisma, accountId))
  })
  app.post('/cash/days/:accountId/close', { preHandler: [app.authenticate, requirePermission('cash:count')] }, async (request) => {
    const { accountId } = request.params as { accountId: string }
    const body = z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(request.body)
    return serialize(await closeCashboxDay(app.prisma, { accountId, day: body.day, actorId: request.authUser!.id }))
  })
  app.post('/cash/days/:accountId/reopen', { preHandler: [app.authenticate, requirePermission('finance:reverse')] }, async (request) => {
    const { accountId } = request.params as { accountId: string }
    const body = z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().max(500) }).parse(request.body)
    return serialize(await reopenCashboxDay(app.prisma, { accountId, day: body.day, reason: body.reason, actorId: request.authUser!.id, actorRole: request.authUser!.role }))
  })

  app.get('/finance/data-checks', { preHandler: [app.authenticate, requirePermission('finance:sensitive')] }, async () => {
    return serialize(await runDataChecks(app.prisma))
  })

  // ── Approval limits (Admin controlled; nothing is enforced until the Admin sets one) ──
  app.get('/finance/approval-limits', { preHandler: [app.authenticate, requirePermission('finance:read')] }, async () => {
    return serialize({ limits: await readApprovalThresholds(app.prisma) })
  })

  app.put('/finance/approval-limits', { preHandler: [app.authenticate, requirePermission('security:manage')] }, async (request) => {
    const body = z.object({ limits: z.record(z.string().regex(/^[A-Za-z]{3}$/), z.union([zMoney(), z.null()])) }).parse(request.body)
    const before = await readApprovalThresholds(app.prisma)
    const next: Record<string, string> = {}
    for (const [code, amount] of Object.entries(body.limits)) {
      if (amount !== null) next[code.toUpperCase()] = amount
    }
    const currencies = await app.prisma.currency.findMany({ select: { code: true } })
    const known = new Set(currencies.map((c) => c.code.toUpperCase()))
    for (const code of Object.keys(next)) {
      if (!known.has(code)) throw new AppError('UNKNOWN_CURRENCY', `Unknown currency ${code}.`, 422)
    }
    await app.prisma.$transaction(async (tx) => {
      const row = await tx.appSetting.upsert({
        where: { key: APPROVAL_THRESHOLDS_KEY },
        create: { key: APPROVAL_THRESHOLDS_KEY, value: next },
        update: { value: next },
      })
      await writeAudit(tx, { userId: request.authUser!.id, action: 'SETTING_CHANGE', entityType: 'AppSetting', entityId: row.id, beforeJson: before, afterJson: next })
    })
    return serialize({ limits: next })
  })
}
