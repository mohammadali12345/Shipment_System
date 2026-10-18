import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'

export interface PickerOption<T = unknown> {
  id: string
  label: string
  detail?: string
  /** The whole record, for forms that need more than its name (for example a currency). */
  data?: T
}

export interface PickerQuery {
  options: PickerOption[]
  /** How many records match in total (so the list can say "type to narrow it down"). */
  total?: number
  loading: boolean
}

interface RemotePickerProps<F = undefined> {
  label?: string
  required?: boolean
  placeholder?: string
  /** The chosen record's id ('' when nothing is chosen). */
  value: string
  /** Shown for a chosen record when the list has not loaded it (for example when editing). */
  valueLabel?: string
  onChange: (id: string, option?: PickerOption) => void
  /** Looks records up on the server for the text typed (first page only). Receives `filters` as its second argument. */
  useOptions: (search: string, filters: F) => PickerQuery
  filters?: F
  disabled?: boolean
  /** Text for "nothing chosen" that people can pick again to clear (a filter's "All"). */
  clearLabel?: string
  hint?: string
}

/**
 * A searchable picker for lists that can grow without limit (merchants, loads, accounts). It never loads "all of them":
 * it asks the server for the matches of what was typed (20 at a time) and says when there are more, so every record is
 * reachable by typing a few letters of its name or number.
 */
export function RemotePicker<F = undefined>({ label, required, placeholder = 'Type to search…', value, valueLabel, onChange, useOptions, filters, disabled, clearLabel, hint }: RemotePickerProps<F>) {
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const [chosenLabel, setChosenLabel] = useState(valueLabel ?? '')
  const debounced = useDebouncedValue(search, 250)
  const query = useOptions(debounced, filters as F)
  const listId = useId()
  const wrapper = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!value) setChosenLabel('')
    else if (valueLabel) setChosenLabel(valueLabel)
  }, [value, valueLabel])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (wrapper.current && !wrapper.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const shown = value ? chosenLabel || valueLabel || 'Selected' : ''
  const more = query.total != null && query.total > query.options.length

  return (
    <div className="flex flex-col gap-1.5" ref={wrapper}>
      {label ? (
        <span className="text-[12px] font-semibold text-[var(--color-text-secondary)]">
          {label}
          {required ? <span className="ml-0.5 text-[var(--color-danger)]">*</span> : null}
        </span>
      ) : null}
      <div className="relative">
        {value ? (
          <div className="flex h-[var(--control-height)] items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--accent-ops-border)] bg-[var(--color-info-bg)] px-3 text-[13px]">
            <span className="min-w-0 truncate font-semibold text-[var(--color-info-text)]">{shown}</span>
            {!disabled ? (
              <button
                type="button"
                className="flex shrink-0 items-center gap-1 text-[12px] font-semibold text-[var(--color-brand-link)]"
                onClick={() => {
                  onChange('')
                  setSearch('')
                  setOpen(true)
                }}
              >
                {clearLabel ? <X className="size-3.5" aria-hidden /> : null}
                {clearLabel ?? 'Change'}
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <input
              type="text"
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              className="h-[var(--control-height)] w-full rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] pr-9 pl-3 text-[13px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-faint)] hover:border-[var(--color-border-strong)] focus:border-[var(--color-brand-primary)] focus:shadow-[var(--shadow-focus)] focus:outline-none"
              placeholder={clearLabel ? `${clearLabel} — type to search` : placeholder}
              value={search}
              disabled={disabled}
              onFocus={() => setOpen(true)}
              onChange={(e) => {
                setSearch(e.target.value)
                setOpen(true)
              }}
            />
            <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-[var(--color-text-faint)]" aria-hidden />
          </>
        )}
        {open && !value && !disabled ? (
          <ul
            id={listId}
            role="listbox"
            className={cn(
              'absolute z-30 mt-1 max-h-60 w-full overflow-y-auto rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]',
              query.loading && 'opacity-60',
            )}
          >
            {query.options.length === 0 ? (
              <li className="px-3 py-2 text-[13px] text-[var(--color-text-muted)]">{query.loading ? 'Searching…' : 'No matches'}</li>
            ) : (
              query.options.map((opt) => (
                <li key={opt.id} role="option" aria-selected={false}>
                  <button
                    type="button"
                    className="block w-full px-3 py-2 text-left text-[13px] hover:bg-[var(--color-surface-muted)]"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setChosenLabel(opt.label)
                      onChange(opt.id, opt)
                      setOpen(false)
                      setSearch('')
                    }}
                  >
                    <span className="font-semibold text-[var(--color-text-primary)]">{opt.label}</span>
                    {opt.detail ? <span className="mt-0.5 block text-[12px] text-[var(--color-text-secondary)]">{opt.detail}</span> : null}
                  </button>
                </li>
              ))
            )}
            {more ? (
              <li className="border-t border-[var(--color-border)] px-3 py-2 text-[12px] text-[var(--color-text-muted)]">
                Showing the first {query.options.length} of {query.total}. Type a few letters to find the one you want.
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>
      {hint ? <span className="text-[11.5px] text-[var(--color-text-muted)]">{hint}</span> : null}
    </div>
  )
}
