import { useMemo, useState } from 'react'
import { SearchInput } from '../ui/SearchInput'
import { cn } from '../../lib/cn'

export interface EntitySearchOption {
  id: string
  primary: string
  secondary?: string
  meta?: string
}

interface EntitySearchSelectProps {
  label?: string
  placeholder?: string
  valueId: string | null
  displayValue: string
  onDisplayChange: (value: string) => void
  onSelect: (option: EntitySearchOption) => void
  onClear?: () => void
  options: EntitySearchOption[]
  loading?: boolean
  emptyMessage?: string
  disabled?: boolean
}

export function EntitySearchSelect({
  label,
  placeholder = 'Search…',
  valueId,
  displayValue,
  onDisplayChange,
  onSelect,
  onClear,
  options,
  loading,
  emptyMessage = 'No matches',
  disabled,
}: EntitySearchSelectProps) {
  const [focused, setFocused] = useState(false)
  const showList = !disabled && focused && !valueId && displayValue.trim().length > 0

  const filtered = useMemo(() => options, [options])

  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <span className="text-[12px] font-semibold text-[var(--color-text-secondary)]">{label}</span>
      ) : null}
      <div
        onFocus={() => setFocused(true)}
        onBlur={() => window.setTimeout(() => setFocused(false), 150)}
      >
        <SearchInput
          value={displayValue}
          onChange={(v) => {
            if (disabled) return
            onDisplayChange(v)
            if (valueId && onClear) onClear()
          }}
          placeholder={placeholder}
          disabled={disabled}
        />
      </div>
      {valueId ? (
        <div className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] bg-[var(--color-info-bg)] px-3 py-2 text-[13px]">
          <span className="min-w-0 truncate font-semibold text-[var(--color-info-text)]">{displayValue}</span>
          {onClear && !disabled ? (
            <button
              type="button"
              className="shrink-0 text-[12px] font-semibold text-[var(--color-brand-link)]"
              onClick={() => {
                onClear()
                onDisplayChange('')
              }}
            >
              Change
            </button>
          ) : null}
        </div>
      ) : null}
      {showList ? (
        <ul
          className={cn(
            'max-h-44 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]',
            loading && 'opacity-60',
          )}
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-2 text-[13px] text-[var(--color-text-muted)]">{emptyMessage}</li>
          ) : (
            filtered.map((opt) => (
              <li key={opt.id}>
                <button
                  type="button"
                  className="block w-full px-3 py-2.5 text-left text-[13px] hover:bg-[var(--color-surface-muted)]"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onSelect(opt)
                    setFocused(false)
                  }}
                >
                  {opt.secondary ? (
                    <span className="font-bold tabular-nums text-[var(--color-text-primary)]">{opt.secondary}</span>
                  ) : null}
                  <span className="font-medium text-[var(--color-text-primary)]">{opt.primary}</span>
                  {opt.meta ? (
                    <span className="mt-0.5 block text-[12px] text-[var(--color-text-secondary)]">{opt.meta}</span>
                  ) : null}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  )
}
