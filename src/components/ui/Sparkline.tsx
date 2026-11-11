import { useId } from 'react'
import { AreaChart, Area, ResponsiveContainer } from 'recharts'
import type { AccentFamily } from '../../lib/accents'
import { useChartColors } from '../../hooks/useChartColors'

const PALETTE: Record<AccentFamily, string> = {
  ops:       '#4f46e5',
  transport: '#0891b2',
  delivery:  '#7c3aed',
  finance:   '#047857',
  system:    '#64748b',
  success:   '#059669',
  warning:   '#f59e0b',
  danger:    '#d92d20',
  neutral:   '#94a3b8',
}

/**
 * Minimal area sparkline using Recharts — no axes, no grid, just a trend curve.
 * Position it absolutely inside a `position: relative` container.
 */
export function Sparkline({
  data,
  accent = 'ops',
  height = 52,
  className,
}: {
  data: number[]
  accent?: AccentFamily
  height?: number
  className?: string
}) {
  const uid = useId()
  const gradId = `sp-${uid.replace(/:/g, '')}`
  const c = useChartColors()
  const themed: Partial<Record<AccentFamily, string>> = { ops: c['chart-1'], transport: c['chart-2'], delivery: c['chart-3'], finance: c['chart-4'], warning: c['chart-5'], danger: c['chart-6'] }
  const stroke = themed[accent] ?? PALETTE[accent] ?? PALETTE.ops
  const points = data.map((v, i) => ({ i, v }))

  return (
    <div style={{ height }} className={className} aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={0.28} />
              <stop offset="100%" stopColor={stroke} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="v"
            stroke={stroke}
            strokeWidth={1.75}
            fill={`url(#${gradId})`}
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
