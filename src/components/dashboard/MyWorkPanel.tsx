import { ArrowRight, Briefcase } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { WorkArea, WorkQueue } from '../../api/work'
import { useAuth } from '../../app/providers/AuthProvider'
import { canAccessPath } from '../../auth/permissions'
import { useWorkSummary } from '../../hooks/queries/useWork'
import { cn } from '../../lib/cn'
import { Skeleton } from '../ui/Skeleton'

const AREAS: Array<{ area: WorkArea; title: string; path: string }> = [
  { area: 'turkey', title: 'Turkey office', path: '/work/turkey' },
  { area: 'lebanon', title: 'Lebanon office', path: '/work/lebanon' },
  { area: 'finance', title: 'Finance', path: '/work/finance' },
]

/**
 * "My work" — the first thing on the dashboard. Each role sees the queues of the workspaces it may open (Turkey staff:
 * Turkey; Lebanon staff: Lebanon; Finance: Finance; Owner/Admin: all three as a command centre). Every number opens
 * the exact queue, already filtered, in its workspace where the work is done.
 */
export function MyWorkPanel() {
  const { permissions, role } = useAuth()
  const visible = role ? AREAS.filter((a) => canAccessPath(permissions, role, a.path)) : []
  if (visible.length === 0) return null
  return (
    <section aria-label="My work" className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Briefcase className="size-4 text-[var(--color-text-muted)]" aria-hidden />
        <h2 className="text-[13px] font-bold tracking-wide text-[var(--color-text-secondary)] uppercase">{visible.length > 1 ? 'Work waiting across the company' : 'My work'}</h2>
      </div>
      <div className={cn('grid grid-cols-1 gap-3', visible.length === 2 && 'lg:grid-cols-2', visible.length >= 3 && 'lg:grid-cols-3')}>
        {visible.map((a) => <AreaCard key={a.area} area={a.area} title={a.title} path={a.path} />)}
      </div>
    </section>
  )
}

function AreaCard({ area, title, path }: { area: WorkArea; title: string; path: string }) {
  const summary = useWorkSummary(area)
  const queues = summary.data?.queues ?? []
  const actionable = queues.filter((q) => q.tone !== 'waiting')
  const total = actionable.reduce((n, q) => n + q.count, 0)
  return (
    <div className="ui-card flex flex-col p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[14px] font-semibold text-[var(--color-text-primary)]">{title}</h3>
        <span className="text-[12px] text-[var(--color-text-muted)]">{summary.isLoading ? '…' : total > 0 ? `${total} to act on` : 'All clear'}</span>
      </div>
      <ul className="mt-2 flex flex-col">
        {summary.isLoading && queues.length === 0
          ? Array.from({ length: 4 }).map((_, i) => <li key={i} className="py-1.5"><Skeleton className="h-5 w-full" /></li>)
          : queues.map((q: WorkQueue) => (
            <li key={q.key}>
              <Link
                to={`${path}?queue=${q.key}`}
                className="group flex items-center justify-between gap-3 rounded-[var(--radius-sm)] px-1.5 py-1.5 text-[13px] hover:bg-[var(--color-surface-muted)]"
              >
                <span className={cn('truncate', q.count === 0 ? 'text-[var(--color-text-muted)]' : 'text-[var(--color-text-primary)]')}>{q.label}</span>
                <span
                  className={cn(
                    'min-w-[28px] rounded-full px-2 py-0.5 text-center text-[12px] font-bold tabular-nums',
                    q.count === 0 ? 'text-[var(--color-text-faint)]'
                      : q.tone === 'problem' ? 'bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]'
                      : q.tone === 'waiting' ? 'bg-[var(--color-surface-muted)] text-[var(--color-text-secondary)]'
                      : 'bg-[var(--color-info-bg)] text-[var(--color-info-text)]',
                  )}
                >
                  {q.count}
                </span>
              </Link>
            </li>
          ))}
      </ul>
      <Link to={path} className="mt-auto inline-flex items-center gap-1 pt-2 text-[12.5px] font-semibold text-[var(--color-brand-link)] hover:underline">
        Open the {title.toLowerCase()} workspace <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </div>
  )
}
