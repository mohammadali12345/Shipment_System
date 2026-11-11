import { useEffect, useId, useState } from 'react'
import type { ReactNode } from 'react'

/**
 * Circular indicator. The arc draws itself in on mount and when the value changes.
 * `value` is 0–1; anything outside is clamped. Colour comes from a CSS colour or gradient pair.
 */
export function RingGauge({
  value,
  size = 64,
  stroke = 7,
  from = 'var(--chart-1)',
  to = 'var(--chart-2)',
  track = 'var(--chart-track)',
  children,
  label,
}: {
  value: number
  size?: number
  stroke?: number
  from?: string
  to?: string
  track?: string
  children?: ReactNode
  label: string
}) {
  const id = useId().replace(/:/g, '')
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const clamped = Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const t = requestAnimationFrame(() => setShown(clamped))
    return () => cancelAnimationFrame(t)
  }, [clamped])

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <defs>
          <linearGradient id={`rg-${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: from }} />
            <stop offset="1" style={{ stopColor: to }} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" style={{ stroke: track }} strokeWidth={stroke} />
        <circle
          className="ct-ring-arc"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#rg-${id})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - shown)}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">{children}</div>
    </div>
  )
}
