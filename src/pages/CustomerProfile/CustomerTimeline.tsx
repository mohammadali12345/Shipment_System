import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { customersApi, type ApiTimelineEvent } from '../../api/customers'
import { useAuth } from '../../app/providers/AuthProvider'
import { Card, CardHeader } from '../../components/ui/Card'
import { EmptyState } from '../../components/ui/EmptyState'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { queryKeys } from '../../hooks/queries/keys'
import { cn } from '../../lib/cn'
import { formatDate, formatDateTime, formatMoney } from '../../lib/formatters'
import { History } from 'lucide-react'

type Filter = 'all' | 'goods' | 'transport' | 'money' | 'documents'
const GROUP: Record<ApiTimelineEvent['kind'], Exclude<Filter, 'all'>> = {
  CUSTOMER: 'goods', ORDER: 'goods', MERCHANT_ORDER: 'goods', RECEIVING: 'goods', GOODS_RETURN: 'goods',
  SHIPMENT: 'transport', DELIVERY: 'transport',
  MONEY: 'money', CREDIT_NOTE: 'money',
  INVOICE: 'documents',
}
const FILTERS: Array<[Filter, string]> = [['all', 'Everything'], ['goods', 'Orders & goods'], ['transport', 'Shipping & delivery'], ['money', 'Money'], ['documents', 'Invoices']]
const DOT: Record<Exclude<Filter, 'all'>, string> = {
  goods: 'bg-[var(--color-ops,#2563eb)]', transport: 'bg-[var(--color-info-text,#0891b2)]', money: 'bg-[var(--color-success-text,#16a34a)]', documents: 'bg-[var(--color-warning-text,#b45309)]',
}

/**
 * Customer 360 — one history across every record of the customer, newest first. Links open the record in place where
 * possible (a receiving opens its drawer; an invoice opens the Invoices tab) so the person stays on the customer.
 */
export function CustomerTimeline({ customerId, onOpenReceiving, onOpenInvoices }: { customerId: string; onOpenReceiving: (id: string) => void; onOpenInvoices: () => void }) {
  const navigate = useNavigate()
  const { can } = useAuth()
  const [filter, setFilter] = useState<Filter>('all')
  const q = useQuery({ queryKey: queryKeys.customers.timeline(customerId), queryFn: ({ signal }) => customersApi.timeline(customerId, signal) })
  const shown = useMemo(() => (q.data?.events ?? []).filter((e) => filter === 'all' || GROUP[e.kind] === filter), [q.data, filter])
  const byDay = useMemo(() => {
    const out: Array<{ day: string; items: ApiTimelineEvent[] }> = []
    for (const e of shown) {
      const day = formatDate(e.at)
      if (out[out.length - 1]?.day !== day) out.push({ day, items: [] })
      out[out.length - 1].items.push(e)
    }
    return out
  }, [shown])

  const open = (link: NonNullable<ApiTimelineEvent['link']>) => {
    if (link.type === 'receiving') onOpenReceiving(link.id)
    else if (link.type === 'shipment') navigate(`/shipments/${link.id}`)
    else if (link.type === 'order') navigate(`/customer-orders/${link.id}/workspace`)
    else if (link.type === 'load') navigate(`/loads/${link.id}`)
    else if (link.type === 'invoice') onOpenInvoices()
  }
  const canOpen = (link: ApiTimelineEvent['link']) => Boolean(link) && (
    (link!.type === 'receiving' && can('receiving:read')) || (link!.type === 'shipment' && can('shipments:read')) ||
    (link!.type === 'order' && can('orders:read')) || (link!.type === 'load' && can('loads:read')) || (link!.type === 'invoice' && can('invoices:read'))
  )

  return (
    <Card accent="ops" className="overflow-hidden">
      <CardHeader bordered title="Timeline" subtitle="Everything that happened for this customer, newest first" icon={History} accent="ops" />
      <div className="flex flex-wrap gap-2 px-4 pt-3" role="tablist" aria-label="Timeline filter">
        {FILTERS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            onClick={() => setFilter(key)}
            className={cn('rounded-full px-3 py-1 text-[12.5px] font-semibold', filter === key ? 'bg-[var(--color-action)] text-[var(--color-text-inverse)]' : 'border border-[var(--color-border)] text-[var(--color-text-secondary)]')}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="p-4">
        {q.isLoading ? <TableSkeleton rows={6} /> : q.isError ? (
          <p role="alert" className="text-[13px] text-[var(--color-danger-text)]">The timeline could not be loaded. Try again.</p>
        ) : byDay.length === 0 ? (
          <EmptyState accent="ops" icon={History} title="Nothing here yet" message="Orders, goods, shipments, deliveries and money appear here as they happen." />
        ) : (
          <ol className="flex flex-col gap-4">
            {byDay.map((g) => (
              <li key={g.day}>
                <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">{g.day}</p>
                <ul className="flex flex-col gap-1.5 border-l border-[var(--color-border)] pl-4">
                  {g.items.map((e) => (
                    <li key={e.id} className="relative text-[13px]">
                      <span aria-hidden className={cn('absolute top-1.5 -left-[21px] size-2.5 rounded-full', DOT[GROUP[e.kind]])} />
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="font-semibold text-[var(--color-text-primary)]">
                          {canOpen(e.link) ? (
                            <button type="button" onClick={() => open(e.link!)} className="text-left text-[var(--color-brand-link)] hover:underline">{e.title}</button>
                          ) : e.title}
                        </span>
                        {e.amount && e.currency ? (
                          <span className={cn('tabular-nums font-semibold', Number(e.amount) < 0 ? 'text-[var(--color-success-text)]' : 'text-[var(--color-text-primary)]')}>
                            {Number(e.amount) < 0 ? `− ${formatMoney(String(-Number(e.amount)), e.currency)}` : formatMoney(e.amount, e.currency)}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[12px] text-[var(--color-text-secondary)]">
                        {formatDateTime(e.at)}{e.by ? ` · ${e.by}` : ''}{e.detail ? ` · ${e.detail}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
        {q.data?.truncated ? <p className="mt-3 text-[12px] text-[var(--color-text-muted)]">Showing the latest 300 events.</p> : null}
      </div>
    </Card>
  )
}
