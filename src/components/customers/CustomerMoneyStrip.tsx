import { useQuery } from '@tanstack/react-query'
import { opsApi } from '../../api/operationsFlow'
import { cn } from '../../lib/cn'
import { formatMoney } from '../../lib/formatters'
import { StatusBadge } from '../ui/StatusBadge'

const STATUS = {
  CLEAR: { label: 'Nothing owed', variant: 'success' },
  OWES: { label: 'Owes money', variant: 'warning' },
  IN_CREDIT: { label: 'Has credit', variant: 'info' },
} as const

/**
 * The selected customer's money at a glance (receiving / dispatch). Amounts only for people with the finance-sensitive
 * right; others see the payment status alone. Same figures as the statement (server-side allocation). It refreshes by
 * itself, so a payment recorded in Finance shows here while the form is open.
 */
export function CustomerMoneyStrip({ customerId, compact = false }: { customerId: string; compact?: boolean }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['customer-money', customerId],
    queryFn: ({ signal }) => opsApi.customerMoney(customerId, signal),
    staleTime: 0,
    refetchInterval: 10_000,
  })
  if (isLoading) return <div className="h-7 animate-pulse rounded-[var(--radius-md)] bg-[var(--color-surface-muted)]" aria-label="Loading payment status" />
  if (isError || !data) return <p className="text-[12px] text-[var(--color-text-muted)]">Payment status not available.</p>
  if (data.currencies.length === 0) return <p className="text-[12px] text-[var(--color-text-muted)]">No money recorded for this customer yet.</p>
  return (
    <div className="flex flex-col gap-2" aria-label="Payment status" data-testid="customer-money">
      {data.currencies.map((c) => {
        const st = STATUS[c.status]
        const amounts: Array<[string, string | undefined]> = [['Balance', c.balance], ['Goods owed', c.goodsOwed], ['Shipping to collect', c.shippingAtDoor], ['Available credit', c.unusedCredit]]
        return (
          <div key={c.currencyId} className={cn('text-[12.5px]', !compact && 'rounded-[var(--radius-md)] border border-[var(--color-border)] p-2.5')}>
            <div className="flex flex-wrap items-center gap-1.5">
              {data.currencies.length > 1 || !compact ? <span className="font-semibold">{c.currency}</span> : null}
              <StatusBadge label={st.label} variant={st.variant} />
              {c.goodsUnpaid ? <StatusBadge label="Goods not paid" variant="warning" /> : null}
            </div>
            {data.amountsVisible ? (
              <dl className={cn('mt-2 tabular-nums', compact ? 'flex flex-col gap-1' : 'grid grid-cols-2 gap-x-3 gap-y-0.5 sm:grid-cols-4')}>
                {amounts.map(([label, v]) => (
                  <div key={label} className={cn(compact && 'flex justify-between gap-2')}>
                    <dt className="text-[var(--color-text-muted)]">{label}</dt>
                    <dd className="font-semibold">{formatMoney(v ?? '0', c.currency)}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
