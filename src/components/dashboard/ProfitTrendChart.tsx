import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { reportsApi } from '../../api/reports'
import { useChartColors } from '../../hooks/useChartColors'
import { prefersReducedMotion } from '../../hooks/useCountUp'
import { formatMoney } from '../../lib/formatters'
import { TableSkeleton } from '../ui/Skeleton'
import { cn } from '../../lib/cn'

const monthLabel = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' })
}
const compact = (n: number) => (Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(Math.abs(n) >= 10000 ? 0 : 1)}k` : String(Math.round(n)))

/**
 * Profitability by month from the monthly-profit report (real data): income (shipping collected + commission net of
 * commission refunds + other income) and expenses (including company losses) as bars, profit as a line. One currency
 * at a time; the last 12 months.
 */
export function ProfitTrendChart({ height = 280 }: { height?: number }) {
  const c = useChartColors()
  const from = useMemo(() => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() - 11, 1); return d.toISOString().slice(0, 10) }, [])
  const q = useQuery({ queryKey: ['reports', 'monthly-profit', 'chart', from], queryFn: () => reportsApi.get({ reportKey: 'monthly-profit', dateFrom: from }) })
  const rows = (q.data?.data ?? []) as unknown as Array<Record<string, string>>
  const currencies = [...new Set(rows.map((r) => r.currency))].sort()
  const [picked, setPicked] = useState<string | null>(null)
  const currency = picked && currencies.includes(picked) ? picked : currencies.includes('USD') ? 'USD' : currencies[0]
  const data = useMemo(() => rows.filter((r) => r.currency === currency).map((r) => ({ month: r.label, income: Number(r.shippingCollected), expenses: Number(r.expenses), profit: Number(r.profit) })).sort((a, b) => a.month.localeCompare(b.month)), [rows, currency])
  const animate = !prefersReducedMotion()

  if (q.isLoading) return <TableSkeleton rows={4} cols={4} />
  if (q.isError) return <p role="alert" className="text-[13px] text-[var(--color-danger-text)]">The profit trend could not be loaded.</p>
  if (data.length === 0) return <p className="text-[13px] text-[var(--color-text-muted)]">No income or expenses in the last 12 months yet.</p>
  const total = data.reduce((t, d) => t + d.profit, 0)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-[var(--color-text-secondary)]">
          Profit over 12 months: <span className={cn('font-bold tabular-nums', total >= 0 ? 'text-[var(--color-success-text)]' : 'text-[var(--color-danger-text)]')}>{formatMoney(total.toFixed(2), currency)}</span>
        </p>
        {currencies.length > 1 ? (
          <div className="flex gap-1" role="tablist" aria-label="Currency">
            {currencies.map((code) => (
              <button key={code} type="button" role="tab" aria-selected={code === currency} onClick={() => setPicked(code)} className={cn('rounded-full px-2.5 py-0.5 text-[12px] font-semibold transition-colors duration-150', code === currency ? 'bg-[var(--color-action)] text-[var(--color-text-inverse)]' : 'border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-muted)]')}>{code}</button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="ct-chart" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 6, left: -6, bottom: 0 }} barGap={3} barCategoryGap="26%">
            <CartesianGrid vertical={false} strokeDasharray="3 6" stroke={c['chart-grid']} />
            <XAxis dataKey="month" tickFormatter={monthLabel} tickLine={false} axisLine={false} tick={{ fill: c['chart-axis'] }} />
            <YAxis tickFormatter={compact} tickLine={false} axisLine={false} width={44} tick={{ fill: c['chart-axis'] }} />
            <Tooltip
              cursor={{ fill: c['chart-track'], opacity: 0.4 }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <div className="ct-chart-tooltip">
                    <p className="mb-1.5 text-[11px] font-bold tracking-[0.06em] text-[var(--color-text-muted)] uppercase">{monthLabel(String(label))}</p>
                    {[['Income', 'income', c['chart-in']], ['Expenses', 'expenses', c['chart-cost']], ['Profit', 'profit', c['chart-1']]].map(([name, key, color]) => (
                      <p key={key} className="flex items-center justify-between gap-4 py-0.5">
                        <span className="flex items-center gap-2 text-[var(--color-text-secondary)]"><span className="ct-legend-dot" style={{ background: color }} />{name}</span>
                        <span className="font-bold tabular-nums text-[var(--color-text-primary)]">{formatMoney(Number(payload[0]?.payload?.[key] ?? 0).toFixed(2), currency)}</span>
                      </p>
                    ))}
                  </div>
                ) : null
              }
            />
            <Bar dataKey="income" fill={c['chart-in']} radius={[5, 5, 0, 0]} isAnimationActive={animate} animationDuration={800} />
            <Bar dataKey="expenses" fill={c['chart-cost']} radius={[5, 5, 0, 0]} isAnimationActive={animate} animationDuration={800} />
            <Line type="monotone" dataKey="profit" stroke={c['chart-1']} strokeWidth={2.5} dot={{ r: 3, strokeWidth: 2, stroke: c['color-surface'] }} activeDot={{ r: 5 }} isAnimationActive={animate} animationDuration={900} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="flex flex-wrap gap-4 text-[12px] text-[var(--color-text-muted)]">
        <span className="flex items-center gap-1.5"><span className="ct-legend-dot" style={{ background: c['chart-in'] }} />Income (shipping collected, commission net of refunds, other income)</span>
        <span className="flex items-center gap-1.5"><span className="ct-legend-dot" style={{ background: c['chart-cost'] }} />Expenses (incl. company losses)</span>
        <span className="flex items-center gap-1.5"><span className="ct-legend-dot" style={{ background: c['chart-1'] }} />Profit</span>
      </p>
    </div>
  )
}
