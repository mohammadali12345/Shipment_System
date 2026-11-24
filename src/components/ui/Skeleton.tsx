import type { CSSProperties } from 'react'
import { cn } from '../../lib/cn'

function SkeletonBlock({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <div
      className={cn(
        'skeleton-pulse rounded-[var(--radius-sm)] bg-[var(--color-surface-muted)]',
        className,
      )}
      style={style}
      aria-hidden
    />
  )
}

/** A single placeholder block (for custom layouts). */
export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <SkeletonBlock className={className} style={style} />
}

/** Stagger helper — keeps skeleton appearance hierarchical rather than uniform. */
const delay = (index: number): CSSProperties => ({ animationDelay: `${index * 55}ms` })

export function CardSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="skeleton-row ui-card flex items-center gap-4 p-[1.125rem]" style={delay(i)}>
          <SkeletonBlock className="size-[42px] shrink-0 rounded-[var(--radius-lg)]" />
          <div className="flex flex-1 flex-col gap-2.5">
            <SkeletonBlock className="h-2.5 w-20" />
            <SkeletonBlock className="h-6 w-16 rounded-[var(--radius-md)]" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function TableSkeleton({ rows = 6, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="ui-card overflow-hidden">
      <div className="flex gap-4 border-b border-[var(--color-border)] bg-[var(--color-surface-header)] px-4 py-3.5">
        {Array.from({ length: cols }).map((_, i) => (
          <SkeletonBlock key={i} className="h-2.5 flex-1 rounded-[var(--radius-xs)]" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div
          key={r}
          className="skeleton-row flex items-center gap-4 border-b border-[var(--color-border-soft)] px-4 last:border-0"
          style={{ ...delay(r), height: 'var(--table-row-height)' }}
        >
          {Array.from({ length: cols }).map((_, c) => (
            <SkeletonBlock
              key={c}
              className={cn('h-3.5 flex-1', c === 0 && 'max-w-[110px]')}
              style={{ opacity: c === 0 ? 1 : 0.8 }}
            />
          ))}
        </div>
      ))}
    </div>
  )
}

/** Detail-page skeleton: identity block, metric row, then content panels. */
export function DetailsSkeleton() {
  return (
    <div className="page-container flex flex-col gap-5">
      <div className="skeleton-row ui-card flex items-center gap-4 p-5" style={delay(0)}>
        <SkeletonBlock className="size-14 shrink-0 rounded-[var(--radius-xl)]" />
        <div className="flex flex-1 flex-col gap-2.5">
          <SkeletonBlock className="h-4 w-52" />
          <SkeletonBlock className="h-2.5 w-36" />
        </div>
        <SkeletonBlock className="h-8 w-28 rounded-[var(--radius-md)]" />
      </div>
      <CardSkeleton count={3} />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="skeleton-row ui-card flex flex-col gap-3 p-5" style={delay(i + 2)}>
            <SkeletonBlock className="h-3 w-32" />
            {[0, 1, 2, 3].map((r) => (
              <SkeletonBlock key={r} className="h-3.5 w-full" style={{ opacity: 1 - r * 0.12 }} />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

export function PageSkeleton() {
  return (
    <div className="page-container flex flex-col gap-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <SkeletonBlock className="h-7 w-48 rounded-[var(--radius-md)]" />
        <SkeletonBlock className="h-9 w-32 rounded-[var(--radius-md)]" />
      </div>
      <CardSkeleton />
      <TableSkeleton />
    </div>
  )
}

export { SkeletonBlock }

/** Phone-friendly placeholder for the driver's job list: a money box, tabs, then job cards. */
export function DriverJobsSkeleton({ cards = 3 }: { cards?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading your deliveries">
      <div className="skeleton-row ui-card flex flex-col gap-2.5 p-4">
        <SkeletonBlock className="h-2.5 w-28" />
        <SkeletonBlock className="h-8 w-40 rounded-[var(--radius-md)]" />
      </div>
      <SkeletonBlock className="h-10 w-48 rounded-[var(--radius-md)]" />
      {Array.from({ length: cards }).map((_, i) => (
        <div key={i} className="skeleton-row ui-card flex flex-col gap-3.5 p-4" style={delay(i)}>
          <SkeletonBlock className="h-5 w-3/5" />
          <SkeletonBlock className="h-3 w-2/5" />
          <SkeletonBlock className="h-1.5 w-full rounded-full" />
          <SkeletonBlock className="h-12 w-full rounded-[var(--radius-md)]" />
          <SkeletonBlock className="h-16 w-full rounded-[var(--radius-md)]" />
          <SkeletonBlock className="h-12 w-full rounded-[var(--radius-md)]" />
        </div>
      ))}
    </div>
  )
}
