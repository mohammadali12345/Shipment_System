import { useQuery } from '@tanstack/react-query'
import { opsApi } from '../../api/operationsFlow'
import { useAuth } from '../../app/providers/AuthProvider'
import { cn } from '../../lib/cn'
import { formatMoney } from '../../lib/formatters'
import { StatusBadge } from '../ui/StatusBadge'

const STATUS = {
  CLEAR: { label: 'Nothing owed', variant: 'success' },
  OWES: { label: 'Owes money', variant: 'warning' },
  IN_CREDIT: { label: 'Has credit', variant: 'info' },
} as const

/**
 * The customer's money, the same on every stage (goods, order, shipment, depot, delivery, customer page): what is owed,
 * what of the customer's money went to goods and to shipping, and what is left in the balance. Same figures as the
 * statement (server-side allocation). It refreshes by itself, so a payment recorded in Finance shows while it is open.
 */
export function CustomerMoneyStrip({ customerId, compact = false, title }: { customerId: string; compact?: boolean; title?: string }) {
  const { can } = useAuth()
  const allowed = can('customers:read')
  const { data, isLoading, isError } = useQuery({
    queryKey: ['customer-money', customerId],
    queryFn: ({ signal }) => opsApi.customerMoney(customerId, signal),
    enabled: allowed,
    staleTime: 0,
    refetchInterval: 10_000,
  })
  if (!allowed) return null
  const heading = title ? <h3 className="mb-2 text-[14px] font-semibold">{title}</h3> : null
  const say = (text: string) => <div>{heading}<p className="text-[12px] text-[var(--color-text-muted)]">{text}</p></div>
  if (isLoading) return <div>{heading}<div className="h-7 animate-pulse rounded-[var(--radius-md)] bg-[var(--color-surface-muted)]" aria-label="Loading payment status" /></div>
  if (!data) return say(isError ? 'Payment status not available.' : 'No connection. The balance appears when it is back.')
  if (data.currencies.length === 0) return say('No money recorded for this customer yet.')
  return (
    <div>
      {heading}
      <div className="flex flex-col gap-2" aria-label="Payment status" data-testid="customer-money">
        {data.currencies.map((c) => {
          const st = STATUS[c.status]
          const credit = Number(c.balance ?? 0) < 0
          const amounts: Array<[string, string | null | undefined, string?]> = [
            [credit ? 'Balance (in credit)' : 'Balance owed', c.balance?.replace('-', ''), credit ? 'text-[var(--color-success-text)]' : Number(c.balance ?? 0) > 0 ? 'text-[var(--color-danger-text)]' : undefined],
            ['Paid for goods', c.goodsPaid],
            ['Goods still owed', c.goodsOwed],
            ['Paid for shipping', c.shippingPaid],
            ['Shipping to collect', c.shippingAtDoor],
            ...(Number(c.feesPaid ?? 0) > 0 ? [['Paid for fees', c.feesPaid] as [string, string]] : []),
            ['Money left in balance', c.unusedCredit, Number(c.unusedCredit ?? 0) > 0 ? 'text-[var(--color-success-text)]' : undefined],
          ]
          const soon = [
            Number(c.goodsToConfirm ?? 0) > 0 ? `goods ${formatMoney(c.goodsToConfirm!, c.currency)} to confirm` : null,
            Number(c.shippingComing ?? 0) > 0 ? `shipping ${formatMoney(c.shippingComing!, c.currency)} on the way` : null,
          ].filter(Boolean)
          return (
            <div key={c.currencyId} className={cn('text-[12.5px]', !compact && 'rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3')}>
              <div className="flex flex-wrap items-center gap-1.5">
                {data.currencies.length > 1 || !compact ? <span className="font-semibold">{c.currency}</span> : null}
                <StatusBadge label={st.label} variant={st.variant} />
                {c.goodsUnpaid ? <StatusBadge label="Goods not paid" variant="warning" /> : null}
              </div>
              {data.amountsVisible ? (
                <dl className={cn('mt-2 tabular-nums', compact ? 'flex flex-col gap-1' : 'grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-x-4 gap-y-2')}>
                  {amounts.filter(([, v]) => v != null).map(([label, v, tone]) => (
                    <div key={label} className={cn(compact && 'flex justify-between gap-2')}>
                      <dt className="text-[var(--color-text-muted)]">{label}</dt>
                      <dd className={cn('font-semibold', tone)}>{formatMoney(v!, c.currency)}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {data.amountsVisible && soon.length ? <p className="mt-2 text-[12px] text-[var(--color-text-muted)]">Not charged yet: {soon.join(', ')}.</p> : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}
