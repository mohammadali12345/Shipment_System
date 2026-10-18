import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '../../lib/cn'

interface BulkActionBarProps {
  count: number
  label: string
  onClear: () => void
  children?: ReactNode
  className?: string
}

export function BulkActionBar({ count, label, onClear, children, className }: BulkActionBarProps) {
  if (count === 0) return null

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-[var(--radius-md)] border border-[var(--color-brand-link)] bg-[var(--color-info-bg)] px-4 py-2.5',
        className,
      )}
    >
      <span className="text-[13px] font-semibold text-[var(--color-info-text)]">
        {count} {label}
      </span>
      {children}
      <button
        type="button"
        onClick={onClear}
        className="ml-auto flex items-center gap-1 text-[12px] font-medium text-[var(--color-info-text)] hover:opacity-80"
      >
        <X className="size-3.5" />
        Clear selection
      </button>
    </div>
  )
}
