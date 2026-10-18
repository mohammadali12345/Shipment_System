import { AppError } from '../../../utils/errors.js'

export type DateParseResult =
  | { ok: true; date: Date; ambiguous?: false }
  | { ok: false; error: string; ambiguous?: boolean }

const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30)

function fromExcelSerial(n: number): Date | null {
  if (!Number.isFinite(n) || n < 1 || n > 1_000_000) return null
  const ms = EXCEL_EPOCH_MS + n * 86400 * 1000
  const d = new Date(ms)
  return Number.isNaN(d.getTime()) ? null : d
}

function parseIso(s: string): Date | null {
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
}

/** dd/mm/yyyy vs mm/dd/yyyy — ambiguous when both parts <= 12 */
export function parseDateValue(raw: string, options?: { preferDayFirst?: boolean }): DateParseResult {
  const t = raw.trim()
  if (!t) return { ok: false, error: 'Date is empty.' }

  const serial = Number(t)
  if (/^\d+(\.\d+)?$/.test(t) && serial > 20000 && serial < 80000) {
    const d = fromExcelSerial(serial)
    if (d) return { ok: true, date: d }
  }

  const iso = parseIso(t)
  if (/^\d{4}-\d{2}-\d{2}/.test(t) && iso) {
    return { ok: true, date: iso }
  }

  const slash = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(t)
  if (slash) {
    const a = Number(slash[1])
    const b = Number(slash[2])
    let y = Number(slash[3])
    if (y < 100) y += 2000
    if (a <= 12 && b <= 12 && a !== b) {
      return {
        ok: false,
        error: `Ambiguous date "${t}". Configure day-first (dd/mm) or month-first (mm/dd) in import options.`,
        ambiguous: true,
      }
    }
    const dayFirst = options?.preferDayFirst ?? (a > 12 || (b <= 12 && a > 12))
    const day = dayFirst ? a : b
    const month = dayFirst ? b : a
    if (month < 1 || month > 12 || day < 1 || day > 31) {
      return { ok: false, error: `Invalid date "${t}".` }
    }
    const d = new Date(Date.UTC(y, month - 1, day))
    if (d.getUTCMonth() !== month - 1) return { ok: false, error: `Invalid date "${t}".` }
    return { ok: true, date: d }
  }

  if (iso) return { ok: true, date: iso }
  return { ok: false, error: `Unrecognized date format: "${t}".` }
}

export function parseDateStrict(raw: string, preferDayFirst?: boolean): Date {
  const r = parseDateValue(raw, { preferDayFirst })
  if (!r.ok) {
    throw new AppError('IMPORT_INVALID_DATE', r.error, 400)
  }
  return r.date
}
