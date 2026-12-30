import { dayBound } from '../utils/businessDay.js'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { driverScope } from '../utils/driverScope.js'
import { requirePermission } from '../middleware/auth.js'
import { humanizeKey, optionalText } from '../utils/optionalText.js'
import { parsePagination } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import * as financeService from '../services/finance/financeService.js'
import { getAccountBalance } from '../services/finance/ledger.js'
import { cashboxAllowed } from '../services/finance/cashbox.js'
import { checkedTransferFee } from '../services/master/settingsService.js'
import { AppError } from '../utils/errors.js'
import { normalizeMoneyString } from '../utils/moneyString.js'
import { money } from '../utils/decimal.js'
import { zBusinessDate as zSharedBusinessDate, zOptionalText as zOptText, zText as zTxt } from '../utils/inputRules.js'

function zMoneyAmount() {
  return z.string().min(1).transform((val, ctx) => {
    try {
      return normalizeMoneyString(val)
    } catch (err) {
      const message = err instanceof AppError ? err.message : 'Invalid amount.'
      ctx.addIssue({ code: z.ZodIssueCode.custom, message })
      return z.NEVER
    }
  })
}

/** Settlement submitted amount may be zero when the account has no outstanding holding balance. */
function zSettlementSubmittedAmount() {
  return z.string().min(1).transform((val, ctx) => {
    const cleaned = val.trim().replace(/,/g, '').replace(/\s/g, '')
    if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid amount.' })
      return z.NEVER
    }
    const normalized = money(cleaned)
    if (normalized.lt(0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Amount must be zero or greater.' })
      return z.NEVER
    }
    return normalized.toFixed(2)
  })
}

/** A real day, not before 2020 and not more than a day ahead (Beirut time). */
function zBusinessDate() {
  return zSharedBusinessDate({ maxFutureDays: 1, label: 'The date' })
}

const CASHBOX_PICKER_PERMISSIONS = [
  'collections:write',
  'handovers:write',
  'expenses:write',
  'finance:write',
  'accounts:read',
  'receiving:write',
] as const

export async function financeRoutes(app: FastifyInstance) {
  // Cashboxes a user may choose when money is received or paid. Office staff see their own office.
  app.get('/cashboxes', { preHandler: [app.authenticate] }, async (request) => {
    const { role, permissions } = request.authUser!
    if (role === 'DRIVER' || !CASHBOX_PICKER_PERMISSIONS.some((p) => permissions.includes(p))) {
      throw new AppError('FORBIDDEN', 'You do not have permission to see cashboxes.', 403)
    }
    const office = role === 'TURKEY_OPERATIONS' ? 'Turkey' : role === 'LEBANON_OPERATIONS' ? 'Lebanon' : null
    // Customers always pay into the Lebanon cashbox and merchants are always paid from Turkey (owner, 30 Dec 2026).
    const rule = z.enum(['CUSTOMER_PAYS', 'MERCHANT_PAID']).optional().parse((request.query as Record<string, string | undefined>).for || undefined)
    const everyCashbox = await app.prisma.account.findMany({
      where: { type: 'INTERNAL', status: 'ACTIVE' },
      include: { currency: true },
      orderBy: { createdAt: 'asc' },
    })
    // Show an office its own cashboxes. If none are labelled for that office, show all of them
    // rather than leaving staff with an empty list.
    const ownOffice = office
      ? everyCashbox.filter((a) => a.label?.toLowerCase().includes(office.toLowerCase()))
      : everyCashbox
    const accounts = rule
      ? everyCashbox.filter((a) => cashboxAllowed(a.label, rule))
      : ownOffice.length > 0 ? ownOffice : everyCashbox
    const mine = new Set((ownOffice.length > 0 ? ownOffice : everyCashbox).map((a) => a.id))
    const rows = await Promise.all(
      accounts.map(async (a) => ({
        id: a.id,
        name: a.label?.trim() || 'Cashbox',
        currency: { id: a.currency.id, code: a.currency.code, name: a.currency.name },
        // Staff of one office choose the other office's cashbox by name only: how much is in it stays hidden.
        balance: mine.has(a.id) ? (await getAccountBalance(app.prisma, a.id)).balance.toFixed(2) : null,
      })),
    )
    return serialize({ data: rows })
  })

  app.get('/collections', { preHandler: [app.authenticate, requirePermission('collections:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    const driverId = driverScope(request) ?? query.driverId

    return serialize(await financeService.listCollections(app.prisma, {
      ...pagination,
      search: query.search,
      deliveryId: query.deliveryId,
      shipmentId: query.shipmentId,
      customerId: query.customerId,
      driverId,
      currencyId: query.currencyId,
      collectedFrom: query.collectedFrom ? new Date(query.collectedFrom) : undefined,
      collectedTo: query.collectedTo ? new Date(query.collectedTo) : undefined,
    }))
  })

  app.post('/collections', { preHandler: [app.authenticate, requirePermission('collections:write')] }, async (request) => {
    const body = z.object({
      deliveryId: z.string().uuid(),
      amount: zMoneyAmount(),
      paymentMethod: zTxt({ min: 1, max: 40, label: 'The payment method' }),
      reference: zOptText(100, 'The reference'),
      notes: zOptText(500, 'The notes'),
      clientMutationId: z.string().max(128).optional(),
      cashboxAccountId: z.string().uuid().optional(),
      /** The customer intentionally pays more than is left: keep the extra as an advance (customer credit). */
      confirmAdvance: z.boolean().optional(),
    }).parse(request.body)
    const collection = await financeService.recordCollection(app.prisma, {
      ...body,
      createdById: request.authUser!.id,
      actingDriverId: driverScope(request),
    })
    return serialize(collection)
  })

  app.get('/accounts', { preHandler: [app.authenticate, requirePermission('accounts:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    const outstanding = query.outstanding === 'true' ? true : query.outstanding === 'false' ? false : undefined
    return serialize(await financeService.listAccounts(app.prisma, {
      ...pagination,
      type: query.type,
      search: query.search,
      outstanding,
      currencyId: query.currencyId,
    }))
  })

  app.get('/accounts/:id', { preHandler: [app.authenticate, requirePermission('accounts:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    const account = await app.prisma.account.findUnique({
      where: { id },
      include: { currency: true, customer: true, merchant: true, driver: true, employee: true },
    })
    if (!account) throw new (await import('../utils/errors.js')).AppError('ACCOUNT_NOT_FOUND', 'Account not found.', 404)
    const balance = await getAccountBalance(app.prisma, id)
    return serialize({ ...account, balance: balance.balance.toFixed(2) })
  })

  app.get('/accounts/:id/ledger', { preHandler: [app.authenticate, requirePermission('accounts:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    return serialize(await financeService.getAccountLedger(app.prisma, id, {
      ...pagination,
      entryType: query.entryType,
      from: dayBound(query.from, 'from'),
      to: dayBound(query.to, 'to'),
    }))
  })

  app.post('/payments', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const body = z.object({
      accountId: z.string().uuid(),
      amount: zMoneyAmount(),
      paymentMethod: zTxt({ min: 1, max: 40, label: 'The payment method' }),
      reference: zOptText(100, 'The reference'),
      notes: zOptText(500, 'The notes'),
      clientMutationId: z.string().max(128).optional(),
      cashboxAccountId: z.string().uuid().optional(),
      appliesTo: z.enum(['SHIPPING', 'GOODS']).optional(),
      allowCredit: z.boolean().optional(),
      transferFee: z.string().regex(/^\d+(\.\d{1,2})?$/, 'The transfer fee must be a positive number').optional(),
      feeBorneBy: z.enum(['CUSTOMER', 'COMPANY']).optional(),
      /** Transfer fee percent added on top of what a customer pays (the standard one, or any for an Admin). */
      addFeePercent: z.union([z.string(), z.number()]).optional(),
    }).parse(request.body)
    const addFeePercent = await checkedTransferFee(app.prisma, body.addFeePercent, request.authUser!.permissions)
    const target = await app.prisma.account.findUnique({ where: { id: body.accountId }, select: { type: true } })
    if (target?.type === 'CUSTOMER' && !body.appliesTo) {
      throw new AppError('APPLIES_TO_REQUIRED', 'Say whether this payment is for Shipping or for Goods.', 422)
    }
    return serialize(await financeService.recordPayment(app.prisma, {
      ...body,
      addFeePercent,
      canApprove: request.authUser!.permissions.includes('finance:approve'),
      createdById: request.authUser!.id,
    }))
  })

  app.post('/charges', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const body = z.object({
      accountId: z.string().uuid(),
      amount: zMoneyAmount(),
      description: optionalText('Additional charge'),
      type: z.enum(['SHIPPING_CHARGE', 'GOODS_CHARGE', 'ADDITIONAL_FEE']).optional(),
      referenceType: z.enum(['SHIPMENT', 'MANUAL']).optional(),
      referenceId: z.string().uuid().optional(),
      clientMutationId: z.string().max(128).optional(),
    }).parse(request.body)
    return serialize(await financeService.recordCharge(app.prisma, {
      ...body,
      createdById: request.authUser!.id,
    }))
  })

  app.get('/expenses', { preHandler: [app.authenticate, requirePermission('expenses:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    const loadLinked = query.loadLinked === 'true' ? true : query.loadLinked === 'false' ? false : undefined
    return serialize(await financeService.listExpenses(app.prisma, {
      ...pagination,
      search: query.search,
      loadId: query.loadId,
      category: query.category,
      currencyId: query.currencyId,
      merchantId: query.merchantId,
      driverId: query.driverId,
      employeeId: query.employeeId,
      office: query.office,
      loadLinked,
      role: request.authUser!.role,
      from: dayBound(query.from, 'from'),
      to: dayBound(query.to, 'to'),
    }))
  })

  app.post('/expenses', { preHandler: [app.authenticate, requirePermission('expenses:write')] }, async (request) => {
    const body = z.object({
      categoryId: z.string().uuid().optional(),
      category: z.enum([
        'INTERNATIONAL_FREIGHT', 'TURKEY_TRUCKING', 'CUSTOMS', 'AIRWAY_BILL', 'DRIVER_COST',
        'PACKAGING', 'HANDLING', 'TAPE', 'WAREHOUSE', 'MAINTENANCE', 'MISCELLANEOUS', 'OTHER',
      ]).optional(),
      office: z.enum(['TURKEY', 'LEBANON', 'COMPANY']).optional(),
      expenseType: z.enum(['FIXED', 'VARIABLE']).optional(),
      isRecurring: z.boolean().optional(),
      recurrenceDay: z.number().int().min(1).max(31).optional(),
      amount: zMoneyAmount(),
      currencyId: z.string().uuid(),
      expenseDate: zBusinessDate(),
      description: optionalText(''),
      loadId: z.string().uuid().optional(),
      merchantId: z.string().uuid().optional(),
      driverId: z.string().uuid().optional(),
      employeeId: z.string().uuid().optional(),
      reference: zOptText(100, 'The reference'),
      notes: zOptText(500, 'The notes'),
      clientMutationId: z.string().max(128).optional(),
      cashboxAccountId: z.string().uuid().optional(),
    }).parse(request.body)
    return serialize(await financeService.createExpense(app.prisma, {
      ...body,
      description: body.description || (body.category ? humanizeKey(body.category) : 'Expense'),
      expenseDate: body.expenseDate,
      canApprove: request.authUser!.permissions.includes('finance:approve'),
      createdById: request.authUser!.id,
      role: request.authUser!.role,
    }))
  })

  app.get('/debts', { preHandler: [app.authenticate, requirePermission('accounts:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    const direction =
      query.direction === 'OWES_US' || query.direction === 'WE_OWE' ? query.direction : undefined
    return serialize(await financeService.listOutstandingDebts(app.prisma, {
      ...pagination,
      accountType: query.accountType,
      direction,
      search: query.search,
      currencyId: query.currencyId,
    }))
  })

  app.get('/settlements', { preHandler: [app.authenticate, requirePermission('settlements:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    return serialize(await financeService.listSettlements(app.prisma, {
      ...pagination,
      search: query.search,
      accountId: query.accountId,
      accountType: query.accountType,
      status: query.status,
      currencyId: query.currencyId,
      from: dayBound(query.from, 'from'),
      to: dayBound(query.to, 'to'),
    }))
  })

  app.post('/settlements', { preHandler: [app.authenticate, requirePermission('settlements:write')] }, async (request) => {
    const body = z.object({
      accountId: z.string().uuid(),
      submittedAmount: zSettlementSubmittedAmount(),
      notes: zOptText(500, 'The notes'),
      settledAt: z.string().datetime().optional(),
      clientMutationId: z.string().max(128).optional(),
    }).parse(request.body)
    return serialize(await financeService.createSettlement(app.prisma, {
      ...body,
      settledAt: body.settledAt ? new Date(body.settledAt) : undefined,
      createdById: request.authUser!.id,
    }))
  })

  app.post('/advances', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const body = z.object({
      employeeAccountId: z.string().uuid(),
      amount: zMoneyAmount(),
      description: optionalText('Advance'),
      clientMutationId: z.string().max(128).optional(),
      cashboxAccountId: z.string().uuid(),
    }).parse(request.body)
    return serialize(await financeService.recordAdvance(app.prisma, {
      ...body,
      canApprove: request.authUser!.permissions.includes('finance:approve'),
      createdById: request.authUser!.id,
    }))
  })

  app.post('/repayments', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const body = z.object({
      employeeAccountId: z.string().uuid(),
      amount: zMoneyAmount(),
      description: optionalText('Advance paid back'),
      clientMutationId: z.string().max(128).optional(),
      cashboxAccountId: z.string().uuid(),
    }).parse(request.body)
    return serialize(await financeService.recordRepayment(app.prisma, {
      ...body,
      createdById: request.authUser!.id,
    }))
  })

  app.post('/transfers', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const body = z.object({
      fromAccountId: z.string().uuid(),
      toAccountId: z.string().uuid(),
      amount: zMoneyAmount(),
      feeAmount: zMoneyAmount().optional(),
      feeDescription: zOptText(200, 'The fee description'),
      reference: zOptText(100, 'The reference'),
      notes: zOptText(500, 'The notes'),
      transferredAt: z.string().datetime().optional(),
      clientMutationId: z.string().max(128).optional(),
    }).parse(request.body)
    return serialize(await financeService.createTransfer(app.prisma, {
      ...body,
      canApprove: request.authUser!.permissions.includes('finance:approve'),
      createdById: request.authUser!.id,
    }))
  })

  // ── Merchant payables (what the company owes merchants per customer) ────────
  app.get('/finance/merchant-payables', { preHandler: [app.authenticate, requirePermission('finance:read')] }, async () => {
    return serialize(await financeService.getMerchantPayables(app.prisma))
  })

  // ── Daily cashbox view ─────────────────────────────────────────────────────
  app.get('/finance/cashboxes/:accountId/daily', { preHandler: [app.authenticate, requirePermission('finance:read')] }, async (request) => {
    const { accountId } = request.params as { accountId: string }
    const q = request.query as Record<string, string | undefined>
    return serialize(await financeService.getDailyCashbox(app.prisma, accountId, {
      from: q.from ? new Date(q.from) : undefined,
      to: q.to ? new Date(q.to) : undefined,
    }))
  })

  // ── Office expense report ─────────────────────────────────────────────────
  app.get('/finance/office-expenses', { preHandler: [app.authenticate, requirePermission('finance:sensitive')] }, async (request) => {
    const q = request.query as Record<string, string | undefined>
    return serialize(await financeService.getOfficeExpenseReport(app.prisma, {
      office: q.office as 'TURKEY' | 'LEBANON' | undefined,
      expenseType: q.expenseType as 'FIXED' | 'VARIABLE' | undefined,
      from: dayBound(q.from, 'from'),
      to: dayBound(q.to, 'to'),
    }))
  })
}
