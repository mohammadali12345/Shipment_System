import { Decimal } from 'decimal.js'

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

export function serialize<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, replacer)) as T
}

function replacer(_key: string, value: unknown): JsonValue {
  if (Decimal.isDecimal(value)) return value.toString()
  if (typeof value === 'bigint') return value.toString()
  if (value instanceof Date) return value.toISOString()
  if (value && typeof value === 'object' && 'toFixed' in value && typeof (value as { toFixed: (n: number) => string }).toFixed === 'function') {
    return (value as { toString: () => string }).toString()
  }
  return value as JsonValue
}

export function decimalFields<T extends Record<string, unknown>>(row: T, keys: (keyof T)[]): T {
  const out = { ...row }
  for (const key of keys) {
    const val = out[key]
    if (Decimal.isDecimal(val)) {
      out[key] = val.toString() as T[keyof T]
    }
  }
  return out
}
