import type { Prisma, PrismaClient } from '@prisma/client'
import { d, money, weight } from '../../utils/decimal.js'

export interface OrderGoods {
  /** Goods entries saved for the order. */
  entries: number
  cartons: number
  pieces: number
  weightKg: string
  /** Entries still without a weight. */
  toWeigh: number
  /** Goods value by currency, and the part whose payment is not confirmed yet (so not charged). */
  value: Array<{ code: string; value: string; toConfirm: string }>
}

/** What was received for each order: only that order's own part of a shared carton. For the order lists. */
export async function orderGoods(db: PrismaClient | Prisma.TransactionClient, orderIds: string[]): Promise<Map<string, OrderGoods>> {
  const out = new Map<string, OrderGoods>()
  if (!orderIds.length) return out
  const wanted = new Set(orderIds)
  const rows = await db.receiving.findMany({
    where: { OR: [{ customerOrderId: { in: orderIds } }, { lines: { some: { customerOrderId: { in: orderIds } } } }] },
    select: {
      customerId: true, customerOrderId: true, parcels: true, pieces: true, weightKg: true, goodsInvoiceValue: true, noGoodsValue: true, goodsPostedAt: true, goodsResponsibility: true, goodsCurrency: { select: { code: true } },
      lines: { select: { customerId: true, customerOrderId: true, pieces: true, weightKg: true, goodsInvoiceValue: true, noGoodsValue: true, goodsCurrency: { select: { code: true } } } },
    },
  })
  type Part = { pieces: number; weightKg: unknown; goodsInvoiceValue: { toString(): string }; noGoodsValue: boolean; goodsCurrency: { code: string } }
  for (const r of rows) {
    const byOrder = new Map<string, Part[]>()
    const linked = r.lines.some((l) => l.customerOrderId)
    if (linked) for (const l of r.lines) { if (l.customerOrderId && wanted.has(l.customerOrderId)) byOrder.set(l.customerOrderId, [...(byOrder.get(l.customerOrderId) ?? []), l]) }
    else if (r.customerOrderId) {
      const own = r.lines.filter((l) => l.customerId === r.customerId)
      byOrder.set(r.customerOrderId, own.length && own.length < r.lines.length ? own : [r])
    }
    for (const [orderId, parts] of byOrder) {
      const g = out.get(orderId) ?? { entries: 0, cartons: 0, pieces: 0, weightKg: '0.000', toWeigh: 0, value: [] }
      g.entries += 1
      g.cartons += r.parcels
      if (parts.some((p) => p.weightKg == null)) g.toWeigh += 1
      for (const p of parts) {
        g.pieces += p.pieces
        g.weightKg = weight(d(g.weightKg).plus(p.weightKg == null ? 0 : String(p.weightKg))).toFixed(3)
        if (p.noGoodsValue) continue
        let v = g.value.find((x) => x.code === p.goodsCurrency.code)
        if (!v) g.value.push((v = { code: p.goodsCurrency.code, value: '0.00', toConfirm: '0.00' }))
        v.value = money(d(v.value).plus(p.goodsInvoiceValue.toString())).toFixed(2)
        if (!r.goodsPostedAt && r.goodsResponsibility !== 'CUSTOMER_DIRECT') v.toConfirm = money(d(v.toConfirm).plus(p.goodsInvoiceValue.toString())).toFixed(2)
      }
      out.set(orderId, g)
    }
  }
  return out
}
