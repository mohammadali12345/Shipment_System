import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'

export interface PickerOption<T = unknown> {
  id: string
  label: string
  detail?: string
  /** Options with the same group are shown under one heading (in the order they arrive). */
  group?: string
  /** Shown but cannot be chosen; `disabledReason` says why (for example "Load has already arrived"). */
  disabled?: boolean
  disabledReason?: string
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
  error?: string
  autoFocus?: boolean
  /** Accessible name when there is no visible label. */
  ariaLabel?: string
}

/**
 * The searchable picker for every list that can grow without limit (customers, merchants, drivers, loads, shipments,
 * orders, accounts). It never loads "all of them": it asks the server for the matches of what was typed (20 at a time)
 * and says when there are more, so every record is reachable by typing a few letters of its name, phone or number.
 *
 * Keyboard: type to search · ↓/↑ move · Home/End · Enter chooses · Esc closes · Backspace on an empty box clears.
 */
export function RemotePicker<F = undefined>({
  label, required, placeholder = 'Type to search…', value, valueLabel, onChange, useOptions, filters, disabled,
  clearLabel, hint, error, autoFocus, ariaLabel,
}: RemotePickerProps<F>) {
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [chosenLabel, setChosenLabel] = useState(valueLabel ?? '')
  const debounced = useDebouncedValue(search, 200)
  const query = useOptions(debounced, filters as F)
  const listId = useId()
  const inputId = useId()
  const wrapper = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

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

  const options = query.options
  const selectable = useMemo(() => options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0), [options])
  // Highlight the first choosable match whenever the results change.
  useEffect(() => { setActive(selectable[0] ?? -1) }, [selectable])
  useEffect(() => {
    if (active < 0 || !listRef.current) return
    listRef.current.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const shown = value ? chosenLabel || valueLabel || 'Selected' : ''
  const more = query.total != null && query.total > options.length

  const choose = (opt: PickerOption) => {
    if (opt.disabled) return
    setChosenLabel(opt.label)
    onChange(opt.id, opt)
    setOpen(false)
    setSearch('')
  }
  const clear = () => {
    onChange('')
    setSearch('')
    setOpen(true)
    window.setTimeout(() => input.current?.focus(), 0)
  }
  const move = (dir: 1 | -1) => {
    if (selectable.length === 0) return
    const at = selectable.indexOf(active)
    const next = at < 0 ? (dir === 1 ? 0 : selectable.length - 1) : (at + dir + selectable.length) % selectable.length
    setActive(selectable[next])
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); if (!open) setOpen(true); else move(1); break
      case 'ArrowUp': e.preventDefault(); if (!open) setOpen(true); else move(-1); break
      case 'Home': if (open && selectable.length) { e.preventDefault(); setActive(selectable[0]) } break
      case 'End': if (open && selectable.length) { e.preventDefault(); setActive(selectable[selectable.length - 1]) } break
      case 'Enter':
        if (open && active >= 0 && options[active]) { e.preventDefault(); choose(options[active]) }
        break
      case 'Escape': if (open) { e.preventDefault(); e.stopPropagation(); setOpen(false) } break
      case 'Tab': setOpen(false); break
    }
  }

  let lastGroup: string | undefined

  return (
    <div className="flex flex-col gap-1.5" ref={wrapper}>
      {label ? (
        <label htmlFor={inputId} className="text-[12px] font-semibold text-[var(--color-text-secondary)]">
          {label}
          {required ? <span className="ml-0.5 text-[var(--color-danger)]">*</span> : null}
        </label>
      ) : null}
      <div className="relative">
        {value ? (
          <div
            className="flex h-[var(--control-height)] items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--accent-ops-border)] bg-[var(--color-info-bg)] px-3 text-[13px]"
          >
            <span className="flex min-w-0 items-center gap-1.5 truncate font-semibold text-[var(--color-info-text)]">
              <Check className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{shown}</span>
            </span>
            {!disabled ? (
              <button
                type="button"
                id={inputId}
                className="flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] px-1 text-[12px] font-semibold text-[var(--color-brand-link)] hover:underline focus-visible:shadow-[var(--shadow-focus)] focus-visible:outline-none"
                aria-label={`${clearLabel ?? 'Change'}${label ? ` ${label}` : ''}`}
                onClick={clear}
              >
                <X className="size-3.5" aria-hidden />
                {clearLabel ?? 'Change'}
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-[var(--color-text-faint)]" aria-hidden />
            <input
              ref={input}
              id={inputId}
              type="text"
              role="combobox"
              autoComplete="off"
              autoFocus={autoFocus}
              aria-label={label ? undefined : ariaLabel ?? placeholder}
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-invalid={error ? true : undefined}
              aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
              className={cn(
                'h-[var(--control-height)] w-full rounded-[var(--radius-md)] border bg-[var(--color-surface)] pr-9 pl-8 text-[13px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-faint)] hover:border-[var(--color-border-strong)] focus:border-[var(--color-brand-primary)] focus:shadow-[var(--shadow-focus)] focus:outline-none disabled:opacity-60',
                error ? 'border-[var(--color-danger)]' : 'border-[var(--color-border)]',
              )}
              placeholder={clearLabel ? `${clearLabel} — type to search` : placeholder}
              value={search}
              disabled={disabled}
              onFocus={() => setOpen(true)}
              onClick={() => setOpen(true)}
              onKeyDown={onKeyDown}
              onChange={(e) => {
                setSearch(e.target.value)
                setOpen(true)
              }}
            />
            {search ? (
              <button
                type="button"
                aria-label="Clear search text"
                className="absolute top-1/2 right-8 -translate-y-1/2 rounded p-0.5 text-[var(--color-text-faint)] hover:text-[var(--color-text-primary)]"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { setSearch(''); input.current?.focus() }}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            ) : null}
            <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-[var(--color-text-faint)]" aria-hidden />
          </>
        )}
        {open && !value && !disabled ? (
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={label ?? ariaLabel ?? 'Results'}
            className={cn(
              'dropdown-enter absolute z-40 mt-1 max-h-72 w-full overflow-y-auto rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] py-1 shadow-[var(--shadow-lg,var(--shadow-card))]',
              query.loading && 'opacity-70',
            )}
          >
            {options.length === 0 ? (
              <li className="px-3 py-2.5 text-[13px] text-[var(--color-text-muted)]">
                {query.loading ? 'Searching…' : search ? `No matches for “${search}”` : 'Nothing to choose yet'}
              </li>
            ) : (
              options.map((opt, i) => {
                const heading = opt.group && opt.group !== lastGroup ? opt.group : null
                lastGroup = opt.group
                return (
                  <li key={opt.id} role="presentation">
                    {heading ? (
                      <div className="px-3 pt-2 pb-1 text-[10.5px] font-bold tracking-wide text-[var(--color-text-faint)] uppercase">{heading}</div>
                    ) : null}
                    <div
                      id={`${listId}-${i}`}
                      data-index={i}
                      role="option"
                      aria-selected={i === active}
                      aria-disabled={opt.disabled || undefined}
                      className={cn(
                        'mx-1 cursor-pointer rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-[13px]',
                        i === active && !opt.disabled && 'bg-[var(--color-surface-muted)]',
                        opt.disabled && 'cursor-not-allowed opacity-55',
                      )}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => { if (!opt.disabled) setActive(i) }}
                      onClick={() => choose(opt)}
                      title={opt.disabled ? opt.disabledReason : undefined}
                    >
                      <span className="font-semibold text-[var(--color-text-primary)]">{opt.label}</span>
                      {opt.detail ? <span className="mt-0.5 block text-[12px] text-[var(--color-text-secondary)]">{opt.detail}</span> : null}
                      {opt.disabled && opt.disabledReason ? (
                        <span className="mt-0.5 block text-[11.5px] font-medium text-[var(--color-warning-text)]">{opt.disabledReason}</span>
                      ) : null}
                    </div>
                  </li>
                )
              })
            )}
            {more ? (
              <li className="mt-1 border-t border-[var(--color-border)] px-3 py-2 text-[12px] text-[var(--color-text-muted)]">
                Showing the first {options.length} of {query.total}. Type a few letters to narrow it down.
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>
      {error ? <span role="alert" className="text-[11.5px] font-medium text-[var(--color-danger)]">{error}</span>
        : hint ? <span className="text-[11.5px] text-[var(--color-text-muted)]">{hint}</span> : null}
    </div>
  )
}
