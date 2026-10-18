import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '../../lib/cn'

interface PaginationProps {
  page: number
  totalPages: number
  onPageChange: (page: number) => void
  totalItems: number
  pageSize: number
  className?: string
}

const arrowClass = cn(
  'group flex size-8 items-center justify-center rounded-[var(--radius-sm)]',
  'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)]',
  'shadow-[var(--shadow-xs)]',
  'transition-[background-color,border-color,transform,box-shadow,color] duration-[var(--motion-fast)] ease-[var(--ease-hover)]',
  'hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-hover)]',
  'hover:text-[var(--color-text-primary)] hover:shadow-[var(--shadow-sm)]',
  'active:scale-[0.94] disabled:opacity-35 disabled:shadow-none disabled:hover:bg-[var(--color-surface)]',
)

export function Pagination({
  page,
  totalPages,
  onPageChange,
  totalItems,
  pageSize,
  className,
}: PaginationProps) {
  const start = totalItems === 0 ? 0 : (page - 1) * pageSize + 1
  const end = Math.min(page * pageSize, totalItems)

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] bg-[var(--color-surface-inset)] px-4 py-2.5',
        className,
      )}
    >
      <p className="text-[12px] text-[var(--color-text-muted)]">
        Showing{' '}
        <span className="font-bold text-[var(--color-text-primary)] tabular-nums">
          {start}–{end}
        </span>{' '}
        of <span className="font-bold text-[var(--color-text-primary)] tabular-nums">{totalItems}</span>
      </p>
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className={arrowClass}
          aria-label="Previous page"
        >
          <ChevronLeft className="size-4 transition-transform duration-[var(--motion-fast)] group-hover:-translate-x-px motion-reduce:transform-none" />
        </button>
        {Array.from({ length: totalPages }, (_, i) => i + 1)
          .slice(0, 5)
          .map((p) => (
            <button
              key={p}
              type="button"
              aria-current={p === page ? 'page' : undefined}
              onClick={() => onPageChange(p)}
              className={cn(
                'flex size-8 items-center justify-center rounded-[var(--radius-sm)] text-[12.5px] font-bold tabular-nums',
                'transition-[background,color,transform,box-shadow,border-color] duration-[var(--motion-fast)] ease-[var(--ease-hover)]',
                'active:scale-[0.94]',
                p === page
                  ? 'border border-[var(--action-border)] bg-[linear-gradient(180deg,var(--action-from),var(--action-to))] text-[var(--color-on-action)] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),var(--shadow-sm)]'
                  : 'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] shadow-[var(--shadow-xs)] hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]',
              )}
            >
              {p}
            </button>
          ))}
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className={arrowClass}
          aria-label="Next page"
        >
          <ChevronRight className="size-4 transition-transform duration-[var(--motion-fast)] group-hover:translate-x-px motion-reduce:transform-none" />
        </button>
      </div>
    </div>
  )
}
