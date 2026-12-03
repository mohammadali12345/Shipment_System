import { useQuery } from '@tanstack/react-query'
import { opsApi } from '../../api/operationsFlow'
import { formatMoney } from '../../lib/formatters'
import { StatusBadge } from '../ui/StatusBadge'

const STATUS = {
  CLEAR: { label: 'Nothing owed', variant: 'success' },
  OWES: { label: 'Owes money', variant: 'warning' },
  IN_CREDIT: { label: 'Has credit', variant: 'info' },
} as const

/**
 * The selected customer's money at a glance (receiving / dispatch). Amounts only for people with the finance-sensitive
 * right; others see the payment status alone. Same figures as the statement (server-side allocation).
 */
export function CustomerMoneyStrip({ customerId }: { customerId: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['customer-money', customerId],
    queryFn: ({ signal }) => opsApi.customerMoney(customerId, signal),
    staleTime: 15_000,
  })
  if (isLoading) return <div className="h-12 animate-pulse rounded-[var(--radius-md)] bg-[var(--color-surface-muted)]" aria-label="Loading customer balance" />
  if (isError || !data) return null
  if (data.currencies.length === 0) return <p className="text-[12px] text-[var(--color-text-muted)]">No money recorded for this customer yet.</p>
  return (
    <div className="flex flex-col gap-2" aria-label="Customer money">
      {data.currencies.map((c) => {
        const st = STATUS[c.status]
        return (
          <div key={c.currencyId} className="rounded-[var(--radius-md)] border border-[var(--color-border)] p-2.5 text-[12.5px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{c.currency}</span>
              <StatusBadge label={st.label} variant={st.variant} />
            </div>
            {data.amountsVisible ? (
              <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 tabular-nums sm:grid-cols-4">
                <div><dt className="text-[var(--color-text-muted)]">Balance</dt><dd className="font-semibold">{formatMoney(c.balance ?? '0', c.currency)}</dd></div>
                <div><dt className="text-[var(--color-text-muted)]">Goods owed</dt><dd>{formatMoney(c.goodsOwed ?? '0', c.currency)}</dd></div>
                <div><dt className="text-[var(--color-text-muted)]">Shipping to collect</dt><dd>{formatMoney(c.shippingAtDoor ?? '0', c.currency)}</dd></div>
                <div><dt className="text-[var(--color-text-muted)]">Available credit</dt><dd className="text-[var(--color-success-text)]">{formatMoney(c.unusedCredit ?? '0', c.currency)}</dd></div>
              </dl>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
