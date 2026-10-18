import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

export function SelectedEntityPreview({
  title,
  lines,
  className,
}: {
  title: string
  lines: string[]
  className?: string
}) {
  return (
    <div
      className={cn(
        'rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-3 py-2.5',
        className,
      )}
    >
      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">{title}</p>
      <div className="mt-1 flex flex-col gap-0.5 text-[13px] font-medium text-[var(--color-text-primary)]">
        {lines.filter(Boolean).map((line) => (
          <span key={line}>{line}</span>
        ))}
      </div>
    </div>
  )
}

export function DetailCard({
  children,
  className,
  interactive,
}: {
  children: ReactNode
  className?: string
  interactive?: boolean
}) {
  return (
    <div
      className={cn(
        'ui-card rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)] sm:p-5',
        interactive && 'ui-card-interactive',
        className,
      )}
    >
      {children}
    </div>
  )
}
