import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { MoneyTrend } from '../../api/today'
import { formatMoney } from '../../lib/formatters'

/**
 * Money in versus costs for the last 7 days. One currency at a time, never mixed.
 * Colours are slots 1 and 2 of the validated categorical palette (checked in light and dark).
 * Everything the chart shows is also in the table view, so colour is never the only carrier.
 */
const STYLE = `
.money-trend {
  --mt-surface: #fcfcfb;
  --mt-text: #0b0b0b;
  --mt-text-2: #52514e;
  --mt-grid: #e6e5e1;
  --mt-in: #2a78d6;
  --mt-cost: #eb6834;
}
:root[data-theme="dark"] .money-trend {
  --mt-surface: #111a2f;
  --mt-text: #e8eefb;
  --mt-text-2: #b6c2d9;
  --mt-grid: #25314d;
  --mt-in: #3987e5;
  --mt-cost: #d95926;
}
@media (prefers-reduced-motion: no-preference) {
  .money-trend .mt-bar { transform-origin: bottom; animation: mt-grow 480ms cubic-bezier(0.22, 1, 0.36, 1) both; }
  @keyframes mt-grow { from { transform: scaleY(0); } to { transform: scaleY(1); } }
}
`

const M = { top: 14, right: 8, bottom: 28, left: 42 }
const GAP = 2

function niceMax(v: number): number {
  if (v <= 0) return 1
  const pow = Math.pow(10, Math.floor(Math.log10(v)))
  const n = v / pow
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10
  return step * pow
}

function compact(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${+(n / 1_000).toFixed(1)}k`
  return String(Math.round(n))
}

/** DD/MM from `YYYY-MM-DD`. */
const dayLabel = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

/** A bar with a rounded top and a square base, so it sits flat on the baseline. */
function barPath(x: number, y: number, w: number, h: number, r = 4): string {
  if (h <= 0) return ''
  const rr = Math.min(r, w / 2, h)
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`
}

export function MoneyTrendChart({ trend }: { trend: MoneyTrend }) {
  const uid = useId()
  const figureRef = useRef<HTMLElement>(null)
  // Draw at the real width so text stays a readable size on a phone, instead of shrinking the whole picture.
  const [W, setW] = useState(640)
  const H = W < 480 ? 200 : 220
  useEffect(() => {
    const el = figureRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setW(Math.max(280, Math.round(el.clientWidth - 32))))
    ro.observe(el)
    setW(Math.max(280, Math.round(el.clientWidth - 32)))
    return () => ro.disconnect()
  }, [])
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)

  const data = useMemo(
    () => trend.days.map((d) => ({ ...d, inN: Number.parseFloat(d.moneyIn) || 0, costN: Number.parseFloat(d.costs) || 0 })),
    [trend.days],
  )
  const hasAny = data.some((d) => d.inN > 0 || d.costN > 0)
  const max = niceMax(Math.max(...data.map((d) => Math.max(d.inN, d.costN)), 0))
  const plotW = W - M.left - M.right
  const plotH = H - M.top - M.bottom
  const groupW = plotW / data.length
  const barW = Math.min(20, groupW * 0.3)
  const y = (v: number) => M.top + plotH - (v / max) * plotH
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max)

  const maxIn = data.reduce((best, d, i) => (d.inN > (data[best]?.inN ?? 0) ? i : best), 0)
  const maxCost = data.reduce((best, d, i) => (d.costN > (data[best]?.costN ?? 0) ? i : best), 0)
  const active = hover != null ? data[hover] : null

  return (
    <figure ref={figureRef} className="money-trend ui-card flex min-w-0 flex-col gap-3 p-4" style={{ background: 'var(--mt-surface)' }} data-testid="money-trend">
      <style>{STYLE}</style>
      <figcaption className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[14px] font-bold" style={{ color: 'var(--mt-text)' }}>Money in and costs, last 7 days ({trend.currency})</h3>
          <p className="text-[12px]" style={{ color: 'var(--mt-text-2)' }}>
            Money in is shipping money received. Goods money is not income.
            {trend.otherCurrenciesHaveActivity ? ' Other currencies are not shown here.' : ''}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <ul className="flex items-center gap-3 text-[12px]" style={{ color: 'var(--mt-text-2)' }} aria-label="Legend">
            <li className="flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-sm" style={{ background: 'var(--mt-in)' }} aria-hidden />Money in</li>
            <li className="flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-sm" style={{ background: 'var(--mt-cost)' }} aria-hidden />Costs</li>
          </ul>
          <button
            type="button"
            onClick={() => setTable((v) => !v)}
            aria-pressed={table}
            className="rounded-[var(--radius-sm)] border border-[var(--color-border)] px-2 py-1 text-[11.5px] font-semibold hover:bg-[var(--color-surface-muted)]"
          >
            {table ? 'Show chart' : 'Show as table'}
          </button>
        </div>
      </figcaption>

      {!hasAny ? (
        <p className="py-8 text-center text-[13px]" style={{ color: 'var(--mt-text-2)' }}>No money in and no costs in the last 7 days.</p>
      ) : table ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]" style={{ color: 'var(--mt-text)' }}>
            <thead>
              <tr className="text-left" style={{ color: 'var(--mt-text-2)' }}>
                <th className="py-1.5 pr-3 font-semibold">Day</th>
                <th className="py-1.5 pr-3 text-right font-semibold">Money in</th>
                <th className="py-1.5 text-right font-semibold">Costs</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.date} className="border-t" style={{ borderColor: 'var(--mt-grid)' }}>
                  <td className="py-1.5 pr-3 tabular-nums">{dayLabel(d.date)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{formatMoney(d.moneyIn, trend.currency)}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatMoney(d.costs, trend.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${uid}-t`} className="h-auto w-full" onMouseLeave={() => setHover(null)}>
            <title id={`${uid}-t`}>
              Bar chart of money in and costs for each of the last 7 days in {trend.currency}. Use the table view for exact figures.
            </title>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke="var(--mt-grid)" strokeWidth={1} />
                <text x={M.left - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--mt-text-2)">{compact(t)}</text>
              </g>
            ))}
            {data.map((d, i) => {
              const cx = M.left + groupW * i + groupW / 2
              const xIn = cx - barW - GAP / 2
              const xCost = cx + GAP / 2
              const hIn = (d.inN / max) * plotH
              const hCost = (d.costN / max) * plotH
              return (
                <g key={d.date}>
                  {hover === i ? <rect x={M.left + groupW * i} y={M.top} width={groupW} height={plotH} fill="var(--mt-grid)" opacity={0.35} /> : null}
                  <path className="mt-bar" d={barPath(xIn, y(d.inN), barW, hIn)} fill="var(--mt-in)" />
                  <path className="mt-bar" d={barPath(xCost, y(d.costN), barW, hCost)} fill="var(--mt-cost)" />
                  {i === maxIn && d.inN > 0 ? <text x={xIn + barW / 2} y={y(d.inN) - 5} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--mt-text)">{compact(d.inN)}</text> : null}
                  {i === maxCost && d.costN > 0 ? <text x={xCost + barW / 2} y={y(d.costN) - 5} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--mt-text)">{compact(d.costN)}</text> : null}
                  <text x={cx} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--mt-text-2)">{dayLabel(d.date)}</text>
                  {/* Wide invisible target so the whole day can be hovered, focused or tapped. */}
                  <rect
                    x={M.left + groupW * i} y={M.top} width={groupW} height={plotH + M.bottom} fill="transparent"
                    tabIndex={0}
                    aria-label={`${dayLabel(d.date)}: money in ${formatMoney(d.moneyIn, trend.currency)}, costs ${formatMoney(d.costs, trend.currency)}`}
                    onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                    onClick={() => setHover(i)}
                    style={{ outline: 'none' }}
                  />
                </g>
              )
            })}
          </svg>
          {active ? (
            <div
              role="status"
              className="pointer-events-none absolute top-1 rounded-[var(--radius-md)] border px-2.5 py-1.5 text-[12px] whitespace-nowrap shadow-[var(--shadow-dropdown)]"
              style={{
                background: 'var(--mt-surface)', borderColor: 'var(--mt-grid)', color: 'var(--mt-text)',
                left: `clamp(0px, calc(${((hover! + 0.5) / data.length) * 100}% - 80px), calc(100% - 170px))`,
              }}
            >
              <p className="font-semibold">{dayLabel(active.date)}</p>
              <p className="flex items-center gap-1.5"><span className="inline-block size-2 rounded-sm" style={{ background: 'var(--mt-in)' }} aria-hidden />Money in {formatMoney(active.moneyIn, trend.currency)}</p>
              <p className="flex items-center gap-1.5"><span className="inline-block size-2 rounded-sm" style={{ background: 'var(--mt-cost)' }} aria-hidden />Costs {formatMoney(active.costs, trend.currency)}</p>
            </div>
          ) : null}
        </div>
      )}
    </figure>
  )
}
