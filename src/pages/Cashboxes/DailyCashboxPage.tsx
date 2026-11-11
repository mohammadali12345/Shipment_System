import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowDownCircle,
  ArrowUpCircle,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Landmark,
  TrendingUp,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { financeApi } from '../../api/finance'
import { useAuth } from '../../app/providers/AuthProvider'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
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
        className={cn(
          'border-b border-[var(--color-border-subtle)] cursor-pointer hover:bg-[var(--color-surface-muted)]',
          expanded && 'bg-[var(--color-surface-muted)]',
        )}
        onClick={() => hasEntries && setExpanded((v) => !v)}
      >
        <td className="py-3 pl-3 pr-4">
          <div className="flex items-center gap-2">
            {hasEntries ? (
              expanded
                ? <ChevronDown className="size-3.5 shrink-0 text-[var(--color-text-muted)]" />
                : <ChevronRight className="size-3.5 shrink-0 text-[var(--color-text-muted)]" />
            ) : <span className="size-3.5" />}
            <span className="font-semibold">{formatDate(day.date)}</span>
            {hasEntries && (
              <span className="text-[11px] text-[var(--color-text-faint)]">
                {day.entries.length} {day.entries.length === 1 ? 'entry' : 'entries'}
              </span>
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
                      <td className={cn(
                        'px-3 py-1.5 text-right tabular-nums font-semibold',
                        e.isInflow ? 'text-[var(--color-success-text)]' : 'text-[var(--color-danger-text)]',
                      )}>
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

/* ─── Cash flow area chart ──────────────────────────────────────────────── */

function CashFlowChart({ data }: { data: Day[] }) {
  if (data.length < 2) return null

  const chartData = data.map((d) => ({
    date: d.date,
    Inflow: parseFloat(d.inflow) || 0,
    Outflow: parseFloat(d.outflow) || 0,
    Balance: parseFloat(d.closingBalance) || 0,
  }))

  const fmt = (v: number) => {
    const abs = Math.abs(v)
    if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`
    if (abs >= 1_000) return `${(v / 1_000).toFixed(0)}k`
    return v.toFixed(0)
  }

  return (
    <div className="ui-card overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-[var(--color-border)] px-5 py-3.5">
        <div>
          <h2 className="text-[13px] font-bold text-[var(--color-text-primary)]">Cash Flow — Daily</h2>
          <p className="text-[11.5px] text-[var(--color-text-muted)]">
            Inflow and outflow by day over the selected period
          </p>
        </div>
      </div>
      <div className="p-4 pt-3">
        <ResponsiveContainer width="100%" height={200}>
          <AreaChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
            <defs>
              <linearGradient id="inflowGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--accent-finance-solid)" stopOpacity={0.25} />
                <stop offset="95%" stopColor="var(--accent-finance-solid)" stopOpacity={0.02} />
              </linearGradient>
              <linearGradient id="outflowGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--accent-danger-solid)" stopOpacity={0.2} />
                <stop offset="95%" stopColor="var(--accent-danger-solid)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
            <XAxis
              dataKey="date"
              tick={{ fontSize: 10.5, fill: 'var(--color-text-muted)' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v: string) => {
                const d = v.split('-')
                return d.length === 3 ? `${d[2]}/${d[1]}` : v
              }}
            />
            <YAxis
              tick={{ fontSize: 10.5, fill: 'var(--color-text-muted)' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={fmt}
              width={44}
            />
            <Tooltip
              formatter={(value, name) => [formatMoney(Number(value ?? 0).toFixed(2)), name]}
              contentStyle={{
                background: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: 12,
                boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
              }}
              labelStyle={{ fontWeight: 600, marginBottom: 4, color: 'var(--color-text-primary)' }}
            />
            <Area
              type="monotone"
              dataKey="Inflow"
              stroke="var(--accent-finance-solid)"
              strokeWidth={2}
              fill="url(#inflowGrad)"
              dot={false}
              activeDot={{ r: 4 }}
            />
            <Area
              type="monotone"
              dataKey="Outflow"
              stroke="var(--accent-danger-solid)"
              strokeWidth={2}
              fill="url(#outflowGrad)"
              dot={false}
              activeDot={{ r: 4 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

/* ─── Page ──────────────────────────────────────────────────────────────── */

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
      <div className="page-container text-[var(--color-text-muted)]">
        You do not have permission to view cashbox activity.
      </div>
    )
  }

  const totalInflow = data.reduce((s, d) => s + parseFloat(d.inflow), 0)
  const totalOutflow = data.reduce((s, d) => s + parseFloat(d.outflow), 0)
  const net = totalInflow - totalOutflow
  const openingBalance = data[0] ? parseFloat(data[0].openingBalance) : 0
  const closingBalance = data[data.length - 1] ? parseFloat(data[data.length - 1].closingBalance) : 0

  return (
    <div className="page-container flex flex-col gap-5">
      {/* Controls */}
      <div className="ui-card sc-filter-card grid grid-cols-1 gap-3 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <FormField label="Cashbox">
          <select
            className={inputClassName}
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
          >
            <option value="">Select cashbox…</option>
            {boxes.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.currency.code})
              </option>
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

      {!accountId ? (
        <EmptyState
          icon={CalendarDays}
          title="Select a cashbox"
          message="Choose a cashbox above to view its daily activity and cash flow chart."
        />
      ) : isLoading ? (
        <TableSkeleton rows={7} cols={5} />
      ) : data.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="No activity in this period"
          message="There are no cashbox entries for the selected date range."
        />
      ) : (
        <>
          {/* KPI row */}
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard
              label="Opening balance"
              value={formatMoney(openingBalance.toFixed(2))}
              icon={Landmark}
              accent="finance"
            />
            <StatCard
              label="Total inflow"
              value={`+${formatMoney(totalInflow.toFixed(2))}`}
              icon={ArrowUpCircle}
              accent="ops"
            />
            <StatCard
              label="Total outflow"
              value={`−${formatMoney(totalOutflow.toFixed(2))}`}
              icon={ArrowDownCircle}
              accent="warning"
            />
            <StatCard
              label="Closing balance"
              value={formatMoney(closingBalance.toFixed(2))}
              icon={TrendingUp}
              accent={net >= 0 ? 'finance' : 'danger'}
            />
          </div>

          {/* Chart */}
          <CashFlowChart data={data} />

          {/* Daily table */}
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
        </>
      )}
    </div>
  )
}
