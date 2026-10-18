import { compareDecimalStrings } from './formatters'

/** Same rules as the server (server/src/utils/validation.ts): weights in kg, up to 3 decimals, never rounded. */
const PLAIN = /^\d+(\.\d{1,3})?$/
const WITH_THOUSANDS = /^\d{1,3}(,\d{3})+(\.\d{1,3})?$/
export const MAX_WEIGHT_KG = '1000000'

/** "8", "0.01", "12.345", "1,250.5" → "8.000", "0.010", "12.345", "1250.500". Null when it does not fit. */
export function parseWeightInput(raw: string | null | undefined): string | null {
  if (raw == null) return null
  const text = raw.trim()
  if (!text) return null
  if (!PLAIN.test(text) && !WITH_THOUSANDS.test(text)) return null
  const cleaned = text.replace(/,/g, '')
  const [whole, frac = ''] = cleaned.split('.')
  const normalized = `${whole}.${frac.padEnd(3, '0')}`
  if (compareDecimalStrings(normalized, '0') <= 0) return null
  if (compareDecimalStrings(normalized, MAX_WEIGHT_KG) > 0) return null
  return normalized
}

export function weightInputError(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return 'Enter the weight in kg.'
  if (parseWeightInput(raw) === null) return 'Use a weight in kg above zero with up to 3 decimals (e.g. 8, 0.01 or 12.345).'
  return null
}

/**
 * The goods value rule (same as the server): above zero, or exactly zero only with "No goods value".
 * Returns the clean value to send (undefined when "No goods value" is chosen) or an error message.
 */
export function goodsValueInput(raw: string | null | undefined, noGoodsValue: boolean): { value?: string; error?: string } {
  const text = (raw ?? '').trim()
  if (noGoodsValue) {
    if (text !== '' && !/^0+(\.0{1,2})?$/.test(text)) return { error: 'You chose "No goods value" but also entered a value. Clear the value or untick the box.' }
    return {}
  }
  if (text === '') return { error: 'Enter the goods value, or tick "No goods value" if there is none.' }
  if (text.startsWith('-')) return { error: 'The goods value cannot be negative.' }
  if (/^0+(\.0{1,2})?$/.test(text)) return { error: 'The goods value is 0. If there really is none, tick "No goods value"; otherwise enter the value.' }
  if (!/^\d+(\.\d{1,2})?$/.test(text) && !/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(text)) {
    return { error: 'Use a valid goods value, up to 2 decimals (e.g. 1200 or 1,250.50).' }
  }
  const cleaned = text.replace(/,/g, '')
  const [whole, frac = ''] = cleaned.split('.')
  return { value: `${whole}.${frac.padEnd(2, '0')}` }
}
