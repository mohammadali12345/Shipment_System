import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts'
import type { TooltipProps } from 'recharts'

interface PipelinePoint {
  label: string
  shortLabel: string
  value: number
  color: string
  bg: string
}

interface PipelineChartProps {
  data: { label: string; value: number }[]
  total: number
}

const ACCENT_MAP: Record<string, { color: string; bg: string }> = {
  'On the Way':            { color: '#22c7e3', bg: 'rgba(34,211,238,0.14)' },
  'Arrived':              { color: '#8b93f8', bg: 'rgba(99,102,241,0.14)' },
  'Waiting for Delivery': { color: '#fbbf24', bg: 'rgba(245,158,11,0.14)' },
  'Delivered':            { color: '#a78bfa', bg: 'rgba(167,139,250,0.14)' },
}

const SHORT_LABEL: Record<string, string> = {
  'On the Way':            'In Transit',
  'Arrived':              'Arrived',
  'Waiting for Delivery': 'Ready',
  'Delivered':            'Delivered',
}

function ChartTooltip({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null
  const d = payload[0]
  if (!d) return null
  return (
    <div
      style={{
        background: 'var(--color-surface-raised)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-md)',
        padding: '8px 12px',
        boxShadow: 'var(--shadow-md)',
        minWidth: 120,
      }}
    >
      <p
        style={{
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
          color: 'var(--color-text-muted)',
          marginBottom: 4,
        }}
      >
        {d.name}
      </p>
      <p
        style={{
          fontSize: 22,
          fontWeight: 700,
          letterSpacing: '-0.03em',
          color: d.color ?? 'var(--color-text-primary)',
          lineHeight: 1,
        }}
      >
        {d.value}
      </p>
      <p style={{ fontSize: 10, color: 'var(--color-text-faint)', marginTop: 2 }}>shipments</p>
    </div>
  )
}

export function PipelineChart({ data, total }: PipelineChartProps) {
  const points: PipelinePoint[] = data.map((d) => ({
    label: d.label,
    shortLabel: SHORT_LABEL[d.label] ?? d.label,
    value: d.value,
    color: ACCENT_MAP[d.label]?.color ?? '#8b93f8',
    bg:    ACCENT_MAP[d.label]?.bg    ?? 'rgba(99,102,241,0.14)',
  }))

  const chartData = points.map((p) => ({
    name: p.shortLabel,
    value: p.value,
    color: p.color,
  }))

  if (total === 0) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: 160,
          color: 'var(--color-text-muted)',
          fontSize: 13,
          gap: 6,
        }}
      >
        <span style={{ fontSize: 28, opacity: 0.3 }}>—</span>
        No active shipments
      </div>
    )
  }

  return (
    <div>
      {/* Summary row */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          gap: 8,
          marginBottom: 20,
        }}
      >
        {points.map((p) => (
          <div
            key={p.label}
            style={{
              background: p.bg,
              border: `1px solid ${p.color}30`,
              borderRadius: 'var(--radius-md)',
              padding: '10px 12px',
            }}
          >
            <p
              style={{
                fontSize: 10,
                fontWeight: 600,
                letterSpacing: '0.05em',
                textTransform: 'uppercase',
                color: 'var(--color-text-muted)',
                marginBottom: 4,
              }}
            >
              {p.shortLabel}
            </p>
            <p
              style={{
                fontSize: 22,
                fontWeight: 700,
                letterSpacing: '-0.03em',
                color: p.color,
                lineHeight: 1,
              }}
            >
              {p.value}
            </p>
          </div>
        ))}
      </div>

      {/* Bar chart */}
      <div style={{ height: 140 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            margin={{ top: 4, right: 4, left: -16, bottom: 0 }}
            barCategoryGap="30%"
          >
            <CartesianGrid
              vertical={false}
              stroke="var(--color-border-soft)"
              strokeDasharray="0"
              strokeOpacity={0.6}
            />
            <XAxis
              dataKey="name"
              axisLine={false}
              tickLine={false}
              tick={{
                fontSize: 11,
                fontWeight: 600,
                fill: 'var(--color-text-muted)',
                letterSpacing: '0.02em',
              }}
              dy={6}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{
                fontSize: 10,
                fill: 'var(--color-text-faint)',
              }}
              allowDecimals={false}
              width={28}
            />
            <Tooltip
              content={<ChartTooltip />}
              cursor={{ fill: 'var(--color-surface-hover)', rx: 6 }}
            />
            <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={56}>
              {chartData.map((entry, i) => (
                <Cell key={i} fill={entry.color} fillOpacity={0.85} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
