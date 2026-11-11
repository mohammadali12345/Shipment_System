import { useMemo } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useChartColors } from '../../hooks/useChartColors'
import { prefersReducedMotion } from '../../hooks/useCountUp'
import { formatMoney } from '../../lib/formatters'

const shortDay = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

function compact(n: number): string {
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`
  return String(Math.round(n))
}

interface TipRow {
  label: string
  value: string
  color: string
}

function TooltipCard({ title, rows }: { title: string; rows: TipRow[] }) {
  return (
    <div className="ct-chart-tooltip">
      <p className="mb-1.5 text-[11px] font-bold tracking-[0.06em] text-[var(--color-text-muted)] uppercase">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-2 text-[var(--color-text-secondary)]">
            <span className="ct-legend-dot" style={{ background: r.color }} />
            {r.label}
          </span>
          <span className="font-bold text-[var(--color-text-primary)] tabular-nums">{r.value}</span>
        </p>
      ))}
    </div>
  )
}

/** Money in vs costs per day, one currency. Gradient areas; the tooltip gives the exact amounts. */
export function MoneyFlowChart({
  days,
  currency,
  height = 260,
}: {
  days: Array<{ date: string; moneyIn: string; costs: string }>
  currency: string
  height?: number
}) {
  const c = useChartColors()
  const data = useMemo(() => days.map((d) => ({ date: d.date, in: Number(d.moneyIn), costs: Number(d.costs) })), [days])
  const animate = !prefersReducedMotion()
  return (
    <div className="ct-chart" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 6, left: -6, bottom: 0 }}>
          <defs>
            <linearGradient id="mf-in" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={c['chart-in']} stopOpacity={0.38} />
              <stop offset="100%" stopColor={c['chart-in']} stopOpacity={0} />
            </linearGradient>
            <linearGradient id="mf-cost" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={c['chart-cost']} stopOpacity={0.3} />
              <stop offset="100%" stopColor={c['chart-cost']} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="3 6" stroke={c['chart-grid']} />
          <XAxis dataKey="date" tickFormatter={shortDay} tickLine={false} axisLine={false} minTickGap={24} tick={{ fill: c['chart-axis'] }} />
          <YAxis tickFormatter={compact} tickLine={false} axisLine={false} width={44} tick={{ fill: c['chart-axis'] }} />
          <Tooltip
            cursor={{ stroke: c['chart-axis'], strokeDasharray: '4 4' }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TooltipCard
                  title={shortDay(String(label))}
                  rows={[
                    { label: 'Money in', value: formatMoney(payload[0]?.payload?.in ?? 0, currency), color: c['chart-in'] },
                    { label: 'Costs', value: formatMoney(payload[0]?.payload?.costs ?? 0, currency), color: c['chart-cost'] },
                  ]}
                />
              ) : null
            }
          />
          <Area type="monotone" dataKey="costs" stroke={c['chart-cost']} strokeWidth={2} fill="url(#mf-cost)" isAnimationActive={animate} animationDuration={900} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: c['color-surface'] }} />
          <Area type="monotone" dataKey="in" stroke={c['chart-in']} strokeWidth={2.5} fill="url(#mf-in)" isAnimationActive={animate} animationDuration={900} dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: c['color-surface'] }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Shipments received in Turkey vs delivered in Lebanon, per day. */
export function ShipmentFlowChart({
  perDay,
  height = 230,
}: {
  perDay: Array<{ date: string; received: number; delivered: number }>
  height?: number
}) {
  const c = useChartColors()
  const animate = !prefersReducedMotion()
  return (
    <div className="ct-chart" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={perDay} margin={{ top: 8, right: 6, left: -6, bottom: 0 }} barGap={2} barCategoryGap="22%">
          <defs>
            <linearGradient id="sf-rec" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={c['chart-1']} />
              <stop offset="100%" stopColor={c['chart-1']} stopOpacity={0.55} />
            </linearGradient>
            <linearGradient id="sf-del" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={c['chart-2']} />
              <stop offset="100%" stopColor={c['chart-2']} stopOpacity={0.55} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="3 6" stroke={c['chart-grid']} />
          <XAxis dataKey="date" tickFormatter={shortDay} tickLine={false} axisLine={false} minTickGap={24} tick={{ fill: c['chart-axis'] }} />
          <YAxis allowDecimals={false} tickFormatter={compact} tickLine={false} axisLine={false} width={44} tick={{ fill: c['chart-axis'] }} />
          <Tooltip
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TooltipCard
                  title={shortDay(String(label))}
                  rows={[
                    { label: 'Received', value: String(payload[0]?.payload?.received ?? 0), color: c['chart-1'] },
                    { label: 'Delivered', value: String(payload[0]?.payload?.delivered ?? 0), color: c['chart-2'] },
                  ]}
                />
              ) : null
            }
          />
          <Bar dataKey="received" fill="url(#sf-rec)" radius={[5, 5, 1, 1]} maxBarSize={14} isAnimationActive={animate} animationDuration={800} />
          <Bar dataKey="delivered" fill="url(#sf-del)" radius={[5, 5, 1, 1]} maxBarSize={14} isAnimationActive={animate} animationDuration={800} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export interface DonutSlice {
  key: string
  label: string
  value: number
  color: string
}

/** Share of a whole, with the total in the middle. Slices with zero are left out of the ring. */
export function DonutChart({
  slices,
  centerLabel,
  size = 200,
}: {
  slices: DonutSlice[]
  centerLabel: string
  size?: number
}) {
  const total = slices.reduce((s, x) => s + x.value, 0)
  const animate = !prefersReducedMotion()
  const c = useChartColors()
  const shown = slices.filter((s) => s.value > 0)
  return (
    <div className="ct-chart relative mx-auto" style={{ width: size, height: size }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={shown.length ? shown : [{ key: 'none', label: 'None', value: 1, color: c['chart-track'] }]}
            dataKey="value"
            nameKey="label"
            innerRadius="70%"
            outerRadius="100%"
            paddingAngle={shown.length > 1 ? 2 : 0}
            cornerRadius={6}
            stroke="none"
            isAnimationActive={animate}
            animationDuration={900}
          >
            {(shown.length ? shown : [{ key: 'none', color: c['chart-track'] }]).map((s) => (
              <Cell key={s.key} fill={s.color} />
            ))}
          </Pie>
          {shown.length ? (
            <Tooltip
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <TooltipCard
                    title={String(payload[0]?.name ?? '')}
                    rows={[
                      {
                        label: 'Shipments',
                        value: `${payload[0]?.value ?? 0} · ${total ? Math.round((Number(payload[0]?.value ?? 0) / total) * 100) : 0}%`,
                        color: String((payload[0]?.payload as DonutSlice | undefined)?.color ?? c['chart-1']),
                      },
                    ]}
                  />
                ) : null
              }
            />
          ) : null}
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-[1.9rem] leading-none font-extrabold tracking-[-0.03em] text-[var(--color-text-primary)] tabular-nums">
          {total}
        </span>
        <span className="mt-1 text-[11px] font-semibold text-[var(--color-text-muted)]">{centerLabel}</span>
      </div>
    </div>
  )
}

/** Tiny trend line for KPI cards. */
export function MiniTrend({ values, color, height = 40 }: { values: number[]; color: string; height?: number }) {
  const data = values.map((v, i) => ({ i, v }))
  const id = `mt-${color.replace(/[^a-z0-9]/gi, '')}`
  const animate = !prefersReducedMotion()
  return (
    <div style={{ height }} aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 3, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area type="monotone" dataKey="v" stroke={color} strokeWidth={2} fill={`url(#${id})`} dot={false} isAnimationActive={animate} animationDuration={900} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
