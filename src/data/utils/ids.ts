let counters: Record<string, number> = {
  customer: 6,
  shipment: 484,
  receiving: 13,
  airLoad: 45,
  seaLoad: 20,
  driver: 7,
  employee: 6,
  expense: 2100,
  settlement: 22,
  payment: 93,
  collection: 42,
  delivery: 7,
}

export function nextCode(prefix: string, key: string, pad = 3): string {
  counters[key] = (counters[key] ?? 1) + 1
  return `${prefix}${String(counters[key]).padStart(pad, '0')}`
}

export function nextReceivingNumber(): string {
  return nextCode('RCV-', 'receiving', 4)
}

export function nextAirLoadId(): string {
  return nextCode('AIR-', 'airLoad', 4)
}

export function nextSeaLoadId(): string {
  return nextCode('SEA-', 'seaLoad', 4)
}

export function nextExpenseNumber(): string {
  return nextCode('EXP-', 'expense', 4)
}

export function nextCollectionNumber(): string {
  return nextCode('COL-', 'collection', 4)
}

export function nextPaymentNumber(): string {
  return nextCode('PAY-', 'payment', 4)
}

export function nextSettlementNumber(): string {
  return nextCode('SET-', 'settlement', 4)
}

export function uuid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
}

export function todayLabel(): string {
  return new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
