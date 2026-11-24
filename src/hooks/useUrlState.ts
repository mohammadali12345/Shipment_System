import { useCallback, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'

/**
 * List state (filters, search, tab, page, the record open in a drawer) kept in the URL instead of component memory.
 * So: Back returns to the same filtered list, a dashboard link can open a list already filtered, and a record can be
 * shared or opened directly (e.g. /turkey-receiving?receiving=<id>).
 *
 * Values equal to their default are left out of the URL. Changing any filter resets `page` unless `page` itself is
 * being set. Updates replace the history entry (typing in a search box does not flood Back).
 */
export function useUrlState<T extends Record<string, string>>(defaults: T, opts: { detailKeys?: Array<keyof T> } = {}) {
  const [params, setParams] = useSearchParams()

  const state = useMemo(() => {
    const out = { ...defaults }
    for (const key of Object.keys(defaults) as Array<keyof T>) {
      const v = params.get(key as string)
      if (v != null) out[key] = v as T[keyof T]
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

  // Several setters are often called in a row ("status = x", then "page = 1"). They are merged and written once,
  // against the live URL, so none of them is lost.
  const pending = useRef<{ patch: Partial<T>; push: boolean } | null>(null)
  const set = useCallback(
    (patch: Partial<T>, options: { push?: boolean } = {}) => {
      const first = pending.current == null
      const merged = { ...(pending.current?.patch ?? {}), ...patch } as Partial<T>
      // A filter change resets the page, unless this batch sets the page itself.
      // Opening or closing a record (detailKeys) keeps the page.
      const isFilterChange = Object.keys(patch).some((k) => k !== 'page' && !(opts.detailKeys ?? []).includes(k as keyof T))
      if (isFilterChange && 'page' in defaults && !('page' in patch) && !(pending.current && 'page' in pending.current.patch)) (merged as Record<string, string>).page = defaults.page as string
      pending.current = { patch: merged, push: Boolean(pending.current?.push || options.push) }
      if (!first) return
      queueMicrotask(() => {
        const batch = pending.current
        pending.current = null
        if (!batch) return
        const next = new URLSearchParams(window.location.search)
        for (const [key, value] of Object.entries(batch.patch)) {
          if (value == null || value === '' || value === defaults[key]) next.delete(key)
          else next.set(key, String(value))
        }
        setParams(next, { replace: !batch.push })
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setParams],
  )

  return [state, set] as const
}

/** One URL value (e.g. the record open in a drawer): `[value, setValue]`, '' when absent. */
export function useUrlParam(key: string) {
  const [params, setParams] = useSearchParams()
  const value = params.get(key) ?? ''
  const setValue = useCallback(
    (next: string | null, options: { push?: boolean } = {}) => {
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev)
          if (next) p.set(key, next)
          else p.delete(key)
          return p
        },
        { replace: !options.push },
      )
    },
    [key, setParams],
  )
  return [value, setValue] as const
}
