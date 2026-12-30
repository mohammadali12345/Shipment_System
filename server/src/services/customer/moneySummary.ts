import type { Prisma, PrismaClient } from '@prisma/client'
import type { Permission } from '../../auth/permissions.js'
import { goodsMoneyHidden } from '../../auth/moneyVisibility.js'
import { d, money } from '../../utils/decimal.js'
import { allocateCustomerCredit, leftAtDoor } from './customerCredit.js'

/**
 * What a customer owes, paid and still has, per currency. Read-only and built from the same allocation as the statement
 * (customerCredit.ts), so it always agrees with Finance:
 *  - balance: the customer's ledger balance (positive = owes us, negative = we hold their money);
 *  - goodsPaid / shippingPaid / feesPaid: the customer's money already used for each (door, office, deposit);
 *  - goodsOwed: funded goods + commission + transfer fee still unpaid (after refunds, office goods payments and credit);
 *  - shippingAtDoor: shipping still to collect on open deliveries;
 *  - unusedCredit: money of the customer not yet used for any charge;
 *  - goodsToConfirm / shippingComing: not charged yet (goods whose payment is not confirmed; shipments not arrived);
 *  - status: CLEAR, OWES or IN_CREDIT;
 *  - goodsUnpaid: funded goods are still unpaid (the amount itself is goodsOwed).
 */
export interface CustomerMoneyRow {
  currencyId: string
  currency: string
  status: 'CLEAR' | 'OWES' | 'IN_CREDIT'
  goodsUnpaid: boolean
  balance: string
  goodsOwed: string
  shippingAtDoor: string
  unusedCredit: string
  goodsPaid: string
  shippingPaid: string
  feesPaid: string
  goodsToConfirm: string | null
  shippingComing: string
}

type Db = Prisma.TransactionClient | PrismaClient

export async function customerMoneyRows(db: Db, customerIdsIn: string[]): Promise<Map<string, CustomerMoneyRow[]>> {
  const ids = [...new Set(customerIdsIn)]
  const out = new Map<string, CustomerMoneyRow[]>(ids.map((id) => [id, []]))
  if (!ids.length) return out
  const [accounts, credit, deliveries, shipments, unconfirmed] = await Promise.all([
    db.account.findMany({ where: { type: 'CUSTOMER', customerId: { in: ids } }, orderBy: { createdAt: 'asc' }, select: { id: true, customerId: true, currencyId: true, currency: { select: { code: true } } } }),
    allocateCustomerCredit(db, ids),
    db.delivery.findMany({
      where: { customerId: { in: ids }, deliveryStatus: { notIn: ['CANCELLED', 'RETURNED'] } },
      select: { id: true, customerId: true, amountDue: true, amountCollected: true, currencyId: true },
    }),
    db.shipment.findMany({ where: { customerId: { in: ids }, archivedAt: null, delivery: { is: null } }, select: { customerId: true, finalShippingCharge: true, shippingCurrencyId: true } }),
    db.receiving.findMany({
      where: {
        goodsPostedAt: null, OR: [{ customerId: { in: ids } }, { lines: { some: { customerId: { in: ids } } } }],
        NOT: { goodsResponsibility: 'CUSTOMER_DIRECT' },
      },
      select: { customerId: true, goodsInvoiceValue: true, noGoodsValue: true, goodsCurrencyId: true, lines: { select: { customerId: true, goodsInvoiceValue: true, noGoodsValue: true, goodsCurrencyId: true } } },
    }),
  ])
  const sums = accounts.length
    ? await db.ledgerEntry.groupBy({ by: ['accountId'], where: { accountId: { in: accounts.map((a) => a.id) } }, _sum: { debit: true, credit: true } })
    : []
  const add = (map: Map<string, ReturnType<typeof money>>, customerId: string, currencyId: string, amount: Parameters<typeof d>[0]) => {
    const k = `${customerId}|${currencyId}`
    map.set(k, money((map.get(k) ?? money(0)).plus(amount)))
  }
  const totals = () => new Map<string, ReturnType<typeof money>>()
  const [goodsOwed, goodsPaid, atDoor, shippingPaid, feesPaid, coming, toConfirm] = [totals(), totals(), totals(), totals(), totals(), totals(), totals()]
  for (const g of credit.byGoods.values()) {
    const left = money(g.funded.plus(g.commission).plus(g.transferFee).minus(g.refunded).minus(g.office).minus(g.deposit))
    if (left.gt(0)) add(goodsOwed, g.customerId, g.currencyId, left)
    add(goodsPaid, g.customerId, g.currencyId, g.office.plus(g.deposit))
  }
  for (const del of deliveries) {
    const c = credit.byDelivery.get(del.id)
    add(atDoor, del.customerId, del.currencyId, leftAtDoor(del, c))
    add(shippingPaid, del.customerId, del.currencyId, d(del.amountCollected.toString()).plus(c?.office ?? 0).plus(c?.deposit ?? 0))
  }
  for (const f of credit.byFee.values()) add(feesPaid, f.customerId, f.currencyId, f.deposit)
  for (const s of shipments) add(coming, s.customerId, s.shippingCurrencyId, s.finalShippingCharge.toString())
  for (const r of unconfirmed) {
    // On a shared carton only the customer's own part counts.
    const parts = r.lines.length ? r.lines : [r]
    for (const p of parts) if (!p.noGoodsValue && out.has(p.customerId)) add(toConfirm, p.customerId, p.goodsCurrencyId, p.goodsInvoiceValue.toString())
  }
  for (const a of accounts) {
    const k = `${a.customerId}|${a.currencyId}`
    const get = (m: Map<string, ReturnType<typeof money>>) => (m.get(k) ?? money(0)).toFixed(2)
    const s = sums.find((x) => x.accountId === a.id)
    const balance = money(d(s?._sum.debit?.toString() ?? '0').minus(s?._sum.credit?.toString() ?? '0'))
    const unusedCredit = money(credit.unused.get(k) ?? 0)
    out.get(a.customerId!)!.push({
      currencyId: a.currencyId, currency: a.currency.code,
      status: balance.gt(0) ? 'OWES' : balance.lt(0) || unusedCredit.gt(0) ? 'IN_CREDIT' : 'CLEAR', goodsUnpaid: goodsOwed.has(k),
      balance: balance.toFixed(2), goodsOwed: get(goodsOwed), shippingAtDoor: get(atDoor), unusedCredit: unusedCredit.toFixed(2),
      goodsPaid: get(goodsPaid), shippingPaid: get(shippingPaid), feesPaid: get(feesPaid), goodsToConfirm: get(toConfirm), shippingComing: get(coming),
    })
  }
  return out
}

export async function customerMoneySummary(db: Db, customerId: string) {
  return { customerId, currencies: (await customerMoneyRows(db, [customerId])).get(customerId) ?? [] }
}

/**
 * Who sees what a customer owes and paid (owner request, 22 Dec 2026): Finance, and the Turkey, depot and Lebanon staff
 * who work with the customer. Company totals, statements and profit still need `finance:sensitive`.
 */
export const canSeeCustomerMoney = (permissions: readonly Permission[]) =>
  (['finance:sensitive', 'receiving:read', 'arrival:read'] as const).some((p) => permissions.includes(p))

/** The value of goods not yet confirmed is what the goods cost, which depot and Lebanon staff never see. */
export const visibleMoney = (rows: CustomerMoneyRow[], permissions: readonly Permission[]) =>
  goodsMoneyHidden(permissions) ? rows.map((r) => ({ ...r, goodsToConfirm: null })) : rows
