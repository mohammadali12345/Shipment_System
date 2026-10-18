import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  icon?: LucideIcon
  count?: number
}

interface SegmentedProps<T extends string> {
  options: SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  label: string
  className?: string
}

/** Segmented control for mutually exclusive, low-cardinality choices. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: SegmentedProps<T>) {
  return (
    <div className={cn('segmented', className)} role="tablist" aria-label={label}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className="segmented-item"
          >
            {option.icon && <option.icon className="size-3.5" strokeWidth={2.25} />}
            {option.label}
            {option.count != null && (
              <span
                className={cn(
                  'ml-0.5 rounded-[var(--radius-xs)] px-1 text-[10px] font-bold tabular-nums',
                  active
                    ? 'bg-[var(--accent-ops-bg)] text-[var(--accent-ops-fg)]'
                    : 'bg-[var(--color-neutral-bg)] text-[var(--color-text-muted)]',
                )}
              >
                {option.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
