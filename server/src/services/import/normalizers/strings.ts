export function trimOrUndefined(value: string | undefined): string | undefined {
  if (value == null) return undefined
  const t = value.trim()
  return t.length ? t : undefined
}

export function trimPreserveEmpty(value: string | undefined): string {
  return (value ?? '').trim()
}

export function normalizeCustomerCode(raw: string | undefined): string | undefined {
  const t = trimOrUndefined(raw)
  if (!t) return undefined
  const upper = t.toUpperCase()
  if (/^C-?\d+$/.test(upper.replace(/\s/g, ''))) {
    const num = upper.replace(/^C-?/, '')
    return `C-${num.padStart(3, '0')}`
  }
  return upper.startsWith('C-') ? upper : t
}

export function normalizeMerchantCode(raw: string | undefined): string | undefined {
  const t = trimOrUndefined(raw)
  if (!t) return undefined
  const upper = t.toUpperCase()
  if (/^M-?\d+$/.test(upper.replace(/\s/g, ''))) {
    const num = upper.replace(/^M-?/, '')
    return `M-${num.padStart(3, '0')}`
  }
  return upper.startsWith('M-') ? upper : t
}

export function normalizePhone(raw: string | undefined): string | undefined {
  const t = trimOrUndefined(raw)
  if (!t) return undefined
  const digits = t.replace(/[^\d+]/g, '')
  return digits.length >= 6 ? digits : undefined
}

export function normalizeStatus(raw: string | undefined): 'ACTIVE' | 'INACTIVE' | undefined {
  const t = trimOrUndefined(raw)?.toLowerCase()
  if (!t) return undefined
  if (['active', 'yes', '1', 'enabled'].includes(t)) return 'ACTIVE'
  if (['inactive', 'no', '0', 'disabled'].includes(t)) return 'INACTIVE'
  return undefined
}

export function normalizeShipmentMethod(raw: string | undefined): 'AIR' | 'SEA' | 'LAND' | undefined {
  const t = trimOrUndefined(raw)?.toUpperCase()
  if (!t) return undefined
  if (t === 'AIR' || t.startsWith('AIR')) return 'AIR'
  if (t === 'SEA' || t.startsWith('SEA')) return 'SEA'
  if (t === 'LAND' || t.startsWith('LAND') || t === 'ROAD' || t === 'TRUCK') return 'LAND'
  return undefined
}

export function normalizeMerchantType(raw: string | undefined): 'MERCHANT' | 'SUPPLIER' | 'TRADER' | undefined {
  const t = trimOrUndefined(raw)?.toUpperCase()
  if (!t) return undefined
  if (t.includes('SUPPLIER')) return 'SUPPLIER'
  if (t.includes('TRADER')) return 'TRADER'
  if (t.includes('MERCHANT')) return 'MERCHANT'
  return undefined
}
