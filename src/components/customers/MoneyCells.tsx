import type { ApiCustomerOrderListItem } from '../../api/customerOrders'
import type { CustomerMoneyRow } from '../../api/operationsFlow'
import { cn } from '../../lib/cn'
import { formatMoney, formatWeight } from '../../lib/formatters'
import { goodsToConfirm, orderMoneyRows } from '../../lib/orderMoney'

const None = () => <span className="text-[var(--color-text-muted)]">—</span>
const above = (v: string | null | undefined) => Number(v ?? 0) > 0

/** One figure per currency, stacked. Currencies are never added together. */
export function MoneyStack({ rows, tone }: { rows: Array<{ code: string; amount: string }>; tone?: 'owed' | 'good' }) {
  if (!rows.length) return <None />
  return (
    <span className="flex flex-col items-end tabular-nums whitespace-nowrap">
      {rows.map((r) => (
        <span key={r.code} className={cn('font-semibold', above(r.amount) && tone === 'owed' && 'text-[var(--color-warning-text)]', above(r.amount) && tone === 'good' && 'text-[var(--color-success-text)]')}>{formatMoney(r.amount, r.code)}</span>
      ))}
    </span>
  )
}

/** The customer's ledger balance in words: owes, in credit, or nothing owed. */
export function CustomerBalanceCell({ money }: { money: CustomerMoneyRow[] | null | undefined }) {
  if (!money) return <None />
  const open = money.filter((m) => Number(m.balance ?? 0) !== 0)
  if (!open.length) return <span className="text-[12.5px] whitespace-nowrap text-[var(--color-success-text)]">Nothing owed</span>
  return (
    <span className="flex flex-col text-[12.5px] font-semibold tabular-nums whitespace-nowrap">
      {open.map((m) => {
        const owes = Number(m.balance) > 0
        return <span key={m.currency} className={owes ? 'text-[var(--color-danger-text)]' : 'text-[var(--color-success-text)]'}>{owes ? 'Owes' : 'In credit'} {formatMoney((m.balance ?? '0').replace('-', ''), m.currency)}</span>
      })}
    </span>
  )
}

/** Table headings and cells that show an order's goods and money without opening it. Use both together. */
export function OrderFactsHead({ customer = true }: { customer?: boolean }) {
  return <><th>Goods</th><th className="col-numeric">Total</th><th className="col-numeric">Paid</th><th className="col-numeric">Left to pay</th>{customer ? <th>Customer balance</th> : null}</>
}

export function OrderFactsCells({ order, customer = true }: { order: ApiCustomerOrderListItem; customer?: boolean }) {
  const g = order.goods
  const rows = orderMoneyRows(order)
  const waiting = goodsToConfirm(order)
  return (
    <>
      <td className="whitespace-nowrap">
        {g ? (
          <>
            <span className="block">{g.cartons} carton{g.cartons === 1 ? '' : 's'} · {formatWeight(g.weightKg)}</span>
            {g.toWeigh ? <span className="block text-[11.5px] text-[var(--color-warning-text)]">{g.toWeigh} to weigh</span> : null}
          </>
        ) : <span className="text-[var(--color-text-muted)]">Nothing received</span>}
      </td>
      <td className="col-numeric">
        <MoneyStack rows={rows.map((r) => ({ code: r.code, amount: r.total }))} />
        {waiting ? <span className="block text-[11.5px] whitespace-nowrap text-[var(--color-warning-text)]">+ {waiting} goods to confirm</span> : null}
      </td>
      <td className="col-numeric"><MoneyStack rows={rows.map((r) => ({ code: r.code, amount: r.paid }))} tone="good" /></td>
      <td className="col-numeric"><MoneyStack rows={rows.map((r) => ({ code: r.code, amount: r.left }))} tone="owed" /></td>
      {customer ? <td><CustomerBalanceCell money={order.customerMoney} /></td> : null}
    </>
  )
}
