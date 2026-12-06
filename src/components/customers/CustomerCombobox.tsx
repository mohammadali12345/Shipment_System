import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { AlertTriangle, Loader2, MapPin, Phone, RotateCw, Search, UserRoundSearch, X } from 'lucide-react'
import type { CustomerLookupRow } from '../../api/customers'
import type { CustomerStatus } from '../../api/types'
import { useCustomerLookup } from '../../hooks/queries/useCustomers'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { cn } from '../../lib/cn'

/** What a screen keeps about the chosen customer. Only `id` and `name` are required. */
export interface CustomerPick {
  id: string
  name: string
  code?: string | null
  phone?: string | null
  area?: string | null
  status?: CustomerStatus | string | null
}

export const pickFromRow = (r: CustomerLookupRow): CustomerPick => ({ id: r.id, name: r.name, code: r.code, phone: r.phone, area: r.area, status: r.status })

interface CustomerComboboxProps {
  value: CustomerPick | null
  onChange: (customer: CustomerPick | null) => void
  label?: ReactNode
  placeholder?: string
  /** Hide INACTIVE customers (default true). */
  activeOnly?: boolean
  disabled?: boolean
  autoFocus?: boolean
  /** Smaller control for table rows (shared-carton lines). */
  compact?: boolean
  required?: boolean
  error?: string | null
  /** Shown under the selected customer (for example "3 open orders"). */
  selectedExtra?: ReactNode
  /** Extra content per option, after the counts (keep it small). */
  className?: string
  'data-testid'?: string
}

const STATUS_LABEL: Record<string, { label: string; tone: string }> = {
  ON_HOLD: { label: 'On hold', tone: 'bg-[var(--color-warning-bg)] text-[var(--color-warning-text)] border-[var(--color-warning-border)]' },
  BLOCKED: { label: 'Blocked', tone: 'bg-[var(--color-danger-bg)] text-[var(--color-danger-text)] border-[var(--color-danger-border)]' },
  INACTIVE: { label: 'Inactive', tone: 'bg-[var(--color-neutral-bg)] text-[var(--color-neutral-text)] border-[var(--color-neutral-border)]' },
}

const AVATAR_TONES = [
  'bg-[#e8efff] text-[#1f4fe6]', 'bg-[#e6f6ef] text-[#11734b]', 'bg-[#fff2e0] text-[#a35a00]',
  'bg-[#f3e8ff] text-[#7a2fd0]', 'bg-[#e3f5f8] text-[#0d6f80]', 'bg-[#ffe8ec] text-[#b3264a]',
]

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

function toneFor(id: string) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return AVATAR_TONES[h % AVATAR_TONES.length]
}

export function CustomerAvatar({ id, name, size = 'md' }: { id: string; name: string; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-bold tracking-tight',
        size === 'sm' ? 'size-7 text-[11px]' : size === 'lg' ? 'size-11 text-[15px]' : 'size-9 text-[12.5px]',
        toneFor(id),
      )}
    >
      {initials(name)}
    </span>
  )
}

/** Marks every place the query appears (letters ignore case, a phone matches on digits). */
export function Highlight({ text, query, digits = false }: { text: string; query: string; digits?: boolean }) {
  const q = query.trim()
  if (!q) return <>{text}</>
  if (digits) {
    const d = q.replace(/\D/g, '')
    if (d.length < 3) return <Highlight text={text} query={q} />
    // Map digit positions back to the original string so "70 123" lights up in "+961 70 123 456".
    const positions: number[] = []
    for (let i = 0; i < text.length; i++) if (/\d/.test(text[i])) positions.push(i)
    const onlyDigits = positions.map((i) => text[i]).join('')
    const at = onlyDigits.indexOf(d)
    if (at < 0) return <Highlight text={text} query={q} />
    const start = positions[at]
    const end = positions[at + d.length - 1] + 1
    return <>{text.slice(0, start)}<mark className="cc-mark">{text.slice(start, end)}</mark>{text.slice(end)}</>
  }
  const lower = text.toLowerCase()
  const needle = q.toLowerCase()
  const out: ReactNode[] = []
  let from = 0
  let i = lower.indexOf(needle)
  while (i >= 0 && needle.length > 0) {
    if (i > from) out.push(text.slice(from, i))
    out.push(<mark key={i} className="cc-mark">{text.slice(i, i + needle.length)}</mark>)
    from = i + needle.length
    i = lower.indexOf(needle, from)
  }
  out.push(text.slice(from))
  return <>{out}</>
}

function StatusPill({ status }: { status?: string | null }) {
  const s = status ? STATUS_LABEL[status] : undefined
  if (!s) return null
  return <span className={cn('inline-flex h-5 items-center rounded-full border px-2 text-[10.5px] font-semibold', s.tone)}>{s.label}</span>
}

export function CodeChip({ code }: { code?: string | null }) {
  if (!code) return null
  return (
    <span className="inline-flex h-5 shrink-0 items-center rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-1.5 font-[var(--font-mono)] text-[11px] font-semibold tabular-nums text-[var(--color-text-secondary)]">
      {code}
    </span>
  )
}

/**
 * The SKY CARGO customer picker: one fast, ranked search over name, customer code and phone,
 * used by every screen that picks a customer. It never shows money.
 */
export function CustomerCombobox({
  value,
  onChange,
  label,
  placeholder = 'Search by name, code or phone…',
  activeOnly = true,
  disabled,
  autoFocus,
  compact,
  required,
  error,
  selectedExtra,
  className,
  'data-testid': testId,
}: CustomerComboboxProps) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const inputId = useId()
  const debounced = useDebouncedValue(text, 160)
  const query = useCustomerLookup(debounced, { activeOnly, limit: 12, enabled: open && !value && !disabled })
  const rows = useMemo(() => query.data?.data ?? [], [query.data])
  const settling = text.trim() !== debounced.trim() || query.isFetching
  const firstLoad = query.isPending && query.fetchStatus !== 'idle'

  useEffect(() => { setActive(0) }, [debounced])

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => { if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const choose = (row: CustomerLookupRow) => {
    onChange(pickFromRow(row))
    setText('')
    setOpen(false)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) { setOpen(true); return }
      if (rows.length) setActive((i) => (i + 1) % rows.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (rows.length) setActive((i) => (i - 1 + rows.length) % rows.length)
    } else if (e.key === 'Home' && open && rows.length) {
      e.preventDefault(); setActive(0)
    } else if (e.key === 'End' && open && rows.length) {
      e.preventDefault(); setActive(rows.length - 1)
    } else if (e.key === 'Enter') {
      if (open && rows[active] && !settling) { e.preventDefault(); choose(rows[active]) }
      else if (open) e.preventDefault()
    } else if (e.key === 'Escape') {
      if (open) { e.preventDefault(); e.stopPropagation(); setOpen(false) }
      else if (text) { e.preventDefault(); e.stopPropagation(); setText('') }
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  }

  if (value) {
    return (
      <div className={cn('flex flex-col gap-1.5', className)} data-testid={testId}>
        {label ? <span className="text-[12px] font-semibold text-[var(--color-text-secondary)]">{label}</span> : null}
        <div
          className={cn(
            'cc-selected flex items-center gap-3 rounded-[var(--radius-md)] border border-[var(--accent-ops-border)] bg-[var(--accent-ops-bg)]',
            compact ? 'px-2 py-1.5' : 'px-3 py-2.5',
          )}
          aria-label={`Selected customer ${value.name}`}
        >
          <CustomerAvatar id={value.id} name={value.name} size={compact ? 'sm' : 'md'} />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className={cn('truncate font-semibold text-[var(--color-text-primary)]', compact ? 'text-[12.5px]' : 'text-[13.5px]')}>{value.name}</span>
              <CodeChip code={value.code} />
              <StatusPill status={value.status} />
            </div>
            {!compact && (value.phone || value.area) ? (
              <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[var(--color-text-secondary)]">
                {value.phone ? <span className="inline-flex items-center gap-1 tabular-nums"><Phone className="size-3" aria-hidden />{value.phone}</span> : null}
                {value.area ? <span className="inline-flex items-center gap-1"><MapPin className="size-3" aria-hidden />{value.area}</span> : null}
              </div>
            ) : null}
            {selectedExtra && !compact ? <div className="mt-1">{selectedExtra}</div> : null}
          </div>
          {!disabled ? (
            <button
              type="button"
              className="shrink-0 rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-semibold text-[var(--color-brand-link)] transition-colors hover:bg-[var(--color-surface)] focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)]"
              onClick={() => { onChange(null); setText(''); setOpen(true); window.setTimeout(() => inputRef.current?.focus(), 0) }}
            >
              Change
            </button>
          ) : null}
        </div>
      </div>
    )
  }

  const showList = open && !disabled
  const activeId = showList && rows[active] ? `${listId}-opt-${active}` : undefined

  return (
    <div ref={rootRef} className={cn('relative flex flex-col gap-1.5', className)} data-testid={testId}>
      {label ? (
        <label htmlFor={inputId} className="text-[12px] font-semibold text-[var(--color-text-secondary)]">
          {label}{required ? <span className="text-[var(--color-danger-text)]"> *</span> : null}
        </label>
      ) : null}
      <div className="group relative">
        <Search
          aria-hidden
          strokeWidth={2.25}
          className={cn('pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 transition-colors', open ? 'text-[var(--accent-ops-fg)]' : 'text-[var(--color-text-faint)]')}
        />
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={activeId}
          aria-invalid={error ? true : undefined}
          autoFocus={autoFocus}
          disabled={disabled}
          value={text}
          placeholder={placeholder}
          onChange={(e) => { setText(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className={cn(
            'w-full rounded-[var(--radius-md)] border bg-[var(--color-surface)] pr-9 pl-9 text-[13px] text-[var(--color-text-primary)] shadow-[var(--shadow-inset)]',
            'placeholder:text-[var(--color-text-faint)] transition-[border-color,box-shadow] duration-[var(--motion-base)] ease-[var(--ease-out)]',
            'hover:border-[var(--color-border-strong)] focus:border-[var(--color-brand-primary)] focus:shadow-[var(--shadow-focus)] focus:outline-none',
            'disabled:cursor-not-allowed disabled:opacity-60',
            compact ? 'h-8' : 'h-[var(--control-height)]',
            error ? 'border-[var(--color-danger-border)]' : 'border-[var(--color-border)]',
          )}
        />
        {settling && open ? (
          <Loader2 aria-hidden className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-[var(--color-text-faint)]" />
        ) : text ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => { setText(''); inputRef.current?.focus() }}
            className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>
      {error ? <span className="text-[12px] text-[var(--color-danger-text)]">{error}</span> : null}

      {showList ? (
        <div
          className={cn(
            'dropdown-enter absolute top-full right-0 left-0 z-40 mt-1 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-lg)]',
            compact && 'min-w-[300px]',
          )}
        >
          <div className="flex items-center justify-between border-b border-[var(--color-border-subtle,var(--color-border))] px-3 py-1.5 text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">
            <span>{debounced.trim() ? 'Best matches' : 'Recent customers'}</span>
            <span className="hidden normal-case tracking-normal sm:inline"><kbd className="cc-kbd">↑</kbd><kbd className="cc-kbd">↓</kbd> move · <kbd className="cc-kbd">Enter</kbd> choose · <kbd className="cc-kbd">Esc</kbd> close</span>
          </div>
          {query.isError ? (
            <div role="alert" className="flex items-center gap-2 px-3 py-4 text-[13px] text-[var(--color-danger-text)]">
              <AlertTriangle className="size-4 shrink-0" aria-hidden />
              <span className="flex-1">Customers could not be loaded.</span>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => query.refetch()}
                className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-semibold text-[var(--color-brand-link)] hover:bg-[var(--color-surface-muted)]"
              >
                <RotateCw className="size-3.5" aria-hidden /> Try again
              </button>
            </div>
          ) : firstLoad || (settling && rows.length === 0) ? (
            <ul aria-busy className="py-1" aria-label="Loading customers">
              {[0, 1, 2].map((i) => (
                <li key={i} className="flex items-center gap-3 px-3 py-2.5">
                  <span className="skeleton-pulse size-9 rounded-full" />
                  <span className="flex flex-1 flex-col gap-1.5">
                    <span className="skeleton-pulse h-3 w-2/5 rounded" />
                    <span className="skeleton-pulse h-2.5 w-3/5 rounded" />
                  </span>
                </li>
              ))}
            </ul>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-1 px-4 py-6 text-center">
              <UserRoundSearch className="size-6 text-[var(--color-text-faint)]" aria-hidden />
              <span className="text-[13px] font-semibold text-[var(--color-text-primary)]">
                {debounced.trim() ? <>No customer matches “{debounced.trim()}”</> : 'No customers yet'}
              </span>
              <span className="text-[12px] text-[var(--color-text-muted)]">Try part of the name, the code (for example C-0042) or the last digits of the phone.</span>
            </div>
          ) : (
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label="Customers"
              className={cn('max-h-[min(360px,50vh)] overflow-y-auto overscroll-contain py-1 transition-opacity', settling && 'opacity-70')}
            >
              {rows.map((r, i) => (
                <li
                  key={r.id}
                  id={`${listId}-opt-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(r)}
                  className={cn(
                    'relative flex cursor-pointer items-center gap-3 px-3 py-2 transition-colors duration-100',
                    i === active ? 'bg-[var(--accent-ops-bg)]' : 'hover:bg-[var(--color-surface-muted)]',
                  )}
                >
                  {i === active ? <span aria-hidden className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-[var(--color-brand-primary)]" /> : null}
                  <CustomerAvatar id={r.id} name={r.name} />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-[13.5px] font-semibold text-[var(--color-text-primary)]"><Highlight text={r.name} query={debounced} /></span>
                      <CodeChip code={r.code} />
                      <StatusPill status={r.status} />
                    </div>
                    <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 text-[12px] text-[var(--color-text-secondary)]">
                      <span className="inline-flex items-center gap-1 tabular-nums"><Phone className="size-3" aria-hidden /><Highlight text={r.phone} query={debounced} digits /></span>
                      {r.secondaryPhone && /\d{3}/.test(debounced) && r.secondaryPhone.replace(/\D/g, '').includes(debounced.replace(/\D/g, '')) ? (
                        <span className="inline-flex items-center gap-1 tabular-nums"><Highlight text={r.secondaryPhone} query={debounced} digits /></span>
                      ) : null}
                      {r.area ? <span className="inline-flex min-w-0 items-center gap-1"><MapPin className="size-3 shrink-0" aria-hidden /><span className="truncate">{r.area}</span></span> : null}
                    </div>
                  </div>
                  <div className="hidden shrink-0 flex-col items-end gap-0.5 text-[11px] text-[var(--color-text-muted)] sm:flex">
                    {r.openOrders > 0 ? <span><b className="text-[var(--color-text-primary)] tabular-nums">{r.openOrders}</b> open {r.openOrders === 1 ? 'order' : 'orders'}</span> : null}
                    {r.goodsWaiting > 0 ? <span><b className="text-[var(--color-text-primary)] tabular-nums">{r.goodsWaiting}</b> waiting</span> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  )
}
