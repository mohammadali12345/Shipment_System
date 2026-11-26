import type { PrismaClient } from '@prisma/client'
import { AppError } from '../../utils/errors.js'
import { money } from '../../utils/decimal.js'

/**
 * Customer 360: one chronological history across the customer's records — orders, merchant orders, goods received
 * (including their lines in shared cartons), shipments and loads, deliveries and their status changes, money on the
 * account, invoices, credit notes and goods returns. Read-only and computed from the existing tables every time.
 *
 * Visibility follows the caller's permissions: money lines (ledger, amounts) only with finance-sensitive access,
 * invoices only with invoices:read. Nothing here changes data.
 */

export type TimelineKind =
  | 'CUSTOMER' | 'ORDER' | 'MERCHANT_ORDER' | 'RECEIVING' | 'SHIPMENT' | 'DELIVERY' | 'MONEY' | 'INVOICE' | 'CREDIT_NOTE' | 'GOODS_RETURN'

export interface TimelineEvent {
  id: string
  at: string
  kind: TimelineKind
  title: string
  detail: string | null
  amount: string | null
  currency: string | null
  /** Where the record opens in the client. */
  link: { type: 'order' | 'receiving' | 'shipment' | 'load' | 'delivery' | 'invoice' | 'customer'; id: string; label: string } | null
  by: string | null
}

const ENTRY_LABEL: Record<string, string> = {
  SHIPPING_CHARGE: 'Shipping charged', GOODS_CHARGE: 'Goods funded for you', COMMISSION: 'Commission', PAYMENT: 'Payment',
  COLLECTION: 'Paid at the door', ADDITIONAL_FEE: 'Additional fee', ADVANCE: 'Deposit / credit', REPAYMENT: 'Repayment',
  ADJUSTMENT: 'Adjustment', SETTLEMENT: 'Settlement', TRANSFER: 'Transfer',
}
const words = (s: string) => s.toLowerCase().replace(/_/g, ' ')

export async function getCustomerTimeline(
  prisma: PrismaClient,
  customerId: string,
  opts: { canSeeMoney: boolean; canSeeInvoices: boolean; limit?: number },
): Promise<{ events: TimelineEvent[]; truncated: boolean }> {
  const customer = await prisma.customer.findFirst({ where: { id: customerId, deletedAt: null }, select: { id: true, code: true, name: true, createdAt: true, createdBy: { select: { name: true } } } })
  if (!customer) throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found.', 404)
  const limit = Math.min(Math.max(opts.limit ?? 300, 20), 1000)
  const events: TimelineEvent[] = []
  const push = (e: Omit<TimelineEvent, 'amount' | 'currency' | 'by' | 'detail'> & Partial<Pick<TimelineEvent, 'amount' | 'currency' | 'by' | 'detail'>>) =>
    events.push({ amount: null, currency: null, by: null, detail: null, ...e })

  const [orders, merchantOrders, receivings, shipments, deliveries, customerAudit] = await Promise.all([
    prisma.customerOrder.findMany({ where: { customerId }, select: { id: true, orderNumber: true, status: true, createdAt: true, description: true } }),
    prisma.merchantOrder.findMany({ where: { customerId }, select: { id: true, merchantOrderNumber: true, createdAt: true, customerOrderId: true, merchant: { select: { name: true } } } }),
    prisma.receiving.findMany({
      where: { OR: [{ customerId }, { lines: { some: { customerId } } }] },
      select: {
        id: true, receivingNumber: true, receivedAt: true, customerId: true, goodsInvoiceValue: true, goodsCurrency: { select: { code: true } },
        merchant: { select: { name: true } }, createdBy: { select: { name: true } },
        lines: { select: { customerId: true, goodsInvoiceValue: true } },
      },
    }),
    prisma.shipment.findMany({ where: { customerId }, select: { id: true, shipmentNumber: true, createdAt: true, method: true, weightKg: true, load: { select: { id: true, loadNumber: true } } } }),
    prisma.delivery.findMany({ where: { customerId }, select: { id: true, deliveryNumber: true, createdAt: true, shipmentId: true, shipment: { select: { shipmentNumber: true } } } }),
    prisma.auditLog.findMany({ where: { entityType: 'Customer', entityId: customerId }, select: { id: true, action: true, createdAt: true, user: { select: { name: true } } } }),
  ])

  push({ id: `c-${customer.id}`, at: customer.createdAt.toISOString(), kind: 'CUSTOMER', title: `Customer ${customer.code} registered`, link: null, by: customer.createdBy?.name ?? null })
  for (const a of customerAudit) {
    if (a.action === 'CREATE') continue
    push({ id: `ca-${a.id}`, at: a.createdAt.toISOString(), kind: 'CUSTOMER', title: `Customer record: ${words(a.action)}`, link: null, by: a.user?.name ?? null })
  }
  for (const o of orders) push({ id: `o-${o.id}`, at: o.createdAt.toISOString(), kind: 'ORDER', title: `Order ${o.orderNumber} opened`, detail: o.description ?? null, link: { type: 'order', id: o.id, label: o.orderNumber } })
  for (const m of merchantOrders) push({ id: `mo-${m.id}`, at: m.createdAt.toISOString(), kind: 'MERCHANT_ORDER', title: `Merchant order ${m.merchantOrderNumber} — ${m.merchant.name}`, link: { type: 'order', id: m.customerOrderId, label: m.merchantOrderNumber } })
  for (const r of receivings) {
    const mine = r.lines.filter((l) => l.customerId === customerId)
    const shared = r.lines.some((l) => l.customerId !== customerId) || r.customerId !== customerId
    const value = shared && mine.length ? mine.reduce((t, l) => t.plus(l.goodsInvoiceValue.toString()), money(0)) : money(r.goodsInvoiceValue.toString())
    push({
      id: `r-${r.id}`, at: r.receivedAt.toISOString(), kind: 'RECEIVING',
      title: `Goods received ${r.receivingNumber} from ${r.merchant.name}${shared ? ' (shared carton)' : ''}`,
      detail: `Goods value ${r.goodsCurrency.code} ${value.toFixed(2)}${shared ? ' — your lines only' : ''}`,
      link: { type: 'receiving', id: r.id, label: r.receivingNumber }, by: r.createdBy?.name ?? null,
    })
  }
  for (const s of shipments) {
    push({ id: `s-${s.id}`, at: s.createdAt.toISOString(), kind: 'SHIPMENT', title: `Shipment ${s.shipmentNumber} created (${words(s.method)}, ${Number(s.weightKg)} kg)`, detail: s.load ? `On load ${s.load.loadNumber}` : null, link: { type: 'shipment', id: s.id, label: s.shipmentNumber } })
  }
  const deliveryIds = deliveries.map((d) => d.id)
  const deliveryAudit = deliveryIds.length
    ? await prisma.auditLog.findMany({ where: { entityType: 'Delivery', entityId: { in: deliveryIds }, action: { in: ['STATUS_CHANGE', 'ASSIGNMENT'] } }, select: { id: true, entityId: true, action: true, afterJson: true, createdAt: true, user: { select: { name: true } } } })
    : []
  for (const d of deliveries) {
    push({ id: `d-${d.id}`, at: d.createdAt.toISOString(), kind: 'DELIVERY', title: `Arrived in Lebanon — delivery ${d.deliveryNumber ?? ''} for ${d.shipment.shipmentNumber}`, link: { type: 'shipment', id: d.shipmentId, label: d.shipment.shipmentNumber } })
  }
  for (const a of deliveryAudit) {
    const d = deliveries.find((x) => x.id === a.entityId)!
    const after = (a.afterJson ?? {}) as Record<string, unknown>
    const status = typeof after.deliveryStatus === 'string' ? after.deliveryStatus : typeof after.status === 'string' ? after.status : null
    push({
      id: `da-${a.id}`, at: a.createdAt.toISOString(), kind: 'DELIVERY',
      title: a.action === 'ASSIGNMENT' ? `Driver assigned — ${d.shipment.shipmentNumber}` : `Delivery ${status ? words(status) : 'updated'} — ${d.shipment.shipmentNumber}`,
      detail: typeof after.reason === 'string' ? after.reason : null,
      link: { type: 'shipment', id: d.shipmentId, label: d.shipment.shipmentNumber }, by: a.user?.name ?? null,
    })
  }

  if (opts.canSeeMoney) {
    const entries = await prisma.ledgerEntry.findMany({
      where: { account: { customerId, type: 'CUSTOMER' } },
      select: { id: true, entryNumber: true, type: true, referenceType: true, referenceId: true, description: true, debit: true, credit: true, occurredAt: true, reversesEntryId: true, reversalId: true, currency: { select: { code: true } }, createdBy: { select: { name: true } } },
    })
    const shipmentById = new Map(shipments.map((s) => [s.id, s]))
    for (const e of entries) {
      const debit = money(e.debit.toString()), credit = money(e.credit.toString())
      const isCreditNote = e.type === 'ADJUSTMENT' && e.referenceType === 'SHIPMENT' && credit.gt(0) && !e.reversesEntryId
      const isRefund = e.referenceType === 'GOODS_RETURN'
      const ship = e.referenceType === 'SHIPMENT' && e.referenceId ? shipmentById.get(e.referenceId) : undefined
      push({
        id: `l-${e.id}`, at: e.occurredAt.toISOString(),
        kind: isCreditNote ? 'CREDIT_NOTE' : 'MONEY',
        title: e.reversesEntryId ? `Reversal — ${ENTRY_LABEL[e.type] ?? words(e.type)}` : isCreditNote ? 'Credit note (shipping)' : isRefund ? 'Goods refund' : (ENTRY_LABEL[e.type] ?? words(e.type)),
        detail: `${e.description}${e.reversalId && !e.reversesEntryId ? ' · reversed later' : ''}`,
        amount: (debit.gt(0) ? debit : credit.negated()).toFixed(2), currency: e.currency.code,
        link: ship ? { type: 'shipment', id: ship.id, label: ship.shipmentNumber } : null,
        by: e.createdBy?.name ?? null,
      })
    }
  }
  if (opts.canSeeInvoices) {
    const invoices = await prisma.invoice.findMany({ where: { customerId }, select: { id: true, invoiceNumber: true, issuedAt: true, totalAmount: true, issuedBy: { select: { name: true } }, void: { select: { voidedAt: true, reason: true, voidedBy: { select: { name: true } } } } } })
    for (const i of invoices) {
      push({ id: `i-${i.id}`, at: i.issuedAt.toISOString(), kind: 'INVOICE', title: `Invoice ${i.invoiceNumber} issued`, amount: opts.canSeeMoney ? money(i.totalAmount.toString()).toFixed(2) : null, link: { type: 'invoice', id: i.id, label: i.invoiceNumber }, by: i.issuedBy?.name ?? null })
      if (i.void) push({ id: `iv-${i.id}`, at: i.void.voidedAt.toISOString(), kind: 'INVOICE', title: `Invoice ${i.invoiceNumber} voided`, detail: i.void.reason, link: { type: 'invoice', id: i.id, label: i.invoiceNumber }, by: i.void.voidedBy?.name ?? null })
    }
  }
  const returns = await prisma.goodsReturn.findMany({ where: { customerId }, select: { id: true, returnNumber: true, receivingId: true, createdAt: true, returnedValue: true, reason: true, receiving: { select: { receivingNumber: true } } } })
  const returnAudit = returns.length
    ? await prisma.auditLog.findMany({ where: { entityType: 'GoodsReturn', entityId: { in: returns.map((r) => r.id) }, action: { not: 'CREATE' } }, select: { id: true, entityId: true, action: true, afterJson: true, createdAt: true, user: { select: { name: true } } } })
    : []
  for (const r of returns) {
    push({ id: `gr-${r.id}`, at: r.createdAt.toISOString(), kind: 'GOODS_RETURN', title: `Goods return ${r.returnNumber} recorded (${r.receiving.receivingNumber})`, detail: r.reason, link: { type: 'receiving', id: r.receivingId, label: r.receiving.receivingNumber } })
  }
  const RETURN_ACTION: Record<string, string> = { STATUS_CHANGE: 'goods moved', APPROVAL: 'refund decision', PAYMENT: 'merchant refunded', REVERSAL: 're-opened' }
  for (const a of returnAudit) {
    const r = returns.find((x) => x.id === a.entityId)!
    const after = (a.afterJson ?? {}) as Record<string, unknown>
    const what = typeof after.physicalStatus === 'string' ? words(after.physicalStatus)
      : typeof after.refundStatus === 'string' ? words(after.refundStatus)
      : typeof after.decision === 'string' ? words(after.decision)
      : RETURN_ACTION[a.action] ?? words(a.action)
    push({ id: `gra-${a.id}`, at: a.createdAt.toISOString(), kind: 'GOODS_RETURN', title: `Goods return ${r.returnNumber}: ${what}`, link: { type: 'receiving', id: r.receivingId, label: r.receiving.receivingNumber }, by: a.user?.name ?? null })
  }

  events.sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))
  return { events: events.slice(0, limit), truncated: events.length > limit }
}
