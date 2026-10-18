/**
 * Exact decimal arithmetic on strings (no floating point), for the few places a screen adds up weights or previews a
 * charge. The server stays the authority; these only make the figure on the screen identical to what it will compute.
 */

function split(value: string): { negative: boolean; whole: string; frac: string } {
  const text = value.trim()
  const negative = text.startsWith('-')
  const [whole, frac = ''] = text.replace(/^[-+]/, '').split('.')
  return { negative, whole: whole || '0', frac }
}

/** Scaled integer: "8.46" with scale 3 → 8460n. Digits beyond the scale are cut (inputs are already validated). */
function toScaled(value: string, scale: number): bigint {
  const { negative, whole, frac } = split(value)
  const n = BigInt(`${whole}${frac.padEnd(scale, '0').slice(0, scale)}`)
  return negative ? -n : n
}

function fromScaled(n: bigint, scale: number, decimals: number): string {
  const negative = n < 0n
  const digits = (negative ? -n : n).toString().padStart(scale + 1, '0')
  const whole = digits.slice(0, digits.length - scale)
  const frac = digits.slice(digits.length - scale).padEnd(decimals, '0').slice(0, decimals)
  return `${negative ? '-' : ''}${whole}${decimals > 0 ? `.${frac}` : ''}`
}

/** Adds weights (kg) exactly, with 3 decimals. Values that are not numbers count as 0. */
export function sumWeightsKg(values: Array<string | number | null | undefined>): string {
  let total = 0n
  for (const v of values) {
    const text = v == null ? '' : String(v)
    if (!/^-?\d+(\.\d+)?$/.test(text.trim())) continue
    total += toScaled(text, 3)
  }
  return fromScaled(total, 3, 3)
}

/**
 * weight (kg) × rate per kg, rounded half up to 2 decimals, exactly as the server does it.
 * Returns null when either input is not a valid number.
 */
export function multiplyMoney(weightKg: string, ratePerKg: string): string | null {
  if (!/^\d+(\.\d+)?$/.test(weightKg.trim()) || !/^\d+(\.\d+)?$/.test(ratePerKg.trim())) return null
  const w = toScaled(weightKg, 3) // scale 3
  const r = toScaled(ratePerKg, 4) // scale 4
  const product = w * r // scale 7
  const unit = 10n ** 5n // down to scale 2
  const rounded = (product + unit / 2n) / unit
  return fromScaled(rounded, 2, 2)
}

/** a + b for money strings, exact, 2 decimals. */
export function addAmounts(a: string, b: string): string {
  return fromScaled(toScaled(a, 2) + toScaled(b, 2), 2, 2)
}

/** a − b for money strings, exact, 2 decimals. */
export function subtractAmounts(a: string, b: string): string {
  return fromScaled(toScaled(a, 2) - toScaled(b, 2), 2, 2)
}
