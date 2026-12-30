import { useState } from 'react'
import { useAuth } from '../../app/providers/AuthProvider'
import { useCustomerOrdersList } from '../../hooks/queries/useCustomerOrders'
import { formatDate, formatMoney } from '../../lib/formatters'
import { goodsToConfirm, orderMoneyRows } from '../../lib/orderMoney'
import { cn } from '../../lib/cn'

const STATUS: Record<string, string> = {
  OPEN: 'Open', IN_PROGRESS: 'In progress', FULLY_RECEIVED: 'Received', PARTIALLY_SHIPPED: 'Partly shipped', SHIPPED: 'Shipped', COMPLETED: 'Completed', CANCELLED: 'Cancelled',
}

/** Every order the customer made before, newest first, with what each one cost, what was paid and what is left. */
export function CustomerPreviousOrders({ customerId }: { customerId: string }) {
  const { can } = useAuth()
  const [size, setSize] = useState(10)
  const orders = useCustomerOrdersList({ customerId, pageSize: size }, { enabled: can('orders:read') })
  if (!can('orders:read')) return null
  const rows = (orders.data?.data ?? []).filter((o) => o.customerId === customerId)
  const total = orders.data?.pagination.total ?? 0
  return (
    <section aria-label="Previous orders" data-testid="previous-orders">
      <h3 className="mb-2 text-[14px] font-semibold">Previous orders {total > 0 ? <span className="font-normal text-[var(--color-text-muted)]">({total})</span> : null}</h3>
      {orders.isPending ? <div className="skeleton-pulse h-16 rounded-[var(--radius-md)]" /> : null}
      {orders.isError ? <button type="button" onClick={() => void orders.refetch()} className="text-[13px] font-semibold text-[var(--color-danger-text)] hover:underline">The orders could not be loaded. Try again</button> : null}
      {orders.data && rows.length === 0 ? <p className="text-[12.5px] text-[var(--color-text-muted)]">This is the customer’s first order.</p> : null}
      {rows.length ? (
        <ul className="divide-y divide-[var(--color-border)] rounded-[var(--radius-md)] border border-[var(--color-border)]">
          {rows.map((o) => {
            const money = orderMoneyRows(o)
            const waiting = goodsToConfirm(o)
            return (
              <li key={o.id} className="px-3 py-2.5 text-[12.5px]">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-[var(--font-mono)] text-[13px] font-bold">{o.orderNumber}</span>
                  <span className="text-[var(--color-text-secondary)]">{STATUS[o.status] ?? o.status}</span>
                  <span className="ml-auto text-[var(--color-text-muted)]">{formatDate(o.createdAt)}</span>
                </div>
                {o.description ? <p dir="auto" className="truncate text-[var(--color-text-secondary)]">{o.description}</p> : null}
                {money.map((m) => (
                  <p key={m.code} className="mt-0.5 flex flex-wrap gap-x-4 tabular-nums">
                    <span>Total <b>{formatMoney(m.total, m.code)}</b></span>
                    <span>Paid <b>{formatMoney(m.paid, m.code)}</b></span>
                    <span className={cn(Number(m.left) > 0 ? 'text-[var(--color-danger-text)]' : 'text-[var(--color-success-text)]')}>Left <b>{formatMoney(m.left, m.code)}</b></span>
                  </p>
                ))}
                {waiting ? <p className="mt-0.5 text-[var(--color-warning-text)]">Goods {waiting} not confirmed yet</p> : money.length === 0 ? <p className="mt-0.5 text-[var(--color-text-muted)]">Nothing charged yet</p> : null}
              </li>
            )
          })}
        </ul>
      ) : null}
      {rows.length < total ? <button type="button" onClick={() => setSize((n) => Math.min(100, n + 20))} className="mt-2 text-[12.5px] font-semibold text-[var(--color-brand-link)] hover:underline">Show more ({total - rows.length})</button> : null}
    </section>
  )
}
