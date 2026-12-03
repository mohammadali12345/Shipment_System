export type RateSourcePreview = 'DEFAULT' | 'CUSTOMER' | 'MANUAL'

export function resolveShippingRatePreview(input: {
  method: 'AIR' | 'SEA' | 'LAND'
  defaultRatePerKg: string | null | undefined
  customerAirRate?: string | null
  customerSeaRate?: string | null
  customerLandRate?: string | null
  manualOverride?: boolean
  explicitRate?: string | null
}): { ratePerKg: string; source: RateSourcePreview } {
  if (input.manualOverride && input.explicitRate) {
    return { ratePerKg: Number(input.explicitRate).toFixed(4), source: 'MANUAL' }
  }
  const customerRate = input.method === 'AIR' ? input.customerAirRate : input.method === 'LAND' ? input.customerLandRate : input.customerSeaRate
  if (customerRate) {
    return { ratePerKg: Number(customerRate).toFixed(4), source: 'CUSTOMER' }
  }
  return {
    ratePerKg: Number(input.defaultRatePerKg ?? 0).toFixed(4),
    source: 'DEFAULT',
  }
}
