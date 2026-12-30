import { checkFee, postTransferFee, type FeeBorneBy } from '../finance/transferFee.js'
import {
  Prisma,
  type PrismaClient,
  CustomerOrderStatus,
  MerchantOrderStatus,
  PaymentStatus,
  ReceivingStatus,
} from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { orderQueueWhere } from '../workspace/workQueues.js'
import { AppError } from '../../utils/errors.js'
import { money } from '../../utils/decimal.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'
import { nextNumber } from '../numberSequence.js'
import { createLedgerEntry, ensureCustomerAccount } from '../finance/ledger.js'
import { assertInternalCashboxAccount } from '../finance/cashbox.js'
import { financialTransaction, lockRow } from '../finance/concurrency.js'
import { postedSharedShares } from '../finance/goodsPlan.js'
import { refreshOrderPayments } from './orderPayment.js'
import { refreshDeliveryPaymentStatuses } from '../customer/paymentStatusRefresh.js'

type Tx = Prisma.TransactionClient | PrismaClient

// ─── Shared includes ─────────────────────────────────────────────────────────

const customerOrderInclude = {
  customer: { select: { id: true, name: true, code: true } },
  createdBy: { select: { id: true, name: true } },
  goodsCurrency: { select: { id: true, code: true, symbol: true } },
  merchantOrders: {
    select: {
      id: true,
      merchantOrderNumber: true,
      status: true,
      merchant: { select: { id: true, name: true } },
      expectedArrivalDate: true,
      actualArrivalDate: true,
      whatsappNotifiedAt: true,
    },
    orderBy: { createdAt: 'asc' as const },
  },
} satisfies Prisma.CustomerOrderInclude

const merchantOrderInclude = {
  merchant: { select: { id: true, name: true, code: true } },
  goodsCurrency: { select: { id: true, code: true, symbol: true } },
  createdBy: { select: { id: true, name: true } },
  customerOrder: { select: { id: true, orderNumber: true } },
} satisfies Prisma.MerchantOrderInclude

// ─── List / Get ───────────────────────────────────────────────────────────────

export async function listCustomerOrders(
  prisma: Tx,
  input: PaginationParams & {
    search?: string
    status?: CustomerOrderStatus
    paymentStatus?: PaymentStatus
    customerId?: string
    queue?: string
  },
) {
  const where: Prisma.CustomerOrderWhereInput = {}
  const qw = orderQueueWhere(input.queue)
  if (qw) where.AND = [...((Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []) as object[]), qw] as never

  if (input.status) where.status = input.status
  if (input.paymentStatus) where.paymentStatus = input.paymentStatus
  if (input.customerId) where.customerId = input.customerId
  if (input.search) {
    where.OR = [
      { orderNumber: { contains: input.search, mode: 'insensitive' } },
      { description: { contains: input.search, mode: 'insensitive' } },
      { customer: { name: { contains: input.search, mode: 'insensitive' } } },
    ]
  }

  const [total, data] = await Promise.all([
    prisma.customerOrder.count({ where }),
    prisma.customerOrder.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { createdAt: 'desc' },
      include: customerOrderInclude,
    }),
  ])

  return { data, pagination: paginationMeta(input.page, input.pageSize, total) }
}

export async function getCustomerOrderDetail(prisma: Tx, id: string) {
  const order = await prisma.customerOrder.findUnique({
    where: { id },
    include: {
      ...customerOrderInclude,
      merchantOrders: {
        include: {
          merchant: { select: { id: true, name: true, code: true } },
          goodsCurrency: { select: { id: true, code: true, symbol: true } },
          createdBy: { select: { id: true, name: true } },
          receivings: {
            select: {
              id: true,
              receivingNumber: true,
              receivedAt: true,
              createdAt: true,
              goodsInvoiceValue: true,
              goodsFundedAmount: true,
              goodsCommissionAmount: true,
              goodsCommissionRate: true,
              goodsTransferFeeAmount: true,
              goodsTransferFeeRate: true,
              goodsResponsibility: true,
              goodsPaymentStatus: true,
              goodsPostedAt: true,
              noGoodsValue: true,
              parcels: true,
              weightKg: true,
              goodsCurrencyId: true,
              goodsCurrency: { select: { id: true, code: true, symbol: true } },
              shipment: {
                select: {
                  id: true,
                  status: true,
                  finalShippingCharge: true,
                  deliveryFee: true,
                  shippingCurrencyId: true,
                  shippingCurrency: { select: { id: true, code: true, symbol: true } },
                },
              },
            },
          },
          customerOrder: { select: { id: true, orderNumber: true } },
        },
        orderBy: { createdAt: 'asc' },
      },
      // Goods linked to the order directly, without a merchant order.
      receivings: {
        where: { merchantOrderId: null },
        orderBy: { receivedAt: 'asc' },
        select: {
          id: true, receivingNumber: true, receivedAt: true, status: true, description: true, pieces: true, customerParcelSeq: true,
          merchant: { select: { id: true, name: true } },
          goodsInvoiceValue: true, goodsFundedAmount: true, goodsCommissionAmount: true, goodsCommissionRate: true, goodsTransferFeeAmount: true, goodsTransferFeeRate: true,
          goodsResponsibility: true, goodsPaymentStatus: true, goodsPostedAt: true, noGoodsValue: true, parcels: true, weightKg: true,
          goodsCurrencyId: true, goodsCurrency: { select: { id: true, code: true, symbol: true } },
          shipment: { select: { id: true, shipmentNumber: true, status: true, finalShippingCharge: true, deliveryFee: true, shippingCurrencyId: true, shippingCurrency: { select: { id: true, code: true, symbol: true } } } },
        },
      },
    },
  })
  if (!order) throw new AppError('NOT_FOUND', 'Customer order not found.', 404)

  // Shared cartons linked customer by customer: only this customer's own part of the carton, as a row of its own.
  const own = await prisma.receivingLine.findMany({
    where: { customerOrderId: id },
    orderBy: [{ createdAt: 'asc' }, { sortOrder: 'asc' }],
    include: {
      merchant: { select: { id: true, name: true } },
      shipment: { select: { id: true, shipmentNumber: true, status: true, finalShippingCharge: true, deliveryFee: true, shippingCurrencyId: true, shippingCurrency: { select: { id: true, code: true, symbol: true } } } },
      goodsCurrency: { select: { id: true, code: true, symbol: true } },
      receiving: { include: { merchant: { select: { id: true, name: true } }, lines: { orderBy: { sortOrder: 'asc' } } } },
    },
  })
  const rows = own.map((l) => {
    const r = l.receiving
    const share = postedSharedShares(r)?.find((x) => x.lineId === l.id)
    return {
      merchantOrderId: l.merchantOrderId,
      row: {
        id: r.id, receivingNumber: r.receivingNumber, createdAt: r.createdAt, receivedAt: r.receivedAt, status: r.status,
        description: l.description ?? r.description, pieces: l.pieces, customerParcelSeq: r.customerParcelSeq, merchant: l.merchant ?? r.merchant,
        goodsInvoiceValue: l.goodsInvoiceValue, noGoodsValue: l.noGoodsValue,
        goodsFundedAmount: share ? new Prisma.Decimal(share.funded.toFixed(2)) : null,
        goodsCommissionAmount: share ? new Prisma.Decimal(share.commission.toFixed(2)) : null,
        goodsTransferFeeAmount: share ? new Prisma.Decimal(share.transferFee.toFixed(2)) : null, goodsTransferFeeRate: r.goodsTransferFeeRate,
        goodsCommissionRate: r.goodsCommissionRate, goodsResponsibility: r.goodsResponsibility, goodsPaymentStatus: r.goodsPaymentStatus, goodsPostedAt: r.goodsPostedAt,
        parcels: r.parcels, weightKg: l.weightKg, goodsCurrencyId: l.goodsCurrencyId, goodsCurrency: l.goodsCurrency, shipment: l.shipment,
      },
    }
  })
  return {
    ...order,
    merchantOrders: order.merchantOrders.map((mo) => ({ ...mo, receivings: [...mo.receivings, ...rows.filter((x) => x.merchantOrderId === mo.id).map((x) => x.row)] })),
    receivings: [...order.receivings, ...rows.filter((x) => !x.merchantOrderId).map((x) => x.row)],
  }
}

/** Customer orders are always in US dollars (owner request 9 Dec 2026). */
async function usdCurrencyId(prisma: Tx): Promise<string | null> {
  const usd = await prisma.currency.findFirst({ where: { code: 'USD' }, select: { id: true } })
  return usd?.id ?? null
}

/**
 * Deletes a customer order that nothing has happened on yet: no goods received for it, no shipment, no deposit or
 * other money. Its merchant orders (also without goods) go with it. Anything with history is cancelled instead.
 */
export async function deleteCustomerOrder(prisma: PrismaClient, id: string, userId: string) {
  return prisma.$transaction(async (tx) => {
    await lockRow(tx, 'customer_orders', id)
    const order = await tx.customerOrder.findUnique({
      where: { id },
      include: { merchantOrders: { select: { id: true, _count: { select: { receivings: true } } } }, _count: { select: { receivings: true, receivingLines: true, shipments: true } } },
    })
    if (!order) throw new AppError('NOT_FOUND', 'Customer order not found.', 404)
    const goods = order._count.receivings + order._count.receivingLines + order.merchantOrders.reduce((t, m) => t + m._count.receivings, 0)
    if (goods > 0) throw new AppError('ORDER_HAS_GOODS', `Order ${order.orderNumber} already has goods received. It cannot be deleted; cancel it instead.`, 422)
    if (order._count.shipments > 0) throw new AppError('ORDER_HAS_SHIPMENTS', `Order ${order.orderNumber} has shipments. It cannot be deleted; cancel it instead.`, 422)
    const money = await tx.ledgerEntry.count({ where: { referenceId: id } })
    if (money > 0 || order.depositCollected.gt(0)) {
      throw new AppError('ORDER_HAS_MONEY', `Order ${order.orderNumber} has deposits or other money recorded. It cannot be deleted; cancel it instead.`, 422)
    }
    await tx.merchantOrder.deleteMany({ where: { customerOrderId: id } })
    await tx.customerOrder.delete({ where: { id } })
    await writeAudit(tx, { userId, action: 'DELETE', entityType: 'CustomerOrder', entityId: id, beforeJson: order })
    return { ok: true, orderNumber: order.orderNumber }
  })
}

/** After goods are received, confirmed or shipped: move the merchant order (if any) and the customer order on. */
export async function syncOrdersOfReceiving(prisma: Tx, receiving: { id: string; merchantOrderId: string | null; customerOrderId?: string | null }) {
  // On a shared carton each customer's line can belong to its own order.
  const lines = await prisma.receivingLine.findMany({ where: { receivingId: receiving.id, customerOrderId: { not: null } }, select: { merchantOrderId: true, customerOrderId: true } })
  const links = [receiving, ...lines]
  for (const id of new Set(links.map((l) => l.merchantOrderId))) if (id) await syncMerchantOrderStatus(prisma, id)
  for (const id of new Set(links.filter((l) => !l.merchantOrderId).map((l) => l.customerOrderId))) if (id) await syncCustomerOrderStatus(prisma, id)
}

// ─── Customer Order mutations ─────────────────────────────────────────────────

export interface CreateCustomerOrderInput {
  customerId: string
  description?: string | null
  estimatedGoodsValue?: string | null
  goodsCurrencyId?: string | null
  expectedCompletionDate?: string | null
  notes?: string | null
  internalNotes?: string | null
  userId: string
  clientMutationId?: string | null
}

export async function createCustomerOrder(prisma: Tx, input: CreateCustomerOrderInput) {
  if (input.clientMutationId) {
    const existing = await prisma.customerOrder.findUnique({
      where: { clientMutationId: input.clientMutationId },
    })
    if (existing) return existing
  }

  const orderNumber = await nextNumber(prisma, 'CustomerOrder', 'CO', 4)

  const order = await prisma.customerOrder.create({
    data: {
      orderNumber,
      customerId: input.customerId,
      description: input.description?.trim() ?? '',
      estimatedGoodsValue: input.estimatedGoodsValue ?? null,
      goodsCurrencyId: (await usdCurrencyId(prisma)) ?? input.goodsCurrencyId ?? null,
      expectedCompletionDate: input.expectedCompletionDate
        ? new Date(input.expectedCompletionDate)
        : null,
      notes: input.notes ?? null,
      internalNotes: input.internalNotes ?? null,
      createdById: input.userId,
      clientMutationId: input.clientMutationId ?? null,
    },
    include: customerOrderInclude,
  })

  await writeAudit(prisma, {
    userId: input.userId,
    action: 'CREATE',
    entityType: 'CustomerOrder',
    entityId: order.id,
    afterJson: order,
  })

  return order
}

export interface UpdateCustomerOrderInput {
  description?: string
  estimatedGoodsValue?: string | null
  confirmedGoodsValue?: string | null
  goodsCurrencyId?: string | null
  expectedCompletionDate?: string | null
  notes?: string | null
  internalNotes?: string | null
  status?: CustomerOrderStatus
  paymentStatus?: PaymentStatus
  userId: string
}

export async function updateCustomerOrder(
  prisma: Tx,
  id: string,
  input: UpdateCustomerOrderInput,
) {
  const before = await prisma.customerOrder.findUnique({ where: { id } })
  if (!before) throw new AppError('NOT_FOUND', 'Customer order not found.', 404)

  const order = await prisma.customerOrder.update({
    where: { id },
    data: {
      ...(input.description !== undefined && { description: input.description?.trim() ?? '' }),
      ...(input.estimatedGoodsValue !== undefined && {
        estimatedGoodsValue: input.estimatedGoodsValue,
      }),
      ...(input.confirmedGoodsValue !== undefined && {
        confirmedGoodsValue: input.confirmedGoodsValue,
      }),
      ...(input.goodsCurrencyId !== undefined && { goodsCurrencyId: input.goodsCurrencyId }),
      ...(input.expectedCompletionDate !== undefined && {
        expectedCompletionDate: input.expectedCompletionDate
          ? new Date(input.expectedCompletionDate)
          : null,
      }),
      ...(input.notes !== undefined && { notes: input.notes }),
      ...(input.internalNotes !== undefined && { internalNotes: input.internalNotes }),
      ...(input.status !== undefined && { status: input.status }),
      ...(input.paymentStatus !== undefined && { paymentStatus: input.paymentStatus }),
    },
    include: customerOrderInclude,
  })

  await writeAudit(prisma, {
    userId: input.userId,
    action: 'UPDATE',
    entityType: 'CustomerOrder',
    entityId: id,
    beforeJson: before,
    afterJson: order,
  })

  return order
}

// ─── Merchant Order mutations ─────────────────────────────────────────────────

export interface CreateMerchantOrderInput {
  customerOrderId: string
  merchantId: string
  description?: string | null
  estimatedGoodsValue?: string | null
  goodsCurrencyId?: string | null
  expectedArrivalDate?: string | null
  notes?: string | null
  userId: string
}

export async function createMerchantOrder(prisma: Tx, input: CreateMerchantOrderInput) {
  const customerOrder = await prisma.customerOrder.findUnique({
    where: { id: input.customerOrderId },
    select: { customerId: true },
  })
  if (!customerOrder) throw new AppError('NOT_FOUND', 'Customer order not found.', 404)

  const orderNumber = await nextNumber(prisma, 'MerchantOrder', 'MO', 4)

  const order = await prisma.merchantOrder.create({
    data: {
      merchantOrderNumber: orderNumber,
      customerOrderId: input.customerOrderId,
      customerId: customerOrder.customerId,
      merchantId: input.merchantId,
      description: input.description ?? null,
      estimatedGoodsValue: input.estimatedGoodsValue ?? null,
      goodsCurrencyId: input.goodsCurrencyId ?? null,
      expectedArrivalDate: input.expectedArrivalDate
        ? new Date(input.expectedArrivalDate)
        : null,
      notes: input.notes ?? null,
      createdById: input.userId,
    },
    include: merchantOrderInclude,
  })

  await writeAudit(prisma, {
    userId: input.userId,
    action: 'CREATE',
    entityType: 'MerchantOrder',
    entityId: order.id,
    afterJson: order,
  })

  return order
}

export interface UpdateMerchantOrderInput {
  description?: string | null
  estimatedGoodsValue?: string | null
  confirmedGoodsValue?: string | null
  goodsCurrencyId?: string | null
  expectedArrivalDate?: string | null
  actualArrivalDate?: string | null
  notes?: string | null
  status?: MerchantOrderStatus
  userId: string
}

export async function updateMerchantOrder(
  prisma: Tx,
  id: string,
  input: UpdateMerchantOrderInput,
) {
  const before = await prisma.merchantOrder.findUnique({ where: { id } })
  if (!before) throw new AppError('NOT_FOUND', 'Merchant order not found.', 404)

  const order = await prisma.merchantOrder.update({
    where: { id },
    data: {
      ...(input.description !== undefined && { description: input.description?.trim() ?? '' }),
      ...(input.estimatedGoodsValue !== undefined && {
        estimatedGoodsValue: input.estimatedGoodsValue,
      }),
      ...(input.confirmedGoodsValue !== undefined && {
        confirmedGoodsValue: input.confirmedGoodsValue,
      }),
      ...(input.goodsCurrencyId !== undefined && { goodsCurrencyId: input.goodsCurrencyId }),
      ...(input.expectedArrivalDate !== undefined && {
        expectedArrivalDate: input.expectedArrivalDate
          ? new Date(input.expectedArrivalDate)
          : null,
      }),
      ...(input.actualArrivalDate !== undefined && {
        actualArrivalDate: input.actualArrivalDate
          ? new Date(input.actualArrivalDate)
          : null,
      }),
      ...(input.notes !== undefined && { notes: input.notes }),
      ...(input.status !== undefined && { status: input.status }),
    },
    include: merchantOrderInclude,
  })

  await writeAudit(prisma, {
    userId: input.userId,
    action: 'UPDATE',
    entityType: 'MerchantOrder',
    entityId: id,
    beforeJson: before,
    afterJson: order,
  })

  return order
}

// ─── WhatsApp notification confirmation ──────────────────────────────────────

/** Manual staff confirmation only — sets whatsappNotifiedAt. Never triggers WABA send. */
export async function confirmCustomerOrderWhatsapp(
  prisma: Tx,
  customerOrderId: string,
  userId: string,
): Promise<{ customerPhone: string | null; customerName: string; orderNumber: string }> {
  const order = await prisma.customerOrder.findUnique({
    where: { id: customerOrderId },
    include: { customer: { select: { name: true, whatsApp: true } } },
  })
  if (!order) throw new AppError('NOT_FOUND', 'Customer order not found.', 404)

  await prisma.customerOrder.update({
    where: { id: customerOrderId },
    data: { whatsappNotifiedAt: new Date() },
  })

  await writeAudit(prisma, {
    userId,
    action: 'STATUS_CHANGE',
    entityType: 'CustomerOrder',
    entityId: customerOrderId,
    afterJson: { whatsappNotifiedAt: new Date().toISOString() },
  })

  return {
    customerPhone: order.customer.whatsApp,
    customerName: order.customer.name,
    orderNumber: order.orderNumber,
  }
}

/** Manual staff confirmation only — sets whatsappNotifiedAt. Never triggers WABA send. */
export async function confirmMerchantOrderWhatsapp(
  prisma: Tx,
  merchantOrderId: string,
  userId: string,
): Promise<{ customerPhone: string | null; customerName: string; merchantOrderNumber: string }> {
  const order = await prisma.merchantOrder.findUnique({
    where: { id: merchantOrderId },
    include: {
      customer: { select: { name: true, whatsApp: true } },
    },
  })
  if (!order) throw new AppError('NOT_FOUND', 'Merchant order not found.', 404)

  await prisma.merchantOrder.update({
    where: { id: merchantOrderId },
    data: { whatsappNotifiedAt: new Date() },
  })

  await writeAudit(prisma, {
    userId,
    action: 'STATUS_CHANGE',
    entityType: 'MerchantOrder',
    entityId: merchantOrderId,
    afterJson: { whatsappNotifiedAt: new Date().toISOString() },
  })

  return {
    customerPhone: order.customer.whatsApp,
    customerName: order.customer.name,
    merchantOrderNumber: order.merchantOrderNumber,
  }
}

// ─── Deposit recording ────────────────────────────────────────────────────────

export async function recordOrderDeposit(
  prisma: PrismaClient,
  customerOrderId: string,
  input: {
    amount: string
    userId: string
    notes?: string | null
    cashboxAccountId?: string | null
    /** Same key twice (a double click, a retry) records the deposit once. */
    clientMutationId?: string | null
    /** Fee taken by the money-transfer service (see transferFee.ts). */
    transferFee?: string
    feeBorneBy?: FeeBorneBy
  },
): Promise<void> {
  return financialTransaction(prisma, async (tx) => {
    // Lock the order so two deposits saved at the same moment add up correctly.
    await lockRow(tx, 'customer_orders', customerOrderId)
    const order = await tx.customerOrder.findUnique({ where: { id: customerOrderId }, include: { customer: { include: { account: true } } } })
    if (!order) throw new AppError('NOT_FOUND', 'Customer order not found.', 404)

    if (input.clientMutationId) {
      const done = await tx.ledgerEntry.findUnique({ where: { clientMutationId: `${input.clientMutationId}:customer` } })
      if (done) return
    }

    const amt = money(input.amount)
    if (amt.lte(0)) throw new AppError('INVALID_AMOUNT', 'Deposit amount must be greater than zero.', 400)
    const fee = checkFee(amt, input.transferFee, input.feeBorneBy)
    if (fee.gt(0) && !input.cashboxAccountId) throw new AppError('CASHBOX_REQUIRED', 'Select the cashbox that received the deposit (the amount after the fee).', 422)

    // A deposit is money received, so it must reach the ledger: without a cashbox or a currency it was only
    // added to the order's "deposit collected" figure and never lowered the customer's balance.
    const currencyId = order.goodsCurrencyId ?? order.customer.account?.currencyId ?? null
    if (!currencyId) {
      throw new AppError('CURRENCY_REQUIRED', 'Set the goods currency on this order before recording a deposit.', 422)
    }
    if (!input.cashboxAccountId) {
      throw new AppError('CASHBOX_REQUIRED', 'Select the cashbox the deposit was paid into.', 422)
    }

    const before = { depositCollected: order.depositCollected.toString() }
    const newDeposit = money(order.depositCollected.toString()).plus(amt)

    await tx.customerOrder.update({
      where: { id: customerOrderId },
      data: { depositCollected: newDeposit.toString() },
    })

    // Post the deposit to the ledger so it appears in the customer's account balance and statement.
    {
      await assertInternalCashboxAccount(tx, input.cashboxAccountId, currencyId, 'CUSTOMER_PAYS')
      const customerAccount = await ensureCustomerAccount(tx, order.customerId, currencyId)

      const now = new Date()
      await createLedgerEntry(tx, {
        accountId: customerAccount.id,
        type: 'ADVANCE',
        referenceType: 'MANUAL',
        referenceId: customerOrderId,
        description: `Deposit for order ${order.orderNumber}${input.notes ? ` — ${input.notes}` : ''}`,
        debit: 0,
        credit: amt,
        currencyId,
        occurredAt: now,
        createdById: input.userId,
        clientMutationId: input.clientMutationId ? `${input.clientMutationId}:customer` : undefined,
      })
      await createLedgerEntry(tx, {
        accountId: input.cashboxAccountId,
        type: 'COLLECTION',
        referenceType: 'MANUAL',
        referenceId: customerOrderId,
        description: `Deposit received — order ${order.orderNumber}${fee.gt(0) ? ` (after a ${fee.toFixed(2)} transfer fee)` : ''}`,
        debit: money(amt.minus(fee)),
        credit: 0,
        currencyId,
        occurredAt: now,
        createdById: input.userId,
        clientMutationId: input.clientMutationId ? `${input.clientMutationId}:cashbox` : undefined,
      })
      if (fee.gt(0)) {
        const anchor = await tx.ledgerEntry.findFirst({ where: { accountId: customerAccount.id, referenceType: 'MANUAL', referenceId: customerOrderId, type: 'ADVANCE', occurredAt: now }, orderBy: { entryNumber: 'desc' } })
        await postTransferFee(tx, { customerAccountId: customerAccount.id, currencyId, fee, borneBy: input.feeBorneBy!, referenceId: customerOrderId, occurredAt: now, createdById: input.userId, label: `deposit on order ${order.orderNumber}`, clientMutationId: input.clientMutationId ? `${input.clientMutationId}:transfer` : undefined, sourceType: 'DepositTransferFee', sourceId: anchor!.id })
      }
    }

    await writeAudit(tx, {
      userId: input.userId,
      action: 'PAYMENT',
      entityType: 'CustomerOrder',
      entityId: customerOrderId,
      beforeJson: before,
      afterJson: { depositCollected: newDeposit.toString(), addedAmount: input.amount, notes: input.notes },
    })
    // A deposit pays the order's own charges first, then the customer's others: refresh deliveries and all orders.
    await refreshDeliveryPaymentStatuses(tx, [order.customerId])
  })
}

// ─── Re-export enum constants for use in routes ───────────────────────────────
export { CustomerOrderStatus, MerchantOrderStatus, PaymentStatus }

// ─── Status auto-sync ────────────────────────────────────────────────────────
// Called whenever a receiving is created/updated under a merchant order,
// or whenever a receiving's status changes (e.g. shipment created).

const SHIPPED_RECEIVING_STATUSES: ReceivingStatus[] = [
  ReceivingStatus.SHIPMENT_CREATED,
  ReceivingStatus.ASSIGNED_TO_LOAD,
]

/**
 * Recalculates the status of one merchant order from its linked receivings,
 * then cascades to syncCustomerOrderStatus for the parent.
 * Safe to call inside or outside a transaction.
 */
export async function syncMerchantOrderStatus(prisma: Tx, merchantOrderId: string): Promise<void> {
  const mo = await prisma.merchantOrder.findUnique({
    where: { id: merchantOrderId },
    select: {
      id: true,
      status: true,
      customerOrderId: true,
      receivings: { select: { id: true, status: true } },
      receivingLines: { select: { id: true, weightKg: true, shipment: { select: { id: true } } } },
    },
  })
  if (!mo) return

  // A customer's line of a shared carton counts like a carton of its own.
  const receivings = [
    ...mo.receivings,
    ...mo.receivingLines.map((l) => ({ id: l.id, status: l.shipment ? ReceivingStatus.SHIPMENT_CREATED : l.weightKg == null ? ReceivingStatus.INCOMPLETE : ReceivingStatus.RECEIVED })),
  ]
  let newStatus: MerchantOrderStatus

  if (receivings.length === 0) {
    newStatus = MerchantOrderStatus.PENDING
  } else {
    const allShipped = receivings.every(r => SHIPPED_RECEIVING_STATUSES.includes(r.status))
    const anyShipped = receivings.some(r => SHIPPED_RECEIVING_STATUSES.includes(r.status))
    const allReceived = receivings.every(r => r.status !== ReceivingStatus.INCOMPLETE)

    if (allShipped) {
      newStatus = MerchantOrderStatus.SHIPPED
    } else if (anyShipped) {
      newStatus = MerchantOrderStatus.ASSIGNED_TO_SHIPMENT
    } else if (allReceived && receivings.length > 0) {
      newStatus = MerchantOrderStatus.RECEIVED
    } else {
      newStatus = MerchantOrderStatus.PARTIALLY_RECEIVED
    }
  }

  if (newStatus !== mo.status) {
    await prisma.merchantOrder.update({
      where: { id: merchantOrderId },
      data: { status: newStatus },
    })
  }

  await syncCustomerOrderStatus(prisma, mo.customerOrderId)
}

/**
 * Recalculates the status of one customer order from its merchant orders' statuses.
 * Does not touch orders with status CANCELLED or COMPLETED.
 */
export async function syncCustomerOrderStatus(prisma: Tx, customerOrderId: string): Promise<void> {
  const co = await prisma.customerOrder.findUnique({
    where: { id: customerOrderId },
    select: {
      id: true,
      status: true,
      merchantOrders: { select: { status: true } },
      receivings: { where: { merchantOrderId: null }, select: { shipment: { select: { status: true } }, lines: { select: { shipment: { select: { status: true } } } } } },
      receivingLines: { where: { merchantOrderId: null }, select: { shipment: { select: { status: true } } } },
    },
  })
  if (!co) return
  if (co.status === CustomerOrderStatus.CANCELLED || co.status === CustomerOrderStatus.COMPLETED) return

  const merchantOrders = co.merchantOrders
  if (merchantOrders.length === 0) {
    // An order without merchant orders follows the goods linked to it directly. Nobody can say from here that all
    // the goods have come, so it stays In progress until shipping starts; staff complete it by hand.
    const goods = [...co.receivings, ...co.receivingLines.map((l) => ({ shipment: l.shipment, lines: [] as Array<{ shipment: { status: string } | null }> }))]
    if (goods.length === 0) return
    const shipmentsOf = (r: (typeof goods)[number]) => [r.shipment, ...r.lines.map((l) => l.shipment)].flatMap((x) => (x ? [x.status as string] : []))
    const SHIPPED = new Set(['LOADING', 'ON_THE_WAY', 'ARRIVED', 'READY_FOR_DELIVERY', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED'])
    const anyShipped = goods.some((r) => shipmentsOf(r).some((st) => SHIPPED.has(st)))
    const next = anyShipped ? CustomerOrderStatus.PARTIALLY_SHIPPED : CustomerOrderStatus.IN_PROGRESS
    if (next !== co.status) await prisma.customerOrder.update({ where: { id: customerOrderId }, data: { status: next } })
    return
  }

  let newStatus: CustomerOrderStatus

  const allShipped = merchantOrders.every(m => m.status === MerchantOrderStatus.SHIPPED)
  const anyAssignedOrShipped = merchantOrders.some(
    m => m.status === MerchantOrderStatus.ASSIGNED_TO_SHIPMENT || m.status === MerchantOrderStatus.SHIPPED,
  )
  const allReceived = merchantOrders.every(
    m =>
      m.status === MerchantOrderStatus.RECEIVED ||
      m.status === MerchantOrderStatus.ASSIGNED_TO_SHIPMENT ||
      m.status === MerchantOrderStatus.SHIPPED,
  )
  const anyProgress = merchantOrders.some(m => m.status !== MerchantOrderStatus.PENDING)

  if (allShipped) {
    newStatus = CustomerOrderStatus.SHIPPED
  } else if (anyAssignedOrShipped) {
    newStatus = CustomerOrderStatus.PARTIALLY_SHIPPED
  } else if (allReceived) {
    newStatus = CustomerOrderStatus.FULLY_RECEIVED
  } else if (anyProgress) {
    newStatus = CustomerOrderStatus.IN_PROGRESS
  } else {
    newStatus = CustomerOrderStatus.OPEN
  }

  if (newStatus !== co.status) {
    await prisma.customerOrder.update({
      where: { id: customerOrderId },
      data: { status: newStatus },
    })
  }
}
