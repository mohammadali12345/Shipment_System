import { d, money } from '../../../utils/decimal.js'
import { AppError } from '../../../utils/errors.js'

const CURRENCY_SYMBOLS = ['$', '€', '£', 'USD', 'LBP', 'TRY', 'TL', '₺']

export function parseMoneyValue(raw: string | undefined): ReturnType<typeof money> | null {
  if (raw == null) return null
  let t = raw.trim()
  if (!t) return null
  if (/e/i.test(t)) {
    throw new AppError('IMPORT_INVALID_AMOUNT', `Scientific notation not allowed: "${raw}".`, 400)
  }
  for (const sym of CURRENCY_SYMBOLS) {
    const escaped = sym.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    t = t.replace(new RegExp(escaped, 'gi'), '')
  }
  t = t.replace(/\s/g, '').replace(/,/g, '')
  if (!/^-?\d+(\.\d+)?$/.test(t)) {
    throw new AppError('IMPORT_INVALID_AMOUNT', `Invalid amount: "${raw}".`, 400)
  }
  return money(d(t))
}

export function parseCurrencyCode(raw: string | undefined): 'USD' | 'LBP' | 'TRY' | null {
  const t = raw?.trim().toUpperCase()
  if (!t) return null
  if (t === 'USD' || t === '$' || t.includes('DOLLAR')) return 'USD'
  if (t === 'LBP' || t.includes('LIRA') && t.includes('LEB')) return 'LBP'
  if (t === 'TRY' || t === 'TL' || t.includes('LIRA') && !t.includes('LEB')) return 'TRY'
  if (['USD', 'LBP', 'TRY'].includes(t)) return t as 'USD' | 'LBP' | 'TRY'
  return null
}
