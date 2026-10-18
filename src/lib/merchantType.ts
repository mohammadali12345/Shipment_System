export function merchantTypeLabel(type: string): string {
  const map: Record<string, string> = {
    MERCHANT: 'Merchant',
    SUPPLIER: 'Supplier',
    TRADER: 'Trader',
  }
  return map[type] ?? 'Merchant'
}

export function labelToMerchantType(label: string): 'MERCHANT' | 'SUPPLIER' | 'TRADER' {
  const map: Record<string, 'MERCHANT' | 'SUPPLIER' | 'TRADER'> = {
    Merchant: 'MERCHANT',
    Supplier: 'SUPPLIER',
    Trader: 'TRADER',
  }
  return map[label] ?? 'MERCHANT'
}

export function filterLabelToMerchantType(filter: string): 'MERCHANT' | 'SUPPLIER' | 'TRADER' | undefined {
  if (filter === 'all') return undefined
  return labelToMerchantType(filter.charAt(0).toUpperCase() + filter.slice(1))
}
