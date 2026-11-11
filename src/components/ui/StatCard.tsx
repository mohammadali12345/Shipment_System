import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'
import { cardAccentVars, type AccentFamily } from '../../lib/accents'
import { IconChip } from './IconChip'
import { Sparkline } from './Sparkline'
import { AnimatedNumber } from './AnimatedNumber'
import { RingGauge } from '../dashboard/RingGauge'

/** Legacy colour names kept so existing call sites stay valid. */
type IconVariant = 'blue' | 'green' | 'yellow'

const legacyFamily: Record<IconVariant, AccentFamily> = {
  blue: 'ops',
  green: 'finance',
  yellow: 'warning',
}

/** Steps the figure down in size so it always fits a narrow KPI column. */
function valueSizeClass(value: string): string {
  if (value.length <= 7) return ''
  if (value.length <= 10) return 'text-[1.3rem]! min-[560px]:text-[1.6rem]!'
  if (value.length <= 13) return 'text-[1.1rem]! min-[560px]:text-[1.3rem]!'
  return 'text-[0.98rem]! min-[560px]:text-[1.1rem]!'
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
  /** Optional trend data (real history only). Renders a sparkline along the bottom. */
  trend?: number[]
  /** Optional 0–1 share (real ratio only). Renders a ring next to the value. */
  share?: number
  shareLabel?: string
  className?: string
}

/**
 * KPI tile: gradient module icon, display-weight figure that counts up,
 * a lit accent line that brightens on hover, optional ring or trend.
 */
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
  share,
  shareLabel,
  className,
}: StatCardProps) {
  const family = accent ?? legacyFamily[iconVariant]
  const text = String(value)

  return (
    <div
      className={cn(
        'group ui-card ui-card-metric sc-kpi relative flex min-w-0 flex-1 flex-col gap-3 overflow-hidden p-4 sm:p-5',
        interactive && 'ui-card-interactive cursor-pointer',
        selected && 'ui-card-selected',
        className,
      )}
      style={cardAccentVars(family)}
    >
      <span className="sc-kpi-line" aria-hidden />
      {trend && trend.length >= 2 && (
        <Sparkline
          data={trend}
          accent={family}
          height={46}
          className="pointer-events-none absolute right-0 bottom-0 w-[60%] opacity-50"
        />
      )}
      <div className="flex min-w-0 items-center gap-2.5">
        <IconChip icon={Icon} family={family} size="md" motion="lift" solid />
        <p className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-[var(--color-text-secondary)]">{label}</p>
      </div>
      <div className="relative flex min-w-0 items-end justify-between gap-3">
        <div className="min-w-0">
          <p className={cn('metric-value truncate', valueSizeClass(text))}>
            {typeof value === 'number' ? <AnimatedNumber value={value} /> : value}
          </p>
          {hint && <p className="mt-1.5 line-clamp-1 text-[11.5px] font-medium text-[var(--color-text-muted)]">{hint}</p>}
        </div>
        {typeof share === 'number' && Number.isFinite(share) ? (
          <RingGauge value={share} size={50} stroke={5} label={shareLabel ?? `${Math.round(share * 100)}%`}>
            <span className="text-[10.5px] font-bold text-[var(--color-text-primary)] tabular-nums">{Math.round(share * 100)}%</span>
          </RingGauge>
        ) : null}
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
      ? 'bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]'
      : changeVariant === 'neutral'
        ? isHighlight
          ? 'bg-white/12 text-white'
          : 'bg-[var(--color-neutral-bg)] text-[var(--color-neutral-text)]'
        : 'bg-[var(--color-success-bg)] text-[var(--color-success-text)]'

  return (
    <div
      className={cn(
        'group relative flex flex-1 flex-col justify-between gap-3 overflow-hidden p-4 sm:p-5',
        isHighlight ? 'ui-card-dark text-white' : 'ui-card ui-card-metric sc-kpi ui-card-interactive',
        className,
      )}
      style={cardAccentVars('finance')}
    >
      {!isHighlight && <span className="sc-kpi-line" aria-hidden />}
      {trend && trend.length >= 2 && (
        <Sparkline data={trend} accent={isHighlight ? 'ops' : 'finance'} height={44} className="pointer-events-none absolute inset-x-0 bottom-0 opacity-55" />
      )}
      <div className="flex min-w-0 items-center gap-2.5">
        {Icon && <IconChip icon={Icon} family="finance" size="sm" motion="lift" solid />}
        <p className={cn('truncate text-[12.5px] font-semibold', isHighlight ? 'text-[#c7d6f5]' : 'text-[var(--color-text-secondary)]')}>{label}</p>
      </div>
      <div className="relative flex flex-col gap-2">
        <p className={cn('font-display truncate text-[1.5rem] leading-none font-extrabold tracking-[-0.03em] tabular-nums', isHighlight ? 'text-white' : 'text-[var(--color-text-primary)]')}>
          {value}
        </p>
        <span className={cn('w-fit max-w-full truncate rounded-full px-2 py-0.5 text-[10.5px] font-bold', changeStyles)}>{change}</span>
      </div>
    </div>
  )
}
