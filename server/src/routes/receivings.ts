import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { checkedTransferFee, getGoodsCommissionDefault } from '../services/master/settingsService.js'
import { requirePermission } from '../middleware/auth.js'
import { parsePagination, parseSearch } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import * as receivingService from '../services/operations/receivingService.js'
import { syncOrdersOfReceiving } from '../services/operations/customerOrderService.js'
import { notifyGoodsReceived } from '../services/notifications/whatsapp.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
import { GOODS_REFUND_ROLES, closeGoodsRefund, createGoodsReturn, decideGoodsRefund, listGoodsReturns, reopenGoodsRefund, settleGoodsRefund, updateGoodsReturnPhysical } from '../services/finance/goodsReturnService.js'
import { reverseEvent } from '../services/finance/reversalService.js'
import { customerOverrideFrom } from '../utils/customerOverride.js'
import { normalizeMoneyString } from '../utils/moneyString.js'
import { AppError } from '../utils/errors.js'
import { MAX_ADDRESS, MAX_NOTE, MAX_REFERENCE, emptyToNull, emptyToUndefined, zMoney, zName, zOptionalPhone, zOptionalText, zPhone, zRatePerKg, zText, zValidDateString, zWholeNumber } from '../utils/inputRules.js'

const createReceivingSchema = z.object({
  customerId: z.string().uuid(),
  merchantId: z.string().uuid(),
  goodsTypeId: z.string().uuid(),
  description: z.preprocess(
    (v) => (typeof v === 'string' && v.trim().length > 0 ? v.trim() : 'Goods received'),
    z.string().min(1),
  ),
  parcels: zWholeNumber({ min: 1, max: 100000, label: 'Parcels' }),
  pieces: zWholeNumber({ min: 1, max: 1000000, label: 'Pieces' }),
  weightKg: z.string().max(30).optional(),
  goodsInvoiceValue: z.string().max(30).optional(),
  noGoodsValue: z.boolean().optional(),
  goodsCurrencyId: z.string().uuid(),
  goodsPaymentStatus: z.enum(['UNCONFIRMED', 'UNPAID', 'PARTIAL', 'PAID']).optional(),
  goodsPaymentArrangement: z.enum(['FULL_PAYMENT', 'DEPOSIT_PARTIAL', 'CREDIT_DEBT']).optional(),
  goodsAmountPaid: z.preprocess(emptyToUndefined, zMoney({ allowZero: true }).optional()),
  externalDocumentNumber: zOptionalText(MAX_REFERENCE, 'The document number'),
  // A full ISO date-time or a date-only value (HTML date input): a real day, not before 2020, not in the future.
  receivedAt: z.preprocess(emptyToUndefined, zValidDateString({ maxFutureDays: 1, label: 'The received date' }).optional()),
  notes: zOptionalText(MAX_NOTE, 'The notes'),
  packageBagNumber: zOptionalText(MAX_REFERENCE, 'The package number'),
  referenceAirportNumber: zOptionalText(MAX_REFERENCE, 'The reference number'),
  clientMutationId: z.string().max(128).optional(),
  /** Refuse with POSSIBLE_DUPLICATE when the same goods seem to be recorded already (the form asks, then sends false). */
  duplicateCheck: z.boolean().optional(),
  /** Link this receiving to an open merchant order (pre-arrival order fulfilment). */
  merchantOrderId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
  /** Link to a customer order directly (an order does not need a merchant order). */
  customerOrderId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
  /** Multi-customer lines. When present, each customer's portion is described here. */
  lines: z.array(z.object({
    customerId: z.string().uuid(),
    goodsTypeId: z.string().uuid().nullable().optional(),
    description: zOptionalText(500, 'The description'),
    pieces: zWholeNumber({ min: 1, max: 1000000, label: 'Pieces' }),
    weightKg: z.string().max(30).optional(),
    goodsInvoiceValue: z.string().max(30).optional(),
    noGoodsValue: z.boolean().optional(),
    goodsCurrencyId: z.string().uuid(),
    /** Acceptance audit D10: the merchant this line's goods came from (null = the receiving's merchant). */
    merchantId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
    /** Shared carton: the order this customer's goods belong to. */
    merchantOrderId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
    customerOrderId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
  })).min(1).max(50).optional(),
})

const createShipmentSchema = z.object({
  method: z.enum(['AIR', 'SEA', 'LAND']),
  shippingCurrencyId: z.string().uuid(),
  deliveryFee: z.string().optional(),
  additionalFees: z.string().optional(),
  discount: z.string().optional(),
  manualRateOverride: z.boolean().optional(),
  manualRateOverrideReason: z.string().optional(),
  shippingRatePerKg: z.string().optional(),
  clientMutationId: z.string().max(128).optional(),
  overrideReason: z.string().max(500).optional(),
  /** For multi-customer receivings: which line to create a shipment for. */
  lineId: z.string().uuid().optional(),
})

const receivingLineSchema = z.object({
  customerId: z.string().uuid(),
  goodsTypeId: z.string().uuid().nullable().optional(),
  description: zOptionalText(500, 'The description'),
  pieces: zWholeNumber({ min: 1, max: 1000000, label: 'Pieces' }),
  weightKg: z.string().max(30).optional(),
  goodsInvoiceValue: z.string().max(30).optional(),
  noGoodsValue: z.boolean().optional(),
  goodsCurrencyId: z.string().uuid(),
  merchantId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
})

export async function receivingRoutes(app: FastifyInstance) {
  // ─── Merchant goods returns and refunds (owner decisions 26 Nov 2026) ───
  const canDecide = (role: string) => (GOODS_REFUND_ROLES as readonly string[]).includes(role)
  const refundRoleOnly = (role: string) => {
    if (!canDecide(role)) throw new AppError('FORBIDDEN', 'Only the Admin or the Owner can decide or record goods refunds.', 403)
  }
  app.get('/goods-returns', { preHandler: [app.authenticate, requirePermission('customers:read')] }, async (request) => {
    const q = z.object({ customerId: z.string().uuid().optional(), merchantId: z.string().uuid().optional(), open: z.enum(['true', 'false']).optional(), pending: z.enum(['true', 'false']).optional() }).parse(request.query)
    return serialize({ data: await listGoodsReturns(app.prisma, { customerId: q.customerId, merchantId: q.merchantId, openClaimsOnly: q.open === 'true', pendingOnly: q.pending === 'true' }), canDecide: canDecide(request.authUser!.role), canSettle: canDecide(request.authUser!.role) || request.authUser!.role === 'FINANCE' })
  })
  app.get('/:id/goods-returns', { preHandler: [app.authenticate, requirePermission('receiving:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize({ data: await listGoodsReturns(app.prisma, { receivingId: id }), canDecide: canDecide(request.authUser!.role), canSettle: canDecide(request.authUser!.role) || request.authUser!.role === 'FINANCE' })
  })
  app.post('/:id/goods-returns', { preHandler: [app.authenticate, requirePermission('receiving:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({
      receivingLineId: z.string().uuid().nullable().optional(),
      returnedValue: z.string().min(1).max(30),
      pieces: z.number().int().min(1).max(1000000).nullable().optional(),
      reason: z.string().max(1000),
      clientMutationId: z.string().max(128).optional(),
    }).parse(request.body)
    return serialize(await createGoodsReturn(app.prisma, { receivingId: id, ...body, returnedValue: normalizeMoneyString(body.returnedValue), actorId: request.authUser!.id }))
  })
  app.post('/goods-returns/:returnId/physical', { preHandler: [app.authenticate, requirePermission('receiving:write')] }, async (request) => {
    const { returnId } = request.params as { returnId: string }
    const body = z.object({ status: z.enum(['SENT_BACK', 'RECEIVED_BY_MERCHANT', 'REJECTED_BY_MERCHANT', 'CANCELLED']), note: z.string().max(1000).optional() }).parse(request.body)
    return serialize(await updateGoodsReturnPhysical(app.prisma, { id: returnId, ...body, actorId: request.authUser!.id }))
  })
  app.post('/goods-returns/:returnId/decision', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const { returnId } = request.params as { returnId: string }
    refundRoleOnly(request.authUser!.role)
    const body = z.object({ approve: z.boolean(), approvedValue: z.string().max(30).optional(), note: z.string().max(1000) }).parse(request.body)
    return serialize(await decideGoodsRefund(app.prisma, { id: returnId, ...body, approvedValue: body.approvedValue ? normalizeMoneyString(body.approvedValue) : undefined, actorId: request.authUser!.id, actorRole: request.authUser!.role }))
  })
  app.post('/goods-returns/:returnId/settlements', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const { returnId } = request.params as { returnId: string }
    // Finance may record the merchant's settlement once Admin/Owner approved the refund (checked in the service).
    const body = z.object({
      method: z.enum(['MERCHANT_DEDUCTION', 'MERCHANT_CASH']),
      physicalException: z.boolean().optional(),
      amount: z.string().min(1).max(30),
      cashboxAccountId: z.string().uuid().optional(),
      note: z.string().max(1000).optional(),
      clientMutationId: z.string().max(128).optional(),
    }).parse(request.body)
    return serialize(await settleGoodsRefund(app.prisma, { id: returnId, ...body, amount: normalizeMoneyString(body.amount), actorId: request.authUser!.id, actorRole: request.authUser!.role }))
  })
  app.post('/goods-returns/:returnId/close', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const { returnId } = request.params as { returnId: string }
    refundRoleOnly(request.authUser!.role)
    const body = z.object({ decision: z.enum(['COMPANY_ABSORBS', 'CUSTOMER_BEARS']), reason: z.string().max(1000) }).parse(request.body)
    return serialize(await closeGoodsRefund(app.prisma, { id: returnId, ...body, actorId: request.authUser!.id, actorRole: request.authUser!.role }))
  })
  app.post('/goods-returns/:returnId/reopen', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const { returnId } = request.params as { returnId: string }
    refundRoleOnly(request.authUser!.role)
    const body = z.object({ reason: z.string().max(1000) }).parse(request.body)
    return serialize(await reopenGoodsRefund(app.prisma, { id: returnId, reason: body.reason, actorId: request.authUser!.id, actorRole: request.authUser!.role }))
  })
  app.post('/goods-returns/settlements/:settlementId/reverse', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const { settlementId } = request.params as { settlementId: string }
    refundRoleOnly(request.authUser!.role)
    const body = z.object({ reason: z.string().max(1000) }).parse(request.body)
    return serialize(await reverseEvent(app.prisma, { kind: 'GOODS_RETURN_SETTLEMENT', id: settlementId, reason: body.reason, actorId: request.authUser!.id, actorRole: request.authUser!.role }))
  })

  app.get('/', { preHandler: [app.authenticate, requirePermission('receiving:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    return serialize(await receivingService.listReceivings(app.prisma, {
      queue: (request.query as Record<string, string | undefined>).queue,
      ...pagination,
      search: parseSearch(request),
      status: query.status,
      customerId: query.customerId,
      merchantId: query.merchantId,
      goodsTypeId: query.goodsTypeId,
      receivedFrom: query.receivedFrom ? new Date(query.receivedFrom) : undefined,
      receivedTo: query.receivedTo ? new Date(query.receivedTo) : undefined,
    }))
  })

  app.get('/:id', { preHandler: [app.authenticate, requirePermission('receiving:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await receivingService.getReceivingDetail(app.prisma, id))
  })

  app.post('/', { preHandler: [app.authenticate, requirePermission('receiving:write')] }, async (request) => {
    const body = createReceivingSchema.parse(request.body)
    const receiving = await receivingService.createReceiving(app.prisma, {
      ...body,
      merchantOrderId: body.merchantOrderId ?? null,
      customerOrderId: body.customerOrderId ?? null,
      receivedAt: body.receivedAt ? new Date(body.receivedAt) : undefined,
      createMissingOrders: true,
      createdById: request.authUser!.id,
    })
    // After creating, cascade status up through the merchant order hierarchy
    await syncOrdersOfReceiving(app.prisma, receiving)
    // The order each customer's goods went into, so the screen can name it and use it for the next carton.
    const lines = await app.prisma.receivingLine.findMany({ where: { receivingId: receiving.id, customerOrderId: { not: null } }, select: { customerOrderId: true } })
    const orderIds = [...new Set([receiving.customerOrderId, ...lines.map((l) => l.customerOrderId)].filter((x): x is string => Boolean(x)))]
    const orders = await app.prisma.customerOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, orderNumber: true, customerId: true, description: true } })
    return serialize({ ...receiving, orders })
  })

  app.post('/:id/create-shipment', { preHandler: [app.authenticate, requirePermission('shipments:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const { overrideReason, lineId, ...body } = createShipmentSchema.parse(request.body)
    const shipment = await receivingService.createShipmentFromReceiving(app.prisma, id, {
      ...body,
      lineId,
      createdById: request.authUser!.id,
      customerOverride: customerOverrideFrom(request, overrideReason),
    })
    // After shipment creation, cascade status through the merchant/customer order hierarchy
    const receiving = await app.prisma.receiving.findUnique({
      where: { id },
      select: { id: true, merchantOrderId: true, customerOrderId: true },
    })
    if (receiving) await syncOrdersOfReceiving(app.prisma, receiving)
    return serialize(shipment)
  })

  // Add extra lines to a receiving (for multi-customer exceptional receivings).
  app.post('/:id/lines', { preHandler: [app.authenticate, requirePermission('receiving:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ lines: z.array(receivingLineSchema).min(1).max(50) }).parse(request.body)
    return serialize(await receivingService.addReceivingLines(app.prisma, id, body.lines, request.authUser!.id))
  })

  // Confirms the weight for an INCOMPLETE receiving, promoting it to RECEIVED.
  app.patch('/:id/confirm-weight', { preHandler: [app.authenticate, requirePermission('receiving:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({
      weightKg: z.string().min(1).max(30),
      lineWeights: z.record(z.string().uuid(), z.string().min(1).max(30)).optional(),
    }).parse(request.body)
    const updated = await receivingService.confirmReceivingWeight(app.prisma, id, body.weightKg, request.authUser!.id, body.lineWeights)
    // Completing the goods moves the merchant order and the customer order forward, like the other receiving routes do.
    await syncOrdersOfReceiving(app.prisma, updated)
    return serialize(updated)
  })

  // Records manual staff confirmation (whatsappNotifiedAt) AND triggers automated WABA send.
  // whatsappNotifiedAt = "staff manually confirmed"; WhatsappNotification = automated tracking.
  app.post('/:id/confirm-whatsapp', { preHandler: [app.authenticate, requirePermission('receiving:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const receiving = await app.prisma.receiving.findUnique({
      where: { id },
      select: { id: true, receivingNumber: true, customer: { select: { name: true, whatsApp: true } } },
    })
    if (!receiving) throw new AppError('NOT_FOUND', 'Receiving not found.', 404)

    // Manual confirmation — always recorded regardless of WABA state
    const updated = await app.prisma.receiving.update({
      where: { id },
      data: { whatsappNotifiedAt: new Date() },
      select: { id: true, whatsappNotifiedAt: true },
    })

    // Automated send — tracked in WhatsappNotification table, never affects whatsappNotifiedAt
    void notifyGoodsReceived(app.prisma, id, receiving.customer.whatsApp, receiving.customer.name, receiving.receivingNumber).catch((err) => request.log.error({ err }, 'whatsapp send failed'))

    return serialize(updated)
  })

  // The default commission is set by the Admin. Only people who can change settings may use another percentage.
  async function checkedCommission(raw: string | number | undefined, permissions: string[]): Promise<string | undefined> {
    if (raw === undefined || raw === '') return undefined
    const wanted = Number(raw)
    if (!Number.isFinite(wanted) || wanted < 0 || wanted > 100) {
      throw new AppError('INVALID_COMMISSION', 'The commission must be a number from 0 to 100.', 422)
    }
    const standard = await getGoodsCommissionDefault(app.prisma)
    if (wanted !== standard && !permissions.includes('settings:write')) {
      throw new AppError('FORBIDDEN', 'Only an Admin or Owner can use a commission different from the standard one.', 403)
    }
    return String(wanted)
  }

  /** Runs one action per entry, each in its own transaction, so one refused entry never undoes the others. */
  async function perEntry<T>(ids: string[], run: (id: string) => Promise<T>) {
    const results: Array<{ id: string; ok: true } | { id: string; ok: false; code: string; message: string }> = []
    for (const id of ids) {
      try {
        await run(id)
        results.push({ id, ok: true })
      } catch (err) {
        // Earlier entries are already saved, so an unexpected error is reported for this entry instead of failing the request.
        if (!(err instanceof AppError)) app.log.error({ err, receivingId: id }, 'bulk goods confirmation failed for one entry')
        results.push(err instanceof AppError
          ? { id, ok: false, code: err.code, message: err.message }
          : { id, ok: false, code: 'UNEXPECTED_ERROR', message: 'This entry could not be confirmed. Try it again on its own.' })
      }
    }
    return { confirmed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results }
  }

  // Confirms the weight of several goods entries at once. Each entry keeps its own weight and is checked on its own.
  app.post('/bulk/confirm-weight', { preHandler: [app.authenticate, requirePermission('receiving:write')] }, async (request) => {
    const body = z.object({
      items: z.array(z.object({ id: z.string().uuid(), weightKg: z.string().min(1).max(30) })).min(1).max(100),
    }).parse(request.body)
    const ids = [...new Set(body.items.map((i) => i.id))]
    if (ids.length !== body.items.length) throw new AppError('DUPLICATE_ENTRIES', 'The same goods entry was selected twice.', 422)
    const weightOf = new Map(body.items.map((i) => [i.id, i.weightKg]))
    return perEntry(ids, async (id) => {
      const updated = await receivingService.confirmReceivingWeight(app.prisma, id, weightOf.get(id)!, request.authUser!.id)
      await syncOrdersOfReceiving(app.prisma, updated)
    })
  })

  // Says who deals with the merchant for several goods entries at once. Each entry posts its own goods money once;
  // entries already confirmed are refused one by one. Cash paid to the merchant is recorded per entry, not here.
  app.post('/bulk/confirm-goods', { preHandler: [app.authenticate, requirePermission('receiving:write')] }, async (request) => {
    const body = z.object({
      ids: z.array(z.string().uuid()).min(1).max(100),
      responsibility: z.enum(['CUSTOMER_DIRECT', 'COMPANY_ADVANCES']),
      commissionPercent: z.union([z.string(), z.number()]).optional(),
      transferFeePercent: z.union([z.string(), z.number()]).optional(),
    }).parse(request.body)
    const ids = [...new Set(body.ids)]
    if (ids.length !== body.ids.length) throw new AppError('DUPLICATE_ENTRIES', 'The same goods entry was selected twice.', 422)
    const commissionPercent = await checkedCommission(body.commissionPercent, request.authUser!.permissions)
    const transferFeePercent = body.responsibility === 'COMPANY_ADVANCES' ? await checkedTransferFee(app.prisma, body.transferFeePercent, request.authUser!.permissions) : undefined
    return perEntry(ids, (id) => confirmGoodsPayment(app.prisma, id, {
      responsibility: body.responsibility,
      commissionPercent,
      transferFeePercent,
      canApprove: request.authUser!.permissions.includes('finance:approve'),
      createdById: request.authUser!.id,
    }))
  })

  // Says who deals with the merchant for this receiving and posts the goods money once.
  app.post('/:id/confirm-goods', { preHandler: [app.authenticate, requirePermission('receiving:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({
      responsibility: z.enum(['CUSTOMER_DIRECT', 'COMPANY_ADVANCES']),
      fundedAmount: z.string().optional(),
      commissionPercent: z.union([z.string(), z.number()]).optional(),
      transferFeePercent: z.union([z.string(), z.number()]).optional(),
      companyPaidNow: z.string().optional(),
      cashboxAccountId: z.string().uuid().optional(),
    }).parse(request.body)
    const paid = body.companyPaidNow ? normalizeMoneyString(body.companyPaidNow) : undefined
    if (paid && Number(paid) > 0 && !request.authUser!.permissions.includes('finance:write')) {
      throw new AppError('FORBIDDEN', 'Only finance can record cash paid to a merchant.', 403)
    }
    const commissionPercent = await checkedCommission(body.commissionPercent, request.authUser!.permissions)
    const transferFeePercent = body.responsibility === 'COMPANY_ADVANCES' ? await checkedTransferFee(app.prisma, body.transferFeePercent, request.authUser!.permissions) : undefined
    return serialize(await confirmGoodsPayment(app.prisma, id, {
      canApprove: request.authUser!.permissions.includes('finance:approve'),
      ...body,
      fundedAmount: body.fundedAmount ? normalizeMoneyString(body.fundedAmount) : undefined,
      commissionPercent,
      transferFeePercent,
      companyPaidNow: paid,
      createdById: request.authUser!.id,
    }))
  })
}
