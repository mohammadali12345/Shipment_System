import { Truck } from 'lucide-react'
import { Anchor, PlaneTakeoff, Ship } from 'lucide-react'
import { cn } from '../../lib/cn'
import { cardAccentVars, type AccentFamily } from '../../lib/accents'

/** Ordered lifecycles — mirrors the real status enums, no invented stages. */
export const LOAD_LIFECYCLE = ['preparing', 'loading', 'on-the-way', 'arrived', 'closed'] as const
export const SHIPMENT_LIFECYCLE = [
  'received',
  'waiting-for-load',
  'loading',
  'on-the-way',
  'arrived',
] as const

interface LifecycleRailProps {
  steps: readonly string[]
  /** Current status value; unknown values render an all-pending rail. */
  current: string
  accent?: AccentFamily
  label?: string
  className?: string
}

/**
 * Compact progression rail. Segments reflect only the current real status —
 * there is no percentage estimation.
 */
export function LifecycleRail({
  steps,
  current,
  accent = 'transport',
  label,
  className,
}: LifecycleRailProps) {
  const index = steps.indexOf(current)
  return (
    <span
      className={cn('lifecycle', className)}
      style={cardAccentVars(accent)}
      role="img"
      aria-label={label ?? `Stage ${index + 1} of ${steps.length}: ${current}`}
    >
      {steps.map((step, i) => (
        <span
          key={step}
          className={cn(
            'lifecycle-seg',
            index > -1 && i < index && 'is-done',
            index > -1 && i === index && 'is-current',
          )}
        />
      ))}
    </span>
  )
}

interface MethodChipProps {
  /** Free-form method label from the API (e.g. "Air", "SEA"). */
  method: string
  className?: string
  showLabel?: boolean
}

/** AIR / SEA indicator with transport-family colouring. */
export function MethodChip({ method, className, showLabel = true }: MethodChipProps) {
  const isAir = /air/i.test(method)
  const isSea = /sea|ship|ocean/i.test(method)
  const isLand = /land|road|truck/i.test(method)
  const Icon = isAir ? PlaneTakeoff : isLand ? Truck : isSea ? Ship : Anchor

  return (
    <span
      className={cn(
        'inline-flex h-[22px] items-center gap-1.5 rounded-[var(--radius-sm)] border px-1.5 text-[11px] font-semibold whitespace-nowrap',
        isAir
          ? 'border-[var(--accent-transport-border)] bg-[var(--accent-transport-bg)] text-[var(--accent-transport-fg)]'
          : 'border-[var(--accent-ops-border)] bg-[var(--accent-ops-bg)] text-[var(--accent-ops-fg)]',
        className,
      )}
    >
      <Icon className="size-3.5 shrink-0" strokeWidth={2.25} />
      {showLabel && method}
    </span>
  )
}
