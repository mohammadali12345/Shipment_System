// Same rules as server/src/services/notifications/phone.ts (keep the two in step).
/**
 * Phone numbers are typed by hand ("03 123 456", "00961 3 123456", "+90 532 …"). WhatsApp needs one international
 * form: digits only, country code first, no "+" or leading zeros. Lebanon (961) is the default country.
 */
export type PhoneCountry = '961' | '90'

const LOCAL_LENGTHS: Record<PhoneCountry, number[]> = {
  // Lebanese mobiles: 03 xxx xxx (7 digits after the code with the 3), 70/71/76/78/79/81 xxx xxx (8 digits)
  '961': [7, 8],
  // Turkish mobiles: 5xx xxx xx xx (10 digits)
  '90': [10],
}

/** Returns the number as international digits (e.g. "9613123456"), or null when it cannot be a real phone number. */
export function toInternationalPhone(raw: string | null | undefined, defaultCountry: PhoneCountry = '961'): string | null {
  if (!raw) return null
  let digits = raw.replace(/[^\d+]/g, '')
  if (!digits) return null
  let international = false
  if (digits.startsWith('+')) {
    international = true
    digits = digits.slice(1)
  } else if (digits.startsWith('00')) {
    international = true
    digits = digits.slice(2)
  }
  digits = digits.replace(/\D/g, '')
  if (!digits) return null

  if (!international) {
    // Already written with a known country code?
    for (const cc of Object.keys(LOCAL_LENGTHS) as PhoneCountry[]) {
      const rest = digits.slice(cc.length)
      if (digits.startsWith(cc) && LOCAL_LENGTHS[cc].includes(rest.replace(/^0/, '').length)) {
        international = true
        break
      }
    }
  }

  if (!international) {
    const local = digits.replace(/^0+/, '')
    const country: PhoneCountry = defaultCountry === '961' && local.length === 10 && local.startsWith('5') ? '90' : defaultCountry
    if (!LOCAL_LENGTHS[country].includes(local.length)) return null
    return country + local
  }

  // "+961 (0)3 …" style: drop a trunk zero written after the country code.
  for (const cc of Object.keys(LOCAL_LENGTHS) as PhoneCountry[]) {
    if (digits.startsWith(cc + '0')) {
      const rest = digits.slice(cc.length + 1)
      if (LOCAL_LENGTHS[cc].includes(rest.length)) return cc + rest
    }
  }
  if (digits.length < 8 || digits.length > 15) return null
  return digits
}
