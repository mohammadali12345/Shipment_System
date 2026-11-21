import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { getGoodsCommissionDefault } from '../services/master/settingsService.js'
import { requirePermission } from '../middleware/auth.js'
import { parsePagination, parseSearch } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import * as receivingService from '../services/operations/receivingService.js'
import { syncMerchantOrderStatus } from '../services/operations/customerOrderService.js'
import { notifyGoodsReceived } from '../services/notifications/whatsapp.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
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
  /** Link this receiving to an open merchant order (pre-arrival order fulfilment). */
  merchantOrderId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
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
  })).min(1).max(50).optional(),
})

const createShipmentSchema = z.object({
  method: z.enum(['AIR', 'SEA']),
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
})

export async function receivingRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [app.authenticate, requirePermission('receiving:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    return serialize(await receivingService.listReceivings(app.prisma, {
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
      receivedAt: body.receivedAt ? new Date(body.receivedAt) : undefined,
      createdById: request.authUser!.id,
    })
    // After creating, cascade status up through the merchant order hierarchy
    if (receiving.merchantOrderId) {
      await syncMerchantOrderStatus(app.prisma, receiving.merchantOrderId)
    }
    return serialize(receiving)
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
      select: { merchantOrderId: true },
    })
    if (receiving?.merchantOrderId) {
      await syncMerchantOrderStatus(app.prisma, receiving.merchantOrderId)
    }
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
    if (updated.merchantOrderId) await syncMerchantOrderStatus(app.prisma, updated.merchantOrderId)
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
    void notifyGoodsReceived(app.prisma, id, receiving.customer.whatsApp, receiving.customer.name, receiving.receivingNumber)

    return serialize(updated)
  })

  // Says who deals with the merchant for this receiving and posts the goods money once.
  app.post('/:id/confirm-goods', { preHandler: [app.authenticate, requirePermission('receiving:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({
      responsibility: z.enum(['CUSTOMER_DIRECT', 'COMPANY_ADVANCES']),
      fundedAmount: z.string().optional(),
      commissionPercent: z.union([z.string(), z.number()]).optional(),
      companyPaidNow: z.string().optional(),
      cashboxAccountId: z.string().uuid().optional(),
    }).parse(request.body)
    const paid = body.companyPaidNow ? normalizeMoneyString(body.companyPaidNow) : undefined
    if (paid && Number(paid) > 0 && !request.authUser!.permissions.includes('finance:write')) {
      throw new AppError('FORBIDDEN', 'Only finance can record cash paid to a merchant.', 403)
    }
    // The default commission is set by the Admin. Only people who can change settings may use another percentage.
    let commissionPercent: string | undefined
    if (body.commissionPercent !== undefined && body.commissionPercent !== '') {
      const wanted = Number(body.commissionPercent)
      if (!Number.isFinite(wanted) || wanted < 0 || wanted > 100) {
        throw new AppError('INVALID_COMMISSION', 'The commission must be a number from 0 to 100.', 422)
      }
      const standard = await getGoodsCommissionDefault(app.prisma)
      if (wanted !== standard && !request.authUser!.permissions.includes('settings:write')) {
        throw new AppError('FORBIDDEN', 'Only an Admin or Owner can use a commission different from the standard one.', 403)
      }
      commissionPercent = String(wanted)
    }
    return serialize(await confirmGoodsPayment(app.prisma, id, {
      canApprove: request.authUser!.permissions.includes('finance:approve'),
      ...body,
      fundedAmount: body.fundedAmount ? normalizeMoneyString(body.fundedAmount) : undefined,
      commissionPercent,
      companyPaidNow: paid,
      createdById: request.authUser!.id,
    }))
  })
}
