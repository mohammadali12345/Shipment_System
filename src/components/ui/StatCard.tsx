import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'
import { cardAccentVars, type AccentFamily } from '../../lib/accents'
import { IconChip } from './IconChip'
import { Sparkline } from './Sparkline'

/** Legacy colour names kept so existing call sites stay valid. */
type IconVariant = 'blue' | 'green' | 'yellow'

const legacyFamily: Record<IconVariant, AccentFamily> = {
  blue: 'ops',
  green: 'finance',
  yellow: 'warning',
}

/** Steps the figure down in size so it always fits a narrow KPI column. */
function valueSizeClass(value: string): string {
  // Two cards sit side by side on a phone, so figures are one step smaller there.
  // `!` is needed: the shared .metric-value rule is not inside Tailwind's layers and would win otherwise.
  if (value.length <= 7) return ''
  if (value.length <= 10) return 'text-[1.2rem]! min-[560px]:text-[1.5rem]!'
  if (value.length <= 13) return 'text-[1.05rem]! min-[560px]:text-[1.25rem]!'
  return 'text-[0.95rem]! min-[560px]:text-[1.0625rem]!'
}

interface StatCardProps {
  label: string
  value: number | string
  icon: LucideIcon
  iconVariant?: IconVariant
  /** Preferred over `iconVariant` — ties the card to a domain accent family. */
  accent?: AccentFamily
  /** Small contextual line under the value (real data only). */
  hint?: string
  interactive?: boolean
  selected?: boolean
  /** Optional 7-day trend data. Renders a mini sparkline in the card background. */
  trend?: number[]
  className?: string
}

export function StatCard({
  label,
  value,
  icon: Icon,
  iconVariant = 'blue',
  accent,
  hint,
  interactive = false,
  selected = false,
  trend,
  className,
}: StatCardProps) {
  const family = accent ?? legacyFamily[iconVariant]

  return (
    <div
      className={cn(
        'group ui-card ui-card-metric ui-card-accent flex flex-1 flex-col items-start gap-2.5 p-3.5 min-[560px]:flex-row min-[560px]:items-center min-[560px]:gap-4 sm:p-[1.125rem]',
        interactive && 'ui-card-interactive',
        selected && 'ui-card-selected',
        className,
      )}
      style={cardAccentVars(family)}
    >
      {trend && trend.length >= 2 && (
        <Sparkline
          data={trend}
          accent={family}
          height={52}
          className="pointer-events-none absolute right-0 bottom-0 w-[55%] opacity-45"
        />
      )}
      <IconChip icon={Icon} family={family} size="lg" motion="lift" />
      <div className="relative flex w-full min-w-0 flex-1 flex-col gap-1.5">
        <p className="metric-label line-clamp-2 min-[560px]:truncate">{label}</p>
        {/* Long values (money with a currency prefix) step down a size so the
            figure stays on one line inside a narrow KPI column. */}
        <p className={cn('metric-value truncate', valueSizeClass(String(value)))}>{value}</p>
        {hint && (
          <p className="line-clamp-2 text-[11px] font-medium text-[var(--color-text-faint)] min-[560px]:truncate">{hint}</p>
        )}
      </div>
    </div>
  )
}

interface FinancialStatCardProps {
  label: string
  value: string
  change: string
  changeVariant: 'positive' | 'negative' | 'neutral'
  variant?: 'default' | 'highlight'
  icon?: LucideIcon
  /** Optional trend data — renders a sparkline at the bottom of the card. */
  trend?: number[]
  className?: string
}

export function FinancialStatCard({
  label,
  value,
  change,
  changeVariant,
  variant = 'default',
  icon: Icon,
  trend,
  className,
}: FinancialStatCardProps) {
  const isHighlight = variant === 'highlight'

  const changeStyles =
    changeVariant === 'negative'
      ? isHighlight
        ? 'bg-[rgba(239,68,68,0.18)] text-[#fca5a5] border-[rgba(239,68,68,0.3)]'
        : 'bg-[var(--color-danger-bg)] text-[var(--color-danger-text)] border-[var(--color-danger-border)]'
      : changeVariant === 'neutral'
        ? isHighlight
          ? 'bg-white/10 text-[var(--color-text-inverse)] border-white/15'
          : 'bg-[var(--color-neutral-bg)] text-[var(--color-neutral-text)] border-[var(--color-neutral-border)]'
        : isHighlight
          ? 'bg-[rgba(16,185,129,0.18)] text-[#6ee7b7] border-[rgba(16,185,129,0.3)]'
          : 'bg-[var(--color-success-bg)] text-[var(--color-success-text)] border-[var(--color-success-border)]'

  return (
    <div
      className={cn(
        'group relative flex flex-1 flex-col justify-between gap-3 overflow-hidden p-4 sm:p-[1.125rem]',
        isHighlight
          ? 'ui-card-dark'
          : 'ui-card ui-card-metric ui-card-accent ui-card-interactive',
        className,
      )}
      style={cardAccentVars('finance')}
    >
      {trend && trend.length >= 2 && (
        <Sparkline
          data={trend}
          accent={isHighlight ? 'ops' : 'finance'}
          height={44}
          className="pointer-events-none absolute inset-x-0 bottom-0 opacity-55"
        />
      )}
      <div className="flex min-w-0 items-center gap-2.5">
        {Icon &&
          (isHighlight ? (
            <span className="inline-flex size-[26px] shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-white/10 text-[var(--color-brand-accent)] ring-1 ring-white/15 ring-inset">
              <Icon className="size-3.5" strokeWidth={2.25} />
            </span>
          ) : (
            <IconChip icon={Icon} family="finance" size="sm" motion="lift" />
          ))}
        <p
          className={cn('metric-label truncate', isHighlight && 'text-[var(--color-brand-accent)]')}
        >
          {label}
        </p>
      </div>
      <div className="relative flex flex-col gap-2">
        <p
          className={cn(
            'truncate text-[1.5rem] leading-none font-bold tabular-nums tracking-[-0.03em]',
            isHighlight ? 'text-[var(--color-text-inverse)]' : 'text-[var(--color-text-primary)]',
          )}
        >
          {value}
        </p>
        <span
          className={cn(
            'w-fit max-w-full truncate rounded-[var(--radius-xs)] border px-1.5 py-0.5 text-[10px] font-bold',
            changeStyles,
          )}
        >
          {change}
        </span>
      </div>
    </div>
  )
}
