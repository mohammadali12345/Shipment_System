import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, ChevronDown, ChevronRight, Landmark } from 'lucide-react'
import { financeApi } from '../../api/finance'
import { useAuth } from '../../app/providers/AuthProvider'
import { DataTable } from '../../components/ui/DataTable'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatCard } from '../../components/ui/StatCard'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { useCashSummary } from '../../hooks/queries/useCashControl'
import { formatMoney, formatDate } from '../../lib/formatters'
import { cn } from '../../lib/cn'

function useDailyCashbox(accountId: string, from: string, to: string) {
  return useQuery({
    queryKey: ['finance', 'daily-cashbox', accountId, from, to],
    queryFn: ({ signal }) => financeApi.dailyCashbox(accountId, { from, to, signal }),
    enabled: !!accountId,
    staleTime: 30_000,
  })
}

type Day = NonNullable<ReturnType<typeof useDailyCashbox>['data']>[number]

function entryTypeLabel(t: string) {
  const map: Record<string, string> = {
    COLLECTION: 'Collection', PAYMENT: 'Payment', TRANSFER: 'Transfer',
    EXPENSE: 'Expense', COMMISSION: 'Turkey Money Transfer Fee', SHIPPING_CHARGE: 'Shipping Charge',
    GOODS_CHARGE: 'Goods Charge', REFUND: 'Refund', ADJUSTMENT: 'Adjustment',
    OPENING_BALANCE: 'Opening Balance',
  }
  return map[t] ?? t
}

function DayRow({ day }: { day: Day }) {
  const [expanded, setExpanded] = useState(false)
  const hasEntries = day.entries.length > 0

  return (
    <>
      <tr
        className={cn('border-b border-[var(--color-border-subtle)] cursor-pointer hover:bg-[var(--color-surface-muted)]', expanded && 'bg-[var(--color-surface-muted)]')}
        onClick={() => hasEntries && setExpanded((v) => !v)}
      >
        <td className="py-3 pl-3 pr-4">
          <div className="flex items-center gap-2">
            {hasEntries ? (
              expanded ? <ChevronDown className="size-3.5 shrink-0 text-[var(--color-text-muted)]" /> : <ChevronRight className="size-3.5 shrink-0 text-[var(--color-text-muted)]" />
            ) : <span className="size-3.5" />}
            <span className="font-semibold">{formatDate(day.date)}</span>
            {hasEntries && (
              <span className="text-[11px] text-[var(--color-text-faint)]">{day.entries.length} {day.entries.length === 1 ? 'entry' : 'entries'}</span>
            )}
          </div>
        </td>
        <td className="py-3 pr-4 text-right tabular-nums">{formatMoney(day.openingBalance)}</td>
        <td className="py-3 pr-4 text-right tabular-nums text-[var(--color-success-text)] font-medium">
          {parseFloat(day.inflow) > 0 ? `+${formatMoney(day.inflow)}` : '—'}
        </td>
        <td className="py-3 pr-4 text-right tabular-nums text-[var(--color-danger-text)] font-medium">
          {parseFloat(day.outflow) > 0 ? `−${formatMoney(day.outflow)}` : '—'}
        </td>
        <td className="py-3 pr-3 text-right tabular-nums font-semibold">{formatMoney(day.closingBalance)}</td>
      </tr>
      {expanded && hasEntries && (
        <tr className="border-b border-[var(--color-border-subtle)]">
          <td colSpan={5} className="px-8 pb-3 pt-0">
            <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] overflow-hidden">
              <table className="w-full text-[12px]">
                <thead className="bg-[var(--color-surface-inset)]">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold text-[var(--color-text-muted)] uppercase tracking-wide text-[11px]">Type</th>
                    <th className="px-3 py-2 text-left font-semibold text-[var(--color-text-muted)] uppercase tracking-wide text-[11px]">Description</th>
                    <th className="px-3 py-2 text-left font-semibold text-[var(--color-text-muted)] uppercase tracking-wide text-[11px]">Reference</th>
                    <th className="px-3 py-2 text-right font-semibold text-[var(--color-text-muted)] uppercase tracking-wide text-[11px]">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {day.entries.map((e) => (
                    <tr key={e.id} className="border-t border-[var(--color-border-subtle)]">
                      <td className="px-3 py-1.5">
                        <span className="font-medium text-[var(--color-text-secondary)]">{entryTypeLabel(e.entryType)}</span>
                      </td>
                      <td className="px-3 py-1.5 text-[var(--color-text-secondary)]">{e.description ?? '—'}</td>
                      <td className="px-3 py-1.5 text-[var(--color-text-faint)]">
                        {e.referenceType ? `${e.referenceType}` : '—'}
                      </td>
                      <td className={cn('px-3 py-1.5 text-right tabular-nums font-semibold', e.isInflow ? 'text-[var(--color-success-text)]' : 'text-[var(--color-danger-text)]')}>
                        {e.isInflow ? '+' : '−'}{formatMoney(e.amount.replace('-', ''))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

export function DailyCashboxPage() {
  const { can } = useAuth()
  const summary = useCashSummary()
  const boxes = summary.data?.data ?? []

  const [accountId, setAccountId] = useState('')
  const [from, setFrom] = useState(() => {
    const d = new Date()
    d.setDate(1)
    return d.toISOString().slice(0, 10)
  })
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10))

  const { data = [], isLoading } = useDailyCashbox(accountId, from, to)

  if (!can('finance:read')) {
    return (
      <div className="p-6 text-[var(--color-text-muted)]">
        You do not have permission to view cashbox activity.
      </div>
    )
  }

  const selectedBox = boxes.find((b) => b.id === accountId)
  const totalInflow = data.reduce((s, d) => s + parseFloat(d.inflow), 0)
  const totalOutflow = data.reduce((s, d) => s + parseFloat(d.outflow), 0)

  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h1 className="text-xl font-bold">Daily Cashbox</h1>
        <p className="mt-0.5 text-sm text-[var(--color-text-muted)]">
          Day-by-day opening and closing balances for a cashbox. Click a day to see individual transactions.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <FormField label="Cashbox" className="min-w-[200px]">
          <select className={inputClassName} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Select cashbox…</option>
            {boxes.map((b) => (
              <option key={b.id} value={b.id}>{b.name} ({b.currency.code})</option>
            ))}
          </select>
        </FormField>
        <FormField label="From">
          <input type="date" className={inputClassName} value={from} onChange={(e) => setFrom(e.target.value)} />
        </FormField>
        <FormField label="To">
          <input type="date" className={inputClassName} value={to} onChange={(e) => setTo(e.target.value)} />
        </FormField>
      </div>

      {selectedBox && data.length > 0 && (
        <div className="flex flex-wrap gap-3">
          <StatCard label="Total inflow" value={`+${formatMoney(totalInflow.toFixed(2))}`} icon={CalendarDays} accent="ops" />
          <StatCard label="Total outflow" value={`−${formatMoney(totalOutflow.toFixed(2))}`} icon={Landmark} accent="warning" />
          <StatCard
            label="Net movement"
            value={`${(totalInflow - totalOutflow) >= 0 ? '+' : '−'}${formatMoney(Math.abs(totalInflow - totalOutflow).toFixed(2))}`}
            icon={Landmark}
            accent={(totalInflow - totalOutflow) >= 0 ? 'finance' : 'danger'}
          />
        </div>
      )}

      {!accountId ? (
        <p className="text-sm text-[var(--color-text-faint)]">Select a cashbox above to see daily activity.</p>
      ) : isLoading ? (
        <TableSkeleton rows={7} cols={5} />
      ) : data.length === 0 ? (
        <p className="text-sm text-[var(--color-text-faint)]">No activity in this period.</p>
      ) : (
        <DataTable>
          <table className="ui-table w-full min-w-[640px]">
            <thead>
              <tr>
                <th className="pl-3 text-left">Date</th>
                <th className="col-numeric">Opening</th>
                <th className="col-numeric">Inflow</th>
                <th className="col-numeric">Outflow</th>
                <th className="col-numeric pr-3">Closing</th>
              </tr>
            </thead>
            <tbody>
              {data.map((day) => (
                <DayRow key={day.date} day={day} />
              ))}
            </tbody>
          </table>
        </DataTable>
      )}
    </div>
  )
}
