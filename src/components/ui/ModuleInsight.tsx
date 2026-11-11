import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { cardAccentVars, type AccentFamily } from '../../lib/accents'
import { AnimatedNumber } from './AnimatedNumber'
import { IconChip } from './IconChip'

export interface InsightSegment {
  key: string
  label: string
  value: number
  /** CSS colour (a token is fine: var(--chart-1)). */
  color: string
  onClick?: () => void
  active?: boolean
}

export interface InsightMetric {
  label: string
  value: ReactNode
  tone?: 'default' | 'warning' | 'danger' | 'success'
}

/**
 * Module overview band used at the top of each workspace.
 * A headline total, a stacked distribution bar of real counts (each part can act as a filter),
 * and a few side figures. Renders nothing invented: every segment and metric is passed in.
 */
export function ModuleInsight({
  title,
  subtitle,
  icon,
  accent = 'ops',
  total,
  totalLabel,
  segments,
  metrics = [],
  actions,
  className,
}: {
  title: string
  subtitle?: string
  icon: LucideIcon
  accent?: AccentFamily
  total: number
  totalLabel: string
  segments: InsightSegment[]
  metrics?: InsightMetric[]
  actions?: ReactNode
  className?: string
}) {
  const sum = segments.reduce((s, x) => s + Math.max(x.value, 0), 0)
  return (
    <section className={cn('ui-card sc-insight relative overflow-hidden p-4 sm:p-5', className)} style={cardAccentVars(accent)} aria-label={title}>
      <span className="sc-insight-glow" aria-hidden />
      <div className="relative flex flex-col gap-4 lg:flex-row lg:items-stretch lg:gap-6">
        <div className="flex min-w-0 shrink-0 flex-col justify-between gap-3 lg:w-[220px]">
          <div className="flex items-center gap-2.5">
            <IconChip icon={icon} family={accent} size="md" motion="none" solid />
            <div className="min-w-0">
              <h2 className="section-title truncate">{title}</h2>
              {subtitle ? <p className="truncate text-[11.5px] text-[var(--color-text-muted)]">{subtitle}</p> : null}
            </div>
          </div>
          <div>
            <p className="font-display text-[2.2rem] leading-none font-extrabold tracking-[-0.035em] text-[var(--color-text-primary)] tabular-nums">
              <AnimatedNumber value={total} />
            </p>
            <p className="mt-1 text-[12px] font-semibold text-[var(--color-text-muted)]">{totalLabel}</p>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col justify-center gap-3">
          <div className="sc-dist" role="img" aria-label={segments.map((s) => `${s.label} ${s.value}`).join(', ')}>
            {sum === 0 ? (
              <span className="sc-dist-empty" />
            ) : (
              segments
                .filter((s) => s.value > 0)
                .map((s) => (
                  <span
                    key={s.key}
                    className={cn('sc-dist-part', s.active && 'is-active')}
                    style={{ flexGrow: s.value, background: s.color }}
                    title={`${s.label}: ${s.value}`}
                  />
                ))
            )}
          </div>
          <ul className="flex flex-wrap gap-1.5">
            {segments.map((s) => {
              const pct = sum ? Math.round((s.value / sum) * 100) : 0
              const body = (
                <>
                  <span className="ct-legend-dot" style={{ background: s.color }} />
                  <span className="truncate">{s.label}</span>
                  <b className="tabular-nums text-[var(--color-text-primary)]">{s.value}</b>
                  <span className="text-[10.5px] text-[var(--color-text-faint)] tabular-nums">{pct}%</span>
                </>
              )
              return (
                <li key={s.key} className="min-w-0">
                  {s.onClick ? (
                    <button
                      type="button"
                      onClick={s.onClick}
                      aria-pressed={s.active ?? false}
                      className={cn('sc-chip', s.active && 'is-active')}
                    >
                      {body}
                    </button>
                  ) : (
                    <span className="sc-chip">{body}</span>
                  )}
                </li>
              )
            })}
          </ul>
        </div>

        {metrics.length > 0 || actions ? (
          <div className="flex shrink-0 flex-col justify-between gap-3 border-t border-[var(--color-border-soft)] pt-3 lg:w-[240px] lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 lg:grid-cols-1">
              {metrics.map((m) => (
                <div key={m.label} className="min-w-0">
                  <dt className="truncate text-[11px] font-semibold text-[var(--color-text-muted)]">{m.label}</dt>
                  <dd
                    className={cn(
                      'font-display truncate text-[15px] font-extrabold tracking-[-0.01em] tabular-nums',
                      m.tone === 'warning' ? 'text-[var(--color-warning-text)]'
                        : m.tone === 'danger' ? 'text-[var(--color-danger-text)]'
                        : m.tone === 'success' ? 'text-[var(--color-success-text)]'
                        : 'text-[var(--color-text-primary)]',
                    )}
                  >
                    {m.value}
                  </dd>
                </div>
              ))}
            </dl>
            {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
          </div>
        ) : null}
      </div>
    </section>
  )
}
