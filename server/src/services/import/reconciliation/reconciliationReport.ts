import { money, d } from '../../../utils/decimal.js'
import type { ImportReconciliationSummary } from '../importTypes.js'

export function buildReconciliationSummary(
  source: Record<string, string | number>,
  database: Record<string, string | number>,
): ImportReconciliationSummary {
  const difference: Record<string, string | number> = {}
  const keys = new Set([...Object.keys(source), ...Object.keys(database)])
  for (const key of keys) {
    const s = source[key]
    const db = database[key]
    if (typeof s === 'number' && typeof db === 'number') {
      difference[key] = db - s
    } else if (key.toLowerCase().includes('balance') || key.toLowerCase().includes('usd') || key.toLowerCase().includes('amount')) {
      const sd = d(String(s ?? '0'))
      const dd = d(String(db ?? '0'))
      difference[key] = money(dd.minus(sd)).toFixed(2)
    } else {
      difference[key] = String(db ?? '') === String(s ?? '') ? 'OK' : `source=${s} db=${db}`
    }
  }
  return { source, database, difference }
}
