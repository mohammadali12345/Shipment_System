import { Search, X } from 'lucide-react'
import { cn } from '../../lib/cn'

interface SearchInputProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  disabled?: boolean
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search…',
  className,
  disabled,
}: SearchInputProps) {
  const active = value.length > 0

  return (
    <div className={cn('group relative', className)}>
      <Search
        className={cn(
          'pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2',
          'transition-colors duration-[var(--motion-fast)] ease-[var(--ease-out)]',
          active
            ? 'text-[var(--accent-ops-fg)]'
            : 'text-[var(--color-text-faint)] group-focus-within:text-[var(--accent-ops-fg)]',
        )}
        strokeWidth={2.25}
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className={cn(
          'h-[var(--control-height)] w-full rounded-[var(--radius-md)] border bg-[var(--color-surface)] pr-9 pl-9',
          'text-[13px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-faint)]',
          'shadow-[var(--shadow-inset)]',
          'transition-[border-color,box-shadow,background-color] duration-[var(--motion-base)] ease-[var(--ease-out)]',
          'hover:border-[var(--color-border-strong)]',
          'focus:border-[var(--color-brand-primary)] focus:shadow-[var(--shadow-focus)] focus:outline-none',
          '[&::-webkit-search-cancel-button]:hidden',
          active ? 'border-[var(--accent-ops-border)]' : 'border-[var(--color-border)]',
        )}
      />
      {active && !disabled && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className={cn(
            'absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-[var(--radius-sm)]',
            'text-[var(--color-text-muted)] transition-[background-color,color,transform] duration-[var(--motion-fast)]',
            'hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text-primary)] active:scale-90',
          )}
        >
          <X className="size-3.5" strokeWidth={2.5} />
        </button>
      )}
    </div>
  )
}
