import { AlertTriangle, CircleDot, Clock } from 'lucide-react'
import type { WorkQueue } from '../../api/work'
import { cn } from '../../lib/cn'
import { Skeleton } from '../ui/Skeleton'

/**
 * The list of work queues on the left of a department workspace (a horizontal strip on phones). Each queue shows its
 * count; choosing one opens its records next to it, in the same page.
 */
export function QueueRail({ queues, selected, onSelect, loading }: {
  queues: WorkQueue[]
  selected: string
  onSelect: (key: string) => void
  loading?: boolean
}) {
  if (loading && queues.length === 0) {
    return (
      <div className="flex flex-col gap-2">
        {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
      </div>
    )
  }
  return (
    <nav aria-label="Work queues" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
      {queues.map((q) => {
        const active = q.key === selected
        const Icon = q.tone === 'problem' ? AlertTriangle : q.tone === 'waiting' ? Clock : CircleDot
        return (
          <button
            key={q.key}
            type="button"
            aria-current={active ? 'true' : undefined}
            onClick={() => onSelect(q.key)}
            className={cn(
              'group flex min-w-[190px] items-center gap-3 rounded-[var(--radius-md)] border px-3 py-2.5 text-left transition-[background-color,border-color,box-shadow] duration-[var(--motion-fast)] lg:min-w-0',
              active
                ? 'border-[var(--color-brand-primary)] bg-[var(--color-info-bg)] shadow-[var(--shadow-sm)]'
                : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-muted)]',
            )}
          >
            <Icon
              className={cn(
                'size-4 shrink-0',
                q.tone === 'problem' ? 'text-[var(--color-danger-text)]' : q.tone === 'waiting' ? 'text-[var(--color-text-muted)]' : 'text-[var(--color-brand-link)]',
              )}
              aria-hidden
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold text-[var(--color-text-primary)]">{q.label}</span>
              <span className="block truncate text-[11.5px] text-[var(--color-text-muted)]">{q.hint}</span>
            </span>
            <span
              className={cn(
                'min-w-[28px] rounded-full px-2 py-0.5 text-center text-[12px] font-bold tabular-nums',
                q.count === 0
                  ? 'bg-[var(--color-surface-muted)] text-[var(--color-text-faint)]'
                  : q.tone === 'problem'
                    ? 'bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]'
                    : 'bg-[var(--color-action)] text-[var(--color-text-inverse)]',
              )}
            >
              {q.count}
            </span>
          </button>
        )
      })}
    </nav>
  )
}
