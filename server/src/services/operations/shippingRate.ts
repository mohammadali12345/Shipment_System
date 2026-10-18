import type { Customer, ShipmentMethod } from '@prisma/client'
import { money } from '../../utils/decimal.js'

export type ResolvedShippingRate = {
  ratePerKg: string
  source: 'DEFAULT' | 'CUSTOMER' | 'MANUAL'
}

export function resolveShippingRatePerKg(input: {
  customer: Pick<Customer, 'airShippingRatePerKg' | 'seaShippingRatePerKg'>
  method: ShipmentMethod
  defaultRatePerKg: string | null | undefined
  manualOverride?: boolean
  explicitRatePerKg?: string | null
}): ResolvedShippingRate {
  if (input.manualOverride && input.explicitRatePerKg) {
    return { ratePerKg: money(input.explicitRatePerKg).toFixed(4), source: 'MANUAL' }
  }
  if (input.explicitRatePerKg && !input.manualOverride) {
    return { ratePerKg: money(input.explicitRatePerKg).toFixed(4), source: 'MANUAL' }
  }

  const customerRate =
    input.method === 'AIR'
      ? input.customer.airShippingRatePerKg?.toString()
      : input.customer.seaShippingRatePerKg?.toString()

  if (customerRate) {
    return { ratePerKg: money(customerRate).toFixed(4), source: 'CUSTOMER' }
  }

  if (!input.defaultRatePerKg) {
    throw new Error('PRICING_NOT_FOUND')
  }

  return { ratePerKg: money(input.defaultRatePerKg).toFixed(4), source: 'DEFAULT' }
}
