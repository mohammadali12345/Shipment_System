import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, CornerDownLeft, Search, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Briefcase, ClipboardList, Package, PackageOpen, PlaneTakeoff, Store, Truck, Users } from 'lucide-react'
import { searchApi, type SearchGroup } from '../../api/search'
import { useAuth } from '../../app/providers/AuthProvider'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { cn } from '../../lib/cn'
import { useFocusTrap } from '../../lib/useFocusTrap'
import { quickActionsFor, type QuickAction } from '../../lib/quickActions'

interface PaletteContextValue {
  openPalette: () => void
}
const PaletteContext = createContext<PaletteContextValue>({ openPalette: () => {} })
export const useCommandPalette = () => useContext(PaletteContext)

const GROUP_ICON: Record<string, LucideIcon> = {
  customers: Users, shipments: Package, loads: PlaneTakeoff, drivers: Truck, merchants: Store,
  orders: ClipboardList, receivings: PackageOpen,
}

type Row =
  | { kind: 'action'; key: string; action: QuickAction }
  | { kind: 'hit'; key: string; groupType: string; title: string; subtitle: string; to: string }

/**
 * One box to find anything and start common jobs. Open it with Ctrl+K (or the search button).
 * It only offers jobs and records the signed-in person is allowed to open.
 */
export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const openPalette = useCallback(() => setOpen(true), [])
  const value = useMemo(() => ({ openPalette }), [openPalette])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <PaletteContext.Provider value={value}>
      {children}
      {open ? <Palette onClose={() => setOpen(false)} /> : null}
    </PaletteContext.Provider>
  )
}

function Palette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const { can, role } = useAuth()
  const trapRef = useFocusTrap(true)
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [pick, setPick] = useState<QuickAction | null>(null)
  const debounced = useDebouncedValue(query.trim(), 180)

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    inputRef.current?.focus()
    return () => { document.body.style.overflow = prev }
  }, [])

  const searchable = role !== 'DRIVER'
  const searchQuery = useQuery({
    queryKey: ['search', debounced],
    queryFn: ({ signal }) => searchApi.search(debounced, signal),
    enabled: searchable && debounced.length >= 2,
    staleTime: 15_000,
  })

  const actions = useMemo(() => quickActionsFor(can), [can])
  const rows: Row[] = useMemo(() => {
    const list: Row[] = []
    const q = query.trim().toLowerCase()
    const groups: SearchGroup[] = searchQuery.data?.groups ?? []
    const wantedType = pick?.pick === 'customer' ? 'customers' : pick?.pick === 'merchant' ? 'merchants' : null
    if (!pick) {
      for (const a of actions) {
        if (!q || a.label.toLowerCase().includes(q) || a.hint.toLowerCase().includes(q)) list.push({ kind: 'action', key: `a-${a.id}`, action: a })
      }
    }
    for (const g of groups) {
      if (wantedType && g.type !== wantedType) continue
      for (const h of g.items) list.push({ kind: 'hit', key: `h-${g.type}-${h.id}`, groupType: g.type, title: h.title, subtitle: h.subtitle, to: h.to })
    }
    return list
  }, [actions, pick, query, searchQuery.data])

  useEffect(() => setActive(0), [query, pick])

  const choose = (row: Row) => {
    if (row.kind === 'action') {
      if (row.action.pick) {
        setPick(row.action)
        setQuery('')
        inputRef.current?.focus()
        return
      }
      onClose()
      navigate(row.action.to, row.action.intent ? { state: { quick: row.action.intent } } : undefined)
      return
    }
    onClose()
    navigate(row.to, pick?.intent ? { state: { quick: pick.intent } } : undefined)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(rows.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)) }
    else if (e.key === 'Enter') { const row = rows[active]; if (row) { e.preventDefault(); choose(row) } }
    else if (e.key === 'Escape') { e.preventDefault(); if (pick) setPick(null); else onClose() }
    else if (e.key === 'Backspace' && !query && pick) setPick(null)
  }

  useEffect(() => {
    document.getElementById(`palette-row-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const showEmptySearch = !pick && query.trim().length >= 2 && !searchQuery.isFetching && rows.length === 0
  const showPickHint = pick && query.trim().length < 2

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center p-3 pt-[10vh] sm:p-6 sm:pt-[12vh]" role="presentation">
      <button type="button" aria-label="Close search" className="backdrop-enter absolute inset-0 bg-[rgba(7,13,31,0.55)] backdrop-blur-[2px]" onClick={onClose} />
      <div
        ref={trapRef as React.RefObject<HTMLDivElement>}
        role="dialog"
        aria-modal="true"
        aria-label="Search and quick actions"
        onKeyDown={onKeyDown}
        className="modal-enter relative flex max-h-[min(70vh,560px)] w-full max-w-xl flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-dropdown)]"
      >
        <div className="flex items-center gap-2 border-b border-[var(--color-border-soft)] px-3.5 py-3">
          <Search className="size-4 shrink-0 text-[var(--color-text-faint)]" aria-hidden />
          {pick ? (
            <span className="shrink-0 rounded-[var(--radius-sm)] bg-[var(--color-info-bg)] px-2 py-0.5 text-[11.5px] font-bold text-[var(--color-info-text)]">{pick.label}</span>
          ) : null}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={pick ? `Type the ${pick.pick} name…` : searchable ? 'Search customers, shipments, loads… or choose a job' : 'Choose a job'}
            className="min-w-0 flex-1 bg-transparent text-[14px] text-[var(--color-text-primary)] outline-none placeholder:text-[var(--color-text-faint)]"
            aria-controls="palette-results"
            aria-activedescendant={rows[active] ? `palette-row-${active}` : undefined}
            autoComplete="off"
          />
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-[var(--radius-sm)] p-1 text-[var(--color-text-faint)] hover:bg-[var(--color-surface-muted)]">
            <X className="size-4" />
          </button>
        </div>

        <ul id="palette-results" role="listbox" className="scrollbar-thin flex-1 overflow-y-auto py-1.5">
          {showPickHint ? <li className="px-4 py-6 text-center text-[13px] text-[var(--color-text-muted)]">Type at least 2 letters of the name.</li> : null}
          {showEmptySearch ? <li className="px-4 py-6 text-center text-[13px] text-[var(--color-text-muted)]">Nothing found for “{query.trim()}”.</li> : null}
          {searchQuery.isFetching && rows.length === 0 && debounced.length >= 2 ? <li className="px-4 py-6 text-center text-[13px] text-[var(--color-text-muted)]">Searching…</li> : null}
          {rows.map((row, i) => {
            const Icon: LucideIcon = row.kind === 'action' ? row.action.icon : (GROUP_ICON[row.groupType] ?? Briefcase)
            const prev = rows[i - 1]
            const heading = row.kind === 'action' ? 'Jobs' : (searchQuery.data?.groups.find((g) => g.type === row.groupType)?.label ?? '')
            const showHeading = !prev || (prev.kind !== row.kind) || (row.kind === 'hit' && prev.kind === 'hit' && prev.groupType !== row.groupType)
            return (
              <li key={row.key} role="presentation">
                {showHeading ? <p className="px-4 pt-2 pb-1 text-[10.5px] font-bold tracking-[0.08em] text-[var(--color-text-faint)] uppercase">{heading}</p> : null}
                <button
                  id={`palette-row-${i}`}
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => setActive(i)}
                  onClick={() => choose(row)}
                  className={cn('flex w-full items-center gap-3 px-4 py-2 text-left', i === active ? 'bg-[var(--color-info-bg)]' : 'hover:bg-[var(--color-surface-muted)]')}
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-surface-muted)] text-[var(--color-text-secondary)]">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-semibold text-[var(--color-text-primary)]">{row.kind === 'action' ? row.action.label : row.title}</span>
                    <span className="block truncate text-[12px] text-[var(--color-text-muted)]">{row.kind === 'action' ? row.action.hint : row.subtitle}</span>
                  </span>
                  {i === active ? <ArrowRight className="size-4 shrink-0 text-[var(--color-brand-link)]" aria-hidden /> : null}
                </button>
              </li>
            )
          })}
        </ul>

        <div className="hidden items-center gap-3 border-t border-[var(--color-border-soft)] bg-[var(--color-surface-header)] px-4 py-2 text-[11px] text-[var(--color-text-muted)] sm:flex">
          <span>↑ ↓ to move</span>
          <span className="inline-flex items-center gap-1"><CornerDownLeft className="size-3" aria-hidden /> to open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
