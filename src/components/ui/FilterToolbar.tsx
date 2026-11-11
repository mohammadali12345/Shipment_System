import { Filter, X } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { Button } from './Button'
import { SearchInput } from './SearchInput'

interface FilterToolbarProps {
  search: string
  onSearchChange: (value: string) => void
  searchPlaceholder?: string
  filters?: ReactNode
  activeFilterCount?: number
  onClear?: () => void
  actions?: ReactNode
  className?: string
  /** When true, omit outer card chrome (use inside DataTableShell / list shells). */
  embedded?: boolean
}

export function FilterToolbar({
  search,
  onSearchChange,
  searchPlaceholder = 'Search…',
  filters,
  activeFilterCount = 0,
  onClear,
  actions,
  className,
  embedded = false,
}: FilterToolbarProps) {
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)

  const hasActiveFilters = activeFilterCount > 0

  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-3',
        embedded ? 'p-0' : 'ui-card sc-filter-card p-3 sm:p-4',
        !embedded &&
          'transition-[border-color,box-shadow] duration-[var(--motion-base)] ease-[var(--ease-out)]',
        !embedded &&
          hasActiveFilters &&
          'border-[var(--accent-ops-border)] shadow-[0_0_0_1px_var(--accent-ops-border),var(--shadow-card)]',
        className,
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={onSearchChange}
          placeholder={searchPlaceholder}
          className="w-full sm:max-w-sm sm:flex-1 lg:max-w-md"
        />
        <div className="flex flex-wrap items-center gap-2">
          {filters && (
            <>
              <Button
                variant="secondary"
                size="sm"
                className={cn(
                  'lg:hidden',
                  hasActiveFilters &&
                    'border-[var(--accent-ops-border)] bg-[var(--accent-ops-bg)] text-[var(--accent-ops-fg)]',
                )}
                icon={<Filter className="size-3.5" />}
                onClick={() => setMobileFiltersOpen(true)}
              >
                Filters{hasActiveFilters ? ` (${activeFilterCount})` : ''}
              </Button>
            </>
          )}
          {hasActiveFilters && (
            <span className="panel-enter inline-flex h-[26px] items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--accent-ops-border)] bg-[var(--accent-ops-bg)] px-2.5 text-[11px] font-bold text-[var(--accent-ops-fg)]">
              <Filter className="size-3" strokeWidth={2.5} aria-hidden />
              {activeFilterCount} active
            </span>
          )}
          {hasActiveFilters && onClear && (
            <Button variant="ghost" size="sm" icon={<X className="size-3.5" />} onClick={onClear}>
              Clear all
            </Button>
          )}
          {actions}
        </div>
      </div>
      {filters ? <div className="sc-filter-row hidden flex-wrap items-end gap-3 lg:flex">{filters}</div> : null}

      {mobileFiltersOpen && filters && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            className="backdrop-enter absolute inset-0 bg-[rgba(7,13,31,0.45)] backdrop-blur-[3px]"
            aria-label="Close filters"
            onClick={() => setMobileFiltersOpen(false)}
          />
          <div className="drawer-panel-enter absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-md)]">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-[15px] font-bold">Filters</h3>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                className="rounded-[var(--radius-md)] p-1 hover:bg-[var(--color-surface-muted)]"
                aria-label="Close"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="flex flex-col gap-4">{filters}</div>
            <div className="mt-5 flex gap-2">
              {onClear && (
                <Button variant="secondary" className="flex-1" onClick={() => { onClear(); setMobileFiltersOpen(false) }}>
                  Clear all
                </Button>
              )}
              <Button className="flex-1" onClick={() => setMobileFiltersOpen(false)}>
                Apply
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function useActiveFilterCount(filters: Record<string, string>, exclude = 'all') {
  return useMemo(
    () => Object.values(filters).filter((v) => v !== exclude && v !== '').length,
    [filters, exclude],
  )
}
