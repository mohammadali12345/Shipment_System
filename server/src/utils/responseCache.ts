/**
 * A very small, short-lived cache for read-only summary screens (Home, alerts), used on a far or slow database.
 *
 *  - An entry lives for a few seconds only (DASHBOARD_CACHE_SECONDS; 0 = off, which is the default except on staging
 *    and production).
 *  - Two requests asking for the same thing at the same moment share one calculation.
 *  - Any change made through the API (a POST, PATCH or DELETE that succeeded) empties the cache at once, so the person
 *    who just saved something always sees it. Only changes made by somebody else can take a few seconds to show.
 */
interface Entry {
  at: number
  value?: unknown
  pending?: Promise<unknown>
}

const store = new Map<string, Entry>()

export async function cachedSummary<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  if (ttlSeconds <= 0) return load()
  const now = Date.now()
  const hit = store.get(key)
  if (hit?.pending) return hit.pending as Promise<T>
  if (hit && 'value' in hit && now - hit.at < ttlSeconds * 1000) return hit.value as T
  const pending = load()
    .then((value) => {
      // Only keep it if nobody emptied the cache while it was being worked out.
      if (store.get(key)?.pending === pending) store.set(key, { at: Date.now(), value })
      return value
    })
    .catch((err) => {
      if (store.get(key)?.pending === pending) store.delete(key)
      throw err
    })
  store.set(key, { at: now, pending })
  return pending
}

export function clearSummaryCache(): void {
  store.clear()
}

let currencyCodes: { at: number; map: Map<string, string> } | null = null

/** Currency id -> code. The list almost never changes, so it is read once a minute, not once per screen section. */
export async function currencyCodeMap(prisma: { currency: { findMany: (args?: never) => Promise<Array<{ id: string; code: string }>> } }): Promise<Map<string, string>> {
  if (currencyCodes && Date.now() - currencyCodes.at < 60_000) return currencyCodes.map
  const rows = await prisma.currency.findMany()
  currencyCodes = { at: Date.now(), map: new Map(rows.map((c) => [c.id, c.code])) }
  return currencyCodes.map
}
