import type { PrismaClient } from '@prisma/client'
import { d, money } from '../../utils/decimal.js'
import { allocateCustomerCredit, leftAtDoor } from './customerCredit.js'

/**
 * What a customer owes and holds, per currency, for staff who receive goods (Turkey) and dispatch. Read-only and built
 * from the same allocation as the statement (customerCredit.ts), so it always agrees with Finance:
 *  - balance: the customer's ledger balance (positive = owes us, negative = we hold their money);
 *  - goodsOwed: funded goods + commission still unpaid (after refunds, office goods payments and credit);
 *  - shippingAtDoor: shipping still to collect on open deliveries;
 *  - unusedCredit: money of the customer not yet used for any charge;
 *  - status: CLEAR, OWES or IN_CREDIT;
 *  - goodsUnpaid: funded goods are still unpaid (the amount itself is goodsOwed).
 */
export async function customerMoneySummary(prisma: PrismaClient, customerId: string) {
  const [accounts, credit, deliveries] = await Promise.all([
    prisma.account.findMany({ where: { type: 'CUSTOMER', customerId }, select: { id: true, currencyId: true, currency: { select: { code: true } } } }),
    allocateCustomerCredit(prisma, [customerId]),
    prisma.delivery.findMany({
      where: { customerId, deliveryStatus: { notIn: ['CANCELLED', 'RETURNED'] } },
      select: { id: true, amountDue: true, amountCollected: true, currencyId: true },
    }),
  ])
  const sums = accounts.length
    ? await prisma.ledgerEntry.groupBy({ by: ['accountId'], where: { accountId: { in: accounts.map((a) => a.id) } }, _sum: { debit: true, credit: true } })
    : []
  const rows = accounts.map((a) => {
    const s = sums.find((x) => x.accountId === a.id)
    const balance = money(d(s?._sum.debit?.toString() ?? '0').minus(s?._sum.credit?.toString() ?? '0'))
    let goodsOwed = money(0)
    for (const g of credit.byGoods.values()) {
      if (g.customerId !== customerId || g.currencyId !== a.currencyId) continue
      const left = money(g.funded.plus(g.commission).minus(g.refunded).minus(g.office).minus(g.deposit))
      if (left.gt(0)) goodsOwed = money(goodsOwed.plus(left))
    }
    let shippingAtDoor = money(0)
    for (const del of deliveries) {
      const c = credit.byDelivery.get(del.id)
      const currencyId = del.currencyId
      if (currencyId !== a.currencyId) continue
      shippingAtDoor = money(shippingAtDoor.plus(leftAtDoor(del, c)))
    }
    const unusedCredit = money(credit.unused.get(`${customerId}|${a.currencyId}`) ?? 0)
    const status = balance.gt(0) ? 'OWES' : balance.lt(0) || unusedCredit.gt(0) ? 'IN_CREDIT' : 'CLEAR'
    return {
      currencyId: a.currencyId, currency: a.currency.code, balance: balance.toFixed(2), goodsOwed: goodsOwed.toFixed(2),
      shippingAtDoor: shippingAtDoor.toFixed(2), unusedCredit: unusedCredit.toFixed(2), status, goodsUnpaid: goodsOwed.gt(0),
    }
  })
  return { customerId, currencies: rows }
}
