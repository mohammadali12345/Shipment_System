import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { AlertTriangle, Loader2, MapPin, Phone, RotateCw, Search, UserRoundSearch, X } from 'lucide-react'
import type { CustomerLookupRow } from '../../api/customers'
import type { CustomerStatus } from '../../api/types'
import { useCustomerLookup } from '../../hooks/queries/useCustomers'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { cn } from '../../lib/cn'
import { foldText, foldWithPositions, hasArabic } from '../../lib/searchText'

/** What a screen keeps about the chosen customer. Only `id` and `name` are required. */
export interface CustomerPick {
  id: string
  name: string
  code?: string | null
  phone?: string | null
  area?: string | null
  address?: string | null
  status?: CustomerStatus | string | null
}

export const pickFromRow = (r: CustomerLookupRow): CustomerPick => ({ id: r.id, name: r.name, code: r.code, phone: r.phone, area: r.area, address: r.address, status: r.status })

/** Area and address on one line, without saying the same place twice. */
const placeOf = (c: { area?: string | null; address?: string | null }) =>
  c.area && c.address && !foldText(c.address).includes(foldText(c.area)) ? `${c.area} · ${c.address}` : c.address || c.area || null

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
  // Two Arabic letters side by side join into a word, so an Arabic name shows one.
  if (hasArabic(name)) return parts[0]?.[0] ?? '?'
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

/** Marks what matched: letters ignore case and Arabic spelling, a phone matches on its digits. */
export function Highlight({ text, query, digits = false }: { text: string; query: string; digits?: boolean }) {
  const q = foldText(query)
  if (!q) return <>{text}</>
  const { folded, at } = foldWithPositions(text)
  const spans: [number, number][] = []
  const typed = q.replace(/\D/g, '')
  if (digits && typed.length >= 3) {
    // Map digit positions back to the original string so "70 123" lights up in "+961 70 123 456".
    const positions = [...folded].flatMap((ch, i) => (/\d/.test(ch) ? [at[i]] : []))
    const all = [...folded].filter((ch) => /\d/.test(ch)).join('')
    const bare = typed.replace(/^0+/, '')
    const form = [typed, bare, bare.replace(/^9610*/, '')].find((f) => f.length >= 3 && all.includes(f))
    if (form) { const i = all.indexOf(form); spans.push([positions[i], positions[i + form.length - 1] + 1]) }
  }
  if (spans.length === 0) {
    for (const needle of folded.includes(q) ? [q] : q.split(' ')) {
      for (let i = folded.indexOf(needle); i >= 0; i = folded.indexOf(needle, i + needle.length)) {
        let [from, to] = [at[i], at[i + needle.length - 1] + 1]
        // Arabic letters join, so the whole word is marked instead of cutting it in two.
        if (hasArabic(text)) {
          while (from > 0 && !/\s/.test(text[from - 1])) from--
          while (to < text.length && !/\s/.test(text[to])) to++
        }
        spans.push([from, to])
      }
    }
  }
  const out: ReactNode[] = []
  let done = 0
  for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
    if (from < done) continue
    if (from > done) out.push(text.slice(done, from))
    out.push(<mark key={from} className="cc-mark">{text.slice(from, to)}</mark>)
    done = to
  }
  out.push(text.slice(done))
  return <>{out}</>
}

/** The typed digits are in this phone (Arabic digits and a leading 0 included). */
function phoneHas(phone: string, query: string) {
  const d = foldText(query).replace(/\D/g, '').replace(/^0+/, '')
  return d.length >= 3 && foldText(phone).replace(/\D/g, '').includes(d)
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
  /** Names that appear more than once in the results: those rows say so, and show what tells them apart. */
  const sameName = useMemo(() => {
    const seen = new Set<string>(), twice = new Set<string>()
    for (const r of rows) { const n = foldText(r.name); if (seen.has(n)) twice.add(n); seen.add(n) }
    return twice
  }, [rows])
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
              <span dir="auto" title={value.name} className={cn('truncate font-semibold text-[var(--color-text-primary)]', compact ? 'text-[12.5px]' : 'text-[13.5px]')}>{value.name}</span>
              <CodeChip code={value.code} />
              <StatusPill status={value.status} />
            </div>
            {!compact && (value.phone || placeOf(value)) ? (
              <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[var(--color-text-secondary)]">
                {value.phone ? <span className="inline-flex items-center gap-1 tabular-nums"><Phone className="size-3" aria-hidden /><bdi dir="ltr">{value.phone}</bdi></span> : null}
                {placeOf(value) ? <span className="inline-flex min-w-0 items-center gap-1"><MapPin className="size-3 shrink-0" aria-hidden /><bdi className="truncate">{placeOf(value)}</bdi></span> : null}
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
          dir="auto"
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
                      <span dir="auto" title={r.name} className="truncate text-[13.5px] font-semibold text-[var(--color-text-primary)]"><Highlight text={r.name} query={debounced} /></span>
                      <CodeChip code={r.code} />
                      <StatusPill status={r.status} />
                      {sameName.has(foldText(r.name)) ? <span className="inline-flex h-5 shrink-0 items-center rounded-full border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-2 text-[10.5px] font-semibold text-[var(--color-warning-text)]">Same name</span> : null}
                    </div>
                    <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 text-[12px] text-[var(--color-text-secondary)]">
                      <span className="inline-flex items-center gap-1 tabular-nums"><Phone className="size-3" aria-hidden /><bdi dir="ltr"><Highlight text={r.phone} query={debounced} digits /></bdi></span>
                      {r.secondaryPhone && (sameName.has(foldText(r.name)) || phoneHas(r.secondaryPhone, debounced)) ? (
                        <bdi dir="ltr" className="tabular-nums"><Highlight text={r.secondaryPhone} query={debounced} digits /></bdi>
                      ) : null}
                      <span className="inline-flex min-w-0 items-center gap-1"><MapPin className="size-3 shrink-0" aria-hidden /><bdi className="truncate">{placeOf(r) ?? 'No address'}</bdi></span>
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
