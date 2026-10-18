import type { LucideIcon } from 'lucide-react'
import { Inbox } from 'lucide-react'
import { cn } from '../../lib/cn'
import { chipVars, type AccentFamily } from '../../lib/accents'

interface EmptyStateProps {
  title?: string
  message: string
  icon?: LucideIcon
  action?: React.ReactNode
  accent?: AccentFamily
  className?: string
}

export function EmptyState({
  title = 'Nothing here yet',
  message,
  icon: Icon = Inbox,
  action,
  accent = 'ops',
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'empty-deco flex flex-col items-center justify-center px-6 py-16 text-center',
        className,
      )}
    >
      <span
        className="icon-chip icon-chip-xl mb-4"
        style={chipVars(accent, true)}
        aria-hidden
      >
        <Icon className="size-[22px]" strokeWidth={1.75} />
      </span>
      <p className="text-[15px] font-bold tracking-[-0.01em] text-[var(--color-text-primary)]">
        {title}
      </p>
      <p className="mt-1.5 max-w-sm text-[13px] leading-[var(--leading-snug)] text-[var(--color-text-muted)]">
        {message}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
