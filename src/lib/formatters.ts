const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
}

/** Display money from API decimal strings without float authority. */
export function formatMoney(amount: string | number | null | undefined, currencyCode = 'USD'): string {
  const symbol = CURRENCY_SYMBOLS[currencyCode]
  if (amount == null || amount === '') return symbol ? `${symbol}0.00` : `${currencyCode} 0.00`
  const raw = typeof amount === 'number' ? amount.toFixed(2) : amount
  const negative = raw.startsWith('-')
  const [whole, frac = '00'] = raw.replace('-', '').split('.')
  const formatted = Number(whole).toLocaleString('en-US')
  const decimals = frac.padEnd(2, '0').slice(0, 2)
  if (symbol) return `${negative ? '-' : ''}${symbol}${formatted}.${decimals}`
  return `${negative ? '-' : ''}${currencyCode} ${formatted}.${decimals}`
}

export function formatWeightKg(weight: string | number | null | undefined): string {
  if (weight == null || weight === '') return '0.000'
  const raw = typeof weight === 'number' ? weight.toFixed(3) : weight
  const [whole, frac = '000'] = raw.split('.')
  return `${Number(whole).toLocaleString('en-US')}.${frac.padEnd(3, '0').slice(0, 3)}`
}

/** Display weight with unit, or "Not measured" for null/zero. */
export function formatWeight(weight: string | number | null | undefined): string {
  if (weight == null || weight === '') return 'Not measured'
  const num = typeof weight === 'number' ? weight : Number(weight)
  if (!Number.isFinite(num) || num === 0) return 'Not measured'
  return `${formatWeightKg(weight)} kg`
}

const BUSINESS_TIME_ZONE = 'Asia/Beirut'

/** Dates shown to people are always DD/MM/YYYY. Date-only values are not shifted by time zone. */
export function formatDate(iso: string | Date | null | undefined): string {
  if (!iso) return '—'
  if (typeof iso === 'string') {
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T12:00:00(?:\.000)?Z$|T00:00:00(?:\.000)?Z$)/)
    if (m) return `${m[3]}/${m[2]}/${m[1]}`
  }
  const d = iso instanceof Date ? iso : new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const dd = String(d.getUTCDate()).padStart(2, '0')
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
  return `${dd}/${mm}/${d.getUTCFullYear()}`
}

/** DD/MM/YYYY HH:mm in the business time zone (24-hour clock). */
export function formatDateTime(iso: string | Date | null | undefined): string {
  if (!iso) return '—'
  const d = iso instanceof Date ? iso : new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BUSINESS_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`
}

/** Today's date for page headers, e.g. "Wednesday 14/10/2026". */
export function formatTodayLong(now = new Date()): string {
  const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: BUSINESS_TIME_ZONE, weekday: 'long' }).format(now)
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BUSINESS_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${weekday} ${get('day')}/${get('month')}/${get('year')}`
}

export function compareDecimalStrings(a: string, b: string): number {
  const normalize = (v: string) => v.replace(/[^\d.-]/g, '')
  const na = normalize(a)
  const nb = normalize(b)
  if (na === nb) return 0
  const [aWhole, aFrac = ''] = na.split('.')
  const [bWhole, bFrac = ''] = nb.split('.')
  const maxLen = Math.max(aFrac.length, bFrac.length)
  const aInt = BigInt(`${aWhole}${aFrac.padEnd(maxLen, '0')}`)
  const bInt = BigInt(`${bWhole}${bFrac.padEnd(maxLen, '0')}`)
  if (aInt < bInt) return -1
  if (aInt > bInt) return 1
  return 0
}

export function isPositiveDecimal(amount: string | null | undefined): boolean {
  if (!amount) return false
  return compareDecimalStrings(amount, '0') > 0
}
