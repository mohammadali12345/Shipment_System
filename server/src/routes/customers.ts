import { getCustomerTimeline } from '../services/master/customerTimelineService.js'
import { listCreditNotes } from '../services/finance/creditNoteService.js'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { archivedWhenInactive, assertArchiveRight } from '../utils/recordRights.js'
import { parsePagination, parseSearch } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import * as customerService from '../services/master/customerService.js'
import { customerReceivingContext, lookupCustomers } from '../services/master/customerLookupService.js'
import { canViewFinancialSensitive } from '../auth/resolvePermissions.js'
import { canSeeCustomerMoney, customerMoneyRows, visibleMoney } from '../services/customer/moneySummary.js'
import { MAX_ADDRESS, MAX_NOTE, MAX_REFERENCE, emptyToNull, emptyToUndefined, zMoney, zName, zOptionalPhone, zOptionalText, zPhone, zRatePerKg, zText, zValidDateString, zWholeNumber } from '../utils/inputRules.js'

const emptyToUndef = (v: unknown) => (v === '' || v === null ? undefined : v)

const createCustomerSchema = z.object({
  name: zName(),
  phone: zPhone(),
  address: zOptionalText(MAX_ADDRESS, 'The address'),
  areaId: z.preprocess(emptyToUndef, z.string().uuid().optional()),
  paymentTerms: z.enum(['PREPAID', 'CREDIT', 'SPECIAL_AGREEMENT']).optional(),
  goodsPaymentArrangement: z.enum(['FULL_PAYMENT', 'DEPOSIT_PARTIAL', 'CREDIT_DEBT']).optional(),
  airShippingRatePerKg: z.preprocess(emptyToUndefined, zRatePerKg().optional()),
  seaShippingRatePerKg: z.preprocess(emptyToUndefined, zRatePerKg().optional()),
  landShippingRatePerKg: z.preprocess(emptyToUndefined, zRatePerKg().optional()),
  notes: zOptionalText(MAX_NOTE, 'The notes'),
  paymentRule: z.enum(['PAY_BEFORE_RELEASE', 'PAY_ON_DELIVERY', 'PAY_LATER', 'PARTIAL_ALLOWED']).optional(),
  creditLimit: z.preprocess(emptyToUndef, zMoney({ allowZero: true }).optional()),
  paymentDueDays: z.preprocess(emptyToUndef, zWholeNumber({ max: 365, label: 'The payment due days' }).optional()),
  /** Admin only: a number to use for the customer code, e.g. 200. */
  codeNumber: z.preprocess(emptyToUndef, z.coerce.number().int().min(1).max(99999).optional()),
  clientMutationId: z.string().max(128).optional(),
})

const updateCustomerSchema = createCustomerSchema.omit({ codeNumber: true }).partial().extend({
  status: z.enum(['ACTIVE', 'INACTIVE', 'ON_HOLD', 'BLOCKED']).optional(),
  statusReason: z.string().max(500).nullable().optional(),
  creditLimit: z.preprocess(emptyToNull, zMoney({ allowZero: true }).nullable().optional()),
  paymentDueDays: zWholeNumber({ max: 365, label: 'The payment due days' }).nullable().optional(),
  airShippingRatePerKg: z.preprocess(emptyToNull, zRatePerKg().nullable().optional()),
  seaShippingRatePerKg: z.preprocess(emptyToNull, zRatePerKg().nullable().optional()),
  landShippingRatePerKg: z.preprocess(emptyToNull, zRatePerKg().nullable().optional()),
  defaultCurrencyId: z.string().uuid().optional().nullable(),
})

function stripFinancialDetail<T extends Record<string, unknown>>(detail: T): T {
  const summary = detail.summary as Record<string, unknown> | undefined
  return {
    ...detail,
    account: null,
    accountSummaries: [],
    balancesByCurrency: [],
    ledgerEntries: [],
    collections: [],
    unusedCredit: [],
    summary: summary
      ? {
          ...summary,
          balancesByCurrency: [],
          shippingDueByCurrency: [],
          collectedByCurrency: [],
        }
      : {
          activeShipments: 0,
          totalWeightKg: '0.000',
          shippingDueByCurrency: [],
          collectedByCurrency: [],
          balancesByCurrency: [],
        },
  } as T
}

export async function customerRoutes(app: FastifyInstance) {
  // Customer selection (6 Dec 2026): ranked lookup by name, code or either phone (digits match "70 123" and "70123").
  // No money in the answer: it is used by Turkey staff too.
  app.get('/lookup', { preHandler: [app.authenticate, requirePermission('customers:read')] }, async (request) => {
    const q = z.object({ q: z.string().max(100).optional(), activeOnly: z.enum(['true', 'false']).optional(), limit: z.coerce.number().int().min(1).max(30).optional() }).parse(request.query)
    return serialize({ data: await lookupCustomers(app.prisma, { q: q.q, activeOnly: q.activeOnly !== 'false', limit: q.limit }) })
  })

  // Add Goods: everything already recorded for the chosen customer (orders, merchant orders, goods, shipments), without money.
  app.get('/:id/receiving-context', { preHandler: [app.authenticate, requirePermission('customers:read'), requirePermission('receiving:read')] }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params)
    return serialize(await customerReceivingContext(app.prisma, id))
  })

  app.get('/code-preview', { preHandler: [app.authenticate, requirePermission('customers:read')] }, async () => {
    return serialize({ preview: await customerService.previewCustomerCode(app.prisma) })
  })

  app.get('/code-check', { preHandler: [app.authenticate, requirePermission('customers:write')] }, async (request) => {
    const { number } = z.object({ number: z.coerce.number().int().min(1).max(99999) }).parse(request.query)
    return serialize(await customerService.checkCustomerCodeNumber(app.prisma, number))
  })

  app.get('/duplicate-check', { preHandler: [app.authenticate, requirePermission('customers:read')] }, async (request) => {
    const query = request.query as { phone?: string; name?: string; excludeId?: string }
    return serialize(await customerService.findCustomerDuplicates(app.prisma, query))
  })

  app.get('/', { preHandler: [app.authenticate, requirePermission('customers:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    const result = await customerService.listCustomers(app.prisma, {
      ...pagination,
      search: parseSearch(request),
      status: query.status,
      areaId: query.areaId,
      activeOnly: query.activeOnly === 'true',
      balanceFilter: query.balanceFilter === 'outstanding' || query.balanceFilter === 'clear'
        ? query.balanceFilter
        : undefined,
    })
    const permissions = request.authUser!.permissions
    const seesMoney = canSeeCustomerMoney(permissions)
    const moneyOf = seesMoney ? await customerMoneyRows(app.prisma, result.data.map((c) => c.id)) : null
    const orderCounts = permissions.includes('orders:read') && result.data.length
      ? await app.prisma.customerOrder.groupBy({ by: ['customerId', 'status'], where: { customerId: { in: result.data.map((c) => c.id) } }, _count: { _all: true } })
      : null
    const ordersOf = (id: string) => {
      const live = (orderCounts ?? []).filter((o) => o.customerId === id && o.status !== 'CANCELLED')
      const count = (rows: typeof live) => rows.reduce((t, o) => t + o._count._all, 0)
      return { total: count(live), open: count(live.filter((o) => o.status !== 'COMPLETED')) }
    }
    const data = result.data.map((c) => ({ ...c, ...(orderCounts ? { orders: ordersOf(c.id) } : {}), balance: seesMoney ? c.balance : '', money: moneyOf ? visibleMoney(moneyOf.get(c.id) ?? [], permissions) : null }))
    if (!canViewFinancialSensitive(permissions)) {
      if (result.summary) {
        result.summary = {
          ...result.summary,
          outstandingCustomerCount: 0,
          outstandingByCurrency: [],
        }
      }
    }
    return serialize({ ...result, data })
  })

  app.get('/:id/delete-eligibility', { preHandler: [app.authenticate, requirePermission('customers:write'), requirePermission('records:delete')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await customerService.getCustomerDeleteEligibility(app.prisma, id))
  })

  app.get('/:id', { preHandler: [app.authenticate, requirePermission('customers:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    const detail = await customerService.getCustomerDetail(app.prisma, id)
    if (!canViewFinancialSensitive(request.authUser!.permissions)) {
      return serialize(stripFinancialDetail(detail as Record<string, unknown>))
    }
    return serialize(detail)
  })

  // ─── Customer 360 (read-only) ───
  app.get('/:id/timeline', { preHandler: [app.authenticate, requirePermission('customers:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    const q = request.query as { limit?: string }
    const perms = request.authUser!.permissions
    return serialize(await getCustomerTimeline(app.prisma, id, {
      canSeeMoney: canViewFinancialSensitive(perms),
      canSeeInvoices: perms.includes('invoices:read'),
      limit: q.limit ? Number(q.limit) : undefined,
    }))
  })
  app.get('/:id/credit-notes', { preHandler: [app.authenticate, requirePermission('customers:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize({ data: await listCreditNotes(app.prisma, { customerId: id }) })
  })

  app.post('/', { preHandler: [app.authenticate, requirePermission('customers:write')] }, async (request) => {
    const body = createCustomerSchema.parse(request.body)
    const customer = await customerService.createCustomer(app.prisma, {
      ...body,
      canManageRules: request.authUser!.permissions.includes('customers:override'),
      canChooseCode: request.authUser!.role === 'ADMIN',
      userId: request.authUser!.id,
      clientMutationId: body.clientMutationId,
    })
    return serialize(customer)
  })

  app.patch('/:id', { preHandler: [app.authenticate, requirePermission('customers:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = updateCustomerSchema.parse(request.body)
    if (body.status !== undefined) {
      const current = await app.prisma.customer.findFirst({ where: { id }, select: { status: true } })
      assertArchiveRight(request, { before: current?.status, after: body.status, isArchived: archivedWhenInactive })
    }
    const customer = await customerService.updateCustomer(app.prisma, id, {
      ...body,
      canManageRules: request.authUser!.permissions.includes('customers:override'),
      userId: request.authUser!.id,
    })
    return serialize(customer)
  })

  app.delete('/:id', { preHandler: [app.authenticate, requirePermission('customers:write'), requirePermission('records:delete')] }, async (request) => {
    const { id } = request.params as { id: string }
    await customerService.deleteCustomerSafe(app.prisma, id, request.authUser!.id)
    return serialize({ ok: true })
  })
}
