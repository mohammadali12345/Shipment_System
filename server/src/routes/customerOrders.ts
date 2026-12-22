import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { CustomerOrderStatus, MerchantOrderStatus, PaymentStatus } from '@prisma/client'
import { requirePermission } from '../middleware/auth.js'
import { parsePagination, parseSearch } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import { MAX_NOTE, MAX_LONG_TEXT, zOptionalText, zValidDateString } from '../utils/inputRules.js'
import * as customerOrderService from '../services/operations/customerOrderService.js'
import { canSeeCustomerMoney, customerMoneyRows, visibleMoney } from '../services/customer/moneySummary.js'
import { orderGoods } from '../services/operations/orderGoods.js'
import { refreshOrderPayments } from '../services/operations/orderPayment.js'
import { notifyCustomerOrderCreated, notifyMerchantOrderUpdate } from '../services/notifications/whatsapp.js'
import * as invoiceService from '../services/documents/invoiceService.js'
import { AppError } from '../utils/errors.js'
import { ORDER_DEPOSIT_REVERSER_ROLES, reverseEvent } from '../services/finance/reversalService.js'
import { getOrderWorkspace } from '../services/operations/orderWorkspaceService.js'

const emptyToNull = (v: unknown) => (v === '' ? null : v)

const createCustomerOrderSchema = z.object({
  customerId: z.string().uuid(),
  // Optional (owner request 9 Dec 2026): an order can be opened before anyone knows what the goods are.
  description: zOptionalText(MAX_LONG_TEXT, 'The description'),
  estimatedGoodsValue: z.preprocess(emptyToNull, z.string().regex(/^\d+(\.\d{1,2})?$/).nullable().optional()),
  goodsCurrencyId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
  expectedCompletionDate: z.preprocess(emptyToNull, zValidDateString({ maxFutureDays: 1825 }).nullable().optional()),
  notes: zOptionalText(MAX_NOTE, 'The notes'),
  internalNotes: zOptionalText(MAX_NOTE, 'The internal notes'),
  clientMutationId: z.string().max(128).optional(),
})

const updateCustomerOrderSchema = z.object({
  description: zOptionalText(MAX_LONG_TEXT, 'The description'),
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
      queue: (request.query as Record<string, string | undefined>).queue,
      ...pagination,
      search: parseSearch(request),
      status,
      paymentStatus,
      customerId: query.customerId,
    })
    const permissions = request.authUser!.permissions
    const [payments, goods, moneyOf] = await Promise.all([
      refreshOrderPayments(app.prisma, list.data.map((o) => o.id)),
      orderGoods(app.prisma, list.data.map((o) => o.id)),
      canSeeCustomerMoney(permissions) ? customerMoneyRows(app.prisma, list.data.map((o) => o.customerId)) : null,
    ])
    return serialize({
      ...list,
      data: list.data.map((o) => ({ ...o, goods: goods.get(o.id) ?? null, customerMoney: moneyOf ? visibleMoney(moneyOf.get(o.customerId) ?? [], permissions) : null, paymentStatus: payments.get(o.id)?.paymentStatus ?? o.paymentStatus, payment: payments.get(o.id) ?? null })),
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

  // Deletes an order nothing has happened on yet (no goods, shipments or money); otherwise it must be cancelled.
  app.delete('/:id', { preHandler: [app.authenticate, requirePermission('orders:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await customerOrderService.deleteCustomerOrder(app.prisma, id, request.authUser!.id))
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
        customer: { select: { id: true, name: true, code: true } },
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
    void notifyCustomerOrderCreated(app.prisma, id, info.customerPhone, info.customerName, info.orderNumber).catch((err) => request.log.error({ err }, 'whatsapp send failed'))
    return serialize({ ok: true })
  })

  app.post('/merchant-orders/:id/confirm-whatsapp', { preHandler: [app.authenticate, requirePermission('orders:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const info = await customerOrderService.confirmMerchantOrderWhatsapp(app.prisma, id, request.authUser!.id)
    void notifyMerchantOrderUpdate(app.prisma, id, info.customerPhone, info.customerName, info.merchantOrderNumber).catch((err) => request.log.error({ err }, 'whatsapp send failed'))
    return serialize({ ok: true })
  })

  // ─── Deposit recording ───────────────────────────────────────────────────────

  const depositSchema = z.object({
    amount: z.string().regex(/^\d+(\.\d{1,2})?$/, 'Amount must be a positive number'),
    notes: zOptionalText(MAX_NOTE, 'The notes'),
    cashboxAccountId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
    clientMutationId: z.string().min(8).max(100).optional(),
    transferFee: z.string().regex(/^\d+(\.\d{1,2})?$/, 'The transfer fee must be a positive number').optional(),
    feeBorneBy: z.enum(['CUSTOMER', 'COMPANY']).optional(),
  })

  app.post('/:id/deposit', { preHandler: [app.authenticate, requirePermission('orders:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = depositSchema.parse(request.body)
    await customerOrderService.recordOrderDeposit(app.prisma, id, {
      amount: body.amount,
      notes: body.notes ?? null,
      cashboxAccountId: body.cashboxAccountId ?? null,
      clientMutationId: body.clientMutationId ?? null,
      transferFee: body.transferFee,
      feeBorneBy: body.feeBorneBy,
      userId: request.authUser!.id,
    })
    return serialize({ ok: true })
  })

  // Order Workspace (preview): read-only view of the whole chain for one order. Parts the person may not read are
  // left out (see orderWorkspaceService).
  app.get('/:id/workspace', { preHandler: [app.authenticate, requirePermission('orders:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await getOrderWorkspace(app.prisma, id, request.authUser!.permissions))
  })

  // P0-6: the deposits recorded on this order (customer leg), with whether each was reversed.
  app.get('/:id/deposits', { preHandler: [app.authenticate, requirePermission('orders:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    const rows = await app.prisma.ledgerEntry.findMany({
      where: { referenceType: 'MANUAL', referenceId: id, type: 'ADVANCE', reversesEntryId: null, account: { type: 'CUSTOMER' } },
      orderBy: [{ occurredAt: 'asc' }, { entryNumber: 'asc' }],
      select: {
        id: true, entryNumber: true, description: true, credit: true, occurredAt: true, reversalId: true,
        currency: { select: { code: true } },
        createdBy: { select: { name: true } },
        reversal: { select: { reversalNumber: true, reason: true, createdAt: true, createdBy: { select: { name: true } } } },
      },
    })
    const role = request.authUser!.role
    return serialize({
      data: rows.map((r) => ({ ...r, amount: r.credit })),
      canReverse: (ORDER_DEPOSIT_REVERSER_ROLES as readonly string[]).includes(role),
    })
  })

  // P0-6: reverse one deposit. Admin and Owner only (checked again in the service), with a written reason. The
  // original stays in the history; cancelling entries are added and the order's deposit figure is put back.
  app.post('/:id/deposits/:entryId/reverse', { preHandler: [app.authenticate, requirePermission('orders:read')] }, async (request) => {
    const { id, entryId } = request.params as { id: string; entryId: string }
    const body = z.object({ reason: z.string().max(1000) }).parse(request.body)
    const role = request.authUser!.role
    if (!(ORDER_DEPOSIT_REVERSER_ROLES as readonly string[]).includes(role)) {
      throw new AppError('FORBIDDEN', 'Only the Admin or the Owner can reverse an order deposit.', 403)
    }
    const entry = await app.prisma.ledgerEntry.findUnique({ where: { id: entryId }, select: { referenceId: true } })
    if (!entry || entry.referenceId !== id) throw new AppError('NOT_FOUND', 'Deposit not found on this order.', 404)
    return serialize(await reverseEvent(app.prisma, { kind: 'ORDER_DEPOSIT', id: entryId, reason: body.reason, actorId: request.authUser!.id, actorRole: role }))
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
        // Every receiving of the order carries the order link, with or without a merchant order.
        receivings: { select: { shipment: { select: { id: true, customerId: true } }, lines: { select: { shipment: { select: { id: true, customerId: true } } } } } },
        shipments: { select: { id: true, customerId: true } },
      },
    })
    if (!order) throw new AppError('ORDER_NOT_FOUND', 'Customer order not found.', 404)

    // Every shipment of the order: whole receivings, single lines of shared receivings, and shipments linked directly.
    // Another customer's part of a shared carton is never on this customer's invoice.
    const shipmentIds = [...new Set([
      ...order.receivings.flatMap((rx) => [rx.shipment, ...rx.lines.map((l) => l.shipment)]),
      ...order.shipments,
    ].flatMap((s) => (s && s.customerId === order.customerId ? [s.id] : [])))]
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
