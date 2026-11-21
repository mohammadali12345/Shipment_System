import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { CustomerOrderStatus, MerchantOrderStatus, PaymentStatus } from '@prisma/client'
import { requirePermission } from '../middleware/auth.js'
import { parsePagination, parseSearch } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import { MAX_NOTE, MAX_LONG_TEXT, zOptionalText, zText, zValidDateString } from '../utils/inputRules.js'
import * as customerOrderService from '../services/operations/customerOrderService.js'
import { refreshOrderPayments } from '../services/operations/orderPayment.js'
import { notifyCustomerOrderCreated, notifyMerchantOrderUpdate } from '../services/notifications/whatsapp.js'
import * as invoiceService from '../services/documents/invoiceService.js'
import { AppError } from '../utils/errors.js'

const emptyToNull = (v: unknown) => (v === '' ? null : v)

const createCustomerOrderSchema = z.object({
  customerId: z.string().uuid(),
  description: zText({ min: 1, max: MAX_LONG_TEXT, label: 'The description' }),
  estimatedGoodsValue: z.preprocess(emptyToNull, z.string().regex(/^\d+(\.\d{1,2})?$/).nullable().optional()),
  goodsCurrencyId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
  expectedCompletionDate: z.preprocess(emptyToNull, zValidDateString({ maxFutureDays: 1825 }).nullable().optional()),
  notes: zOptionalText(MAX_NOTE, 'The notes'),
  internalNotes: zOptionalText(MAX_NOTE, 'The internal notes'),
  clientMutationId: z.string().max(128).optional(),
})

const updateCustomerOrderSchema = z.object({
  description: zText({ min: 1, max: MAX_LONG_TEXT, label: 'The description' }).optional(),
  estimatedGoodsValue: z.preprocess(emptyToNull, z.string().regex(/^\d+(\.\d{1,2})?$/).nullable().optional()),
  confirmedGoodsValue: z.preprocess(emptyToNull, z.string().regex(/^\d+(\.\d{1,2})?$/).nullable().optional()),
  goodsCurrencyId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
  expectedCompletionDate: z.preprocess(emptyToNull, zValidDateString({ maxFutureDays: 1825 }).nullable().optional()),
  notes: zOptionalText(MAX_NOTE, 'The notes'),
  internalNotes: zOptionalText(MAX_NOTE, 'The internal notes'),
  status: z.nativeEnum(CustomerOrderStatus).optional(),
  // paymentStatus is not editable: it is derived from the ledger (see services/operations/orderPayment.ts).
})

const createMerchantOrderSchema = z.object({
  customerOrderId: z.string().uuid(),
  merchantId: z.string().uuid(),
  description: zOptionalText(MAX_LONG_TEXT, 'The description'),
  estimatedGoodsValue: z.preprocess(emptyToNull, z.string().regex(/^\d+(\.\d{1,2})?$/).nullable().optional()),
  goodsCurrencyId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
  expectedArrivalDate: z.preprocess(emptyToNull, zValidDateString({ maxFutureDays: 1825 }).nullable().optional()),
  notes: zOptionalText(MAX_NOTE, 'The notes'),
})

const updateMerchantOrderSchema = z.object({
  description: zOptionalText(MAX_LONG_TEXT, 'The description'),
  estimatedGoodsValue: z.preprocess(emptyToNull, z.string().regex(/^\d+(\.\d{1,2})?$/).nullable().optional()),
  confirmedGoodsValue: z.preprocess(emptyToNull, z.string().regex(/^\d+(\.\d{1,2})?$/).nullable().optional()),
  goodsCurrencyId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
  expectedArrivalDate: z.preprocess(emptyToNull, zValidDateString({ maxFutureDays: 1825 }).nullable().optional()),
  actualArrivalDate: z.preprocess(emptyToNull, zValidDateString().nullable().optional()),
  notes: zOptionalText(MAX_NOTE, 'The notes'),
  status: z.nativeEnum(MerchantOrderStatus).optional(),
})

export async function customerOrderRoutes(app: FastifyInstance) {
  // ─── Customer Orders ────────────────────────────────────────────────────────

  app.get('/', { preHandler: [app.authenticate, requirePermission('orders:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    const rawStatus = query.status
    const status = rawStatus && Object.values(CustomerOrderStatus).includes(rawStatus as CustomerOrderStatus)
      ? (rawStatus as CustomerOrderStatus)
      : undefined
    const rawPayment = query.paymentStatus
    const paymentStatus = rawPayment && Object.values(PaymentStatus).includes(rawPayment as PaymentStatus)
      ? (rawPayment as PaymentStatus)
      : undefined
    if (paymentStatus) {
      // Filtering by payment status: bring the stored status of the candidate orders up to date with the ledger first.
      const candidates = await app.prisma.customerOrder.findMany({
        where: { ...(query.customerId ? { customerId: query.customerId } : {}), status: { not: CustomerOrderStatus.CANCELLED } },
        select: { id: true },
        take: 2000,
        orderBy: { createdAt: 'desc' },
      })
      await refreshOrderPayments(app.prisma, candidates.map((c) => c.id))
    }
    const list = await customerOrderService.listCustomerOrders(app.prisma, {
      ...pagination,
      search: parseSearch(request),
      status,
      paymentStatus,
      customerId: query.customerId,
    })
    const payments = await refreshOrderPayments(app.prisma, list.data.map((o) => o.id))
    return serialize({
      ...list,
      data: list.data.map((o) => ({ ...o, paymentStatus: payments.get(o.id)?.paymentStatus ?? o.paymentStatus, payment: payments.get(o.id) ?? null })),
    })
  })

  app.get('/:id', { preHandler: [app.authenticate, requirePermission('orders:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    const order = await customerOrderService.getCustomerOrderDetail(app.prisma, id)
    const payment = (await refreshOrderPayments(app.prisma, [id])).get(id)!
    return serialize({ ...order, paymentStatus: payment.paymentStatus, payment })
  })

  app.post('/', { preHandler: [app.authenticate, requirePermission('orders:write')] }, async (request) => {
    const body = createCustomerOrderSchema.parse(request.body)
    return serialize(await customerOrderService.createCustomerOrder(app.prisma, {
      ...body,
      userId: request.authUser!.id,
    }))
  })

  app.patch('/:id', { preHandler: [app.authenticate, requirePermission('orders:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = updateCustomerOrderSchema.parse(request.body)
    return serialize(await customerOrderService.updateCustomerOrder(app.prisma, id, {
      ...body,
      userId: request.authUser!.id,
    }))
  })

  // ─── Merchant Orders ────────────────────────────────────────────────────────

  // List open merchant orders for a given merchant (used in Turkey Receiving new-form)
  app.get('/merchant-orders/open', { preHandler: [app.authenticate, requirePermission('orders:read')] }, async (request) => {
    const query = request.query as Record<string, string | undefined>
    if (!query.merchantId) return serialize([])
    const orders = await app.prisma.merchantOrder.findMany({
      where: {
        merchantId: query.merchantId,
        // RECEIVED stays selectable: a merchant order can arrive in more parcels after the first ones are complete.
        status: { in: [MerchantOrderStatus.PENDING, MerchantOrderStatus.PARTIALLY_RECEIVED, MerchantOrderStatus.RECEIVED] },
      },
      select: {
        id: true,
        merchantOrderNumber: true,
        status: true,
        description: true,
        expectedArrivalDate: true,
        customerOrder: { select: { id: true, orderNumber: true } },
        customer: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    })
    return serialize(orders)
  })

  app.post('/merchant-orders', { preHandler: [app.authenticate, requirePermission('orders:write')] }, async (request) => {
    const body = createMerchantOrderSchema.parse(request.body)
    return serialize(await customerOrderService.createMerchantOrder(app.prisma, {
      ...body,
      userId: request.authUser!.id,
    }))
  })

  app.patch('/merchant-orders/:id', { preHandler: [app.authenticate, requirePermission('orders:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = updateMerchantOrderSchema.parse(request.body)
    const result = await customerOrderService.updateMerchantOrder(app.prisma, id, {
      ...body,
      userId: request.authUser!.id,
    })
    await customerOrderService.syncMerchantOrderStatus(app.prisma, id)
    return serialize(result)
  })

  // ─── WhatsApp notification confirmation ─────────────────────────────────────

  // Records manual staff confirmation (whatsappNotifiedAt) AND triggers automated WABA send.
  // The two are tracked separately: whatsappNotifiedAt = "staff manually confirmed";
  // WhatsappNotification table = automated delivery status.
  app.post('/:id/confirm-whatsapp', { preHandler: [app.authenticate, requirePermission('orders:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const info = await customerOrderService.confirmCustomerOrderWhatsapp(app.prisma, id, request.authUser!.id)
    // Fire automated send independently; result stored in WhatsappNotification table
    void notifyCustomerOrderCreated(app.prisma, id, info.customerPhone, info.customerName, info.orderNumber)
    return serialize({ ok: true })
  })

  app.post('/merchant-orders/:id/confirm-whatsapp', { preHandler: [app.authenticate, requirePermission('orders:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const info = await customerOrderService.confirmMerchantOrderWhatsapp(app.prisma, id, request.authUser!.id)
    void notifyMerchantOrderUpdate(app.prisma, id, info.customerPhone, info.customerName, info.merchantOrderNumber)
    return serialize({ ok: true })
  })

  // ─── Deposit recording ───────────────────────────────────────────────────────

  const depositSchema = z.object({
    amount: z.string().regex(/^\d+(\.\d{1,2})?$/, 'Amount must be a positive number'),
    notes: zOptionalText(MAX_NOTE, 'The notes'),
    cashboxAccountId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
    clientMutationId: z.string().min(8).max(100).optional(),
  })

  app.post('/:id/deposit', { preHandler: [app.authenticate, requirePermission('orders:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = depositSchema.parse(request.body)
    await customerOrderService.recordOrderDeposit(app.prisma, id, {
      amount: body.amount,
      notes: body.notes ?? null,
      cashboxAccountId: body.cashboxAccountId ?? null,
      clientMutationId: body.clientMutationId ?? null,
      userId: request.authUser!.id,
    })
    return serialize({ ok: true })
  })

  // ─── Order-scoped invoice ─────────────────────────────────────────────────────

  app.post('/:id/invoice', { preHandler: [app.authenticate, requirePermission('invoices:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({
      notes: zOptionalText(500, 'The notes'),
      clientMutationId: z.string().max(128).optional(),
    }).parse(request.body)

    const order = await app.prisma.customerOrder.findUnique({
      where: { id },
      select: {
        customerId: true,
        merchantOrders: {
          select: { receivings: { select: { shipment: { select: { id: true } }, lines: { select: { shipment: { select: { id: true } } } } } } },
        },
        shipments: { select: { id: true } },
      },
    })
    if (!order) throw new AppError('ORDER_NOT_FOUND', 'Customer order not found.', 404)

    // Every shipment of the order: whole receivings, single lines of shared receivings, and shipments linked directly.
    const shipmentIds = [...new Set([
      ...order.merchantOrders.flatMap((mo) => mo.receivings).flatMap((rx) => [rx.shipment?.id, ...rx.lines.map((l) => l.shipment?.id)]),
      ...order.shipments.map((s) => s.id),
    ].filter((sid): sid is string => sid != null))]
    if (shipmentIds.length === 0) {
      throw new AppError('NO_SHIPMENTS', 'This order has no shipped receivings yet. Ship the goods first.', 422)
    }

    const invoice = await invoiceService.issueInvoice(app.prisma, {
      customerId: order.customerId,
      shipmentIds,
      notes: body.notes ?? null,
      userId: request.authUser!.id,
      clientMutationId: body.clientMutationId,
    })
    return serialize(invoice)
  })
}
