/** Parse DD/MM/YYYY or partial; returns YYYY-MM-DD or null. */
export function parseBusinessDateInput(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const m = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (!m) return null
  const day = Number(m[1])
  const month = Number(m[2])
  const year = Number(m[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const check = new Date(`${iso}T12:00:00`)
  if (
    check.getFullYear() !== year ||
    check.getMonth() + 1 !== month ||
    check.getDate() !== day
  ) {
    return null
  }
  return iso
}

export function isoDateFromBusinessInput(raw: string): string | null {
  return parseBusinessDateInput(raw)
}

export function formatBusinessDateInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return ''
  return `${m[3]}/${m[2]}/${m[1]}`
}

export function formatBusinessDateDisplay(iso: string | null | undefined): string {
  return formatBusinessDateInput(iso) || '—'
}

/** Today as YYYY-MM-DD in local timezone (no UTC shift). */
export function isoDateFromApiTimestamp(ts: string): string {
  const m = ts.match(/^(\d{4}-\d{2}-\d{2})/)
  return m ? m[1] : todayIsoDateLocal()
}

export function toBusinessDateIsoPayload(isoDate: string): string {
  return `${isoDate}T12:00:00.000Z`
}

export function todayIsoDateLocal(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
