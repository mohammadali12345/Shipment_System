import { ArrowRight, Check } from 'lucide-react'
import { Link } from 'react-router-dom'
import { cn } from '../../lib/cn'

export interface WorkflowStep {
  key: string
  label: string
  hint?: string
  /** Real count waiting at this step, if known. */
  count?: number | null
  /** Page that does this step; omitted when the person may not open it. */
  to?: string | null
  /** The step this page is about. */
  current?: boolean
}

/**
 * Where this page sits in the Turkey → Lebanon process: numbered steps joined by a
 * moving rail, the current step lit, each step linking to the page that does it.
 */
export function WorkflowStrip({ steps, note, className, 'data-testid': testId }: { steps: WorkflowStep[]; note?: string; className?: string; 'data-testid'?: string }) {
  const currentIndex = steps.findIndex((s) => s.current)
  return (
    <section className={cn('ui-card sc-flow p-3 sm:p-4', className)} aria-label="Where this step fits" data-testid={testId}>
      <ol className="grid grid-cols-1 gap-2 sm:grid-flow-col sm:auto-cols-fr">
        {steps.map((s, i) => {
          const state = i < currentIndex ? 'done' : s.current ? 'current' : 'next'
          const body = (
            <>
              <span className={cn('sc-flow-num', state === 'current' && 'is-current', state === 'done' && 'is-done')} aria-hidden>
                {state === 'done' ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className={cn('truncate text-[13px] font-bold', state === 'current' ? 'text-[var(--color-text-primary)]' : 'text-[var(--color-text-secondary)]')}>
                    {s.label}
                  </span>
                  {typeof s.count === 'number' ? (
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-px text-[10.5px] font-bold tabular-nums',
                        s.count > 0 && !s.current ? 'bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]' : 'bg-[var(--color-surface-inset)] text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-soft)]',
                      )}
                    >
                      {s.count}
                    </span>
                  ) : null}
                </span>
                {s.hint ? <span className="block truncate text-[11.5px] text-[var(--color-text-muted)]">{s.hint}</span> : null}
              </span>
              {s.to && !s.current ? (
                <ArrowRight className="size-4 shrink-0 text-[var(--color-text-faint)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--color-brand-link)] motion-reduce:transform-none" aria-hidden />
              ) : null}
            </>
          )
          return (
            <li key={s.key} className="relative min-w-0">
              {i < steps.length - 1 ? <span className="sc-flow-rail" aria-hidden /> : null}
              {s.to && !s.current ? (
                <Link to={s.to} className="group sc-flow-step">
                  {body}
                </Link>
              ) : (
                <div className={cn('sc-flow-step', s.current && 'is-current')} aria-current={s.current ? 'step' : undefined}>
                  {body}
                </div>
              )}
            </li>
          )
        })}
      </ol>
      {note ? <p className="mt-2.5 px-1 text-[12px] text-[var(--color-text-muted)]">{note}</p> : null}
    </section>
  )
}
