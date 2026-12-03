import type { Customer, PrismaClient, ShipmentMethod } from '@prisma/client'
import { money } from '../../utils/decimal.js'

export type ResolvedShippingRate = {
  ratePerKg: string
  source: 'DEFAULT' | 'CUSTOMER' | 'MANUAL'
}

export function resolveShippingRatePerKg(input: {
  customer: Pick<Customer, 'airShippingRatePerKg' | 'seaShippingRatePerKg'> & Partial<Pick<Customer, 'landShippingRatePerKg'>>
  method: ShipmentMethod
  defaultRatePerKg: string | null | undefined
  manualOverride?: boolean
  explicitRatePerKg?: string | null
  /** Per-goods-type, per-customer exception rate (takes precedence over general customer rate). */
  customerExceptionRatePerKg?: string | null
}): ResolvedShippingRate {
  if (input.manualOverride && input.explicitRatePerKg) {
    return { ratePerKg: money(input.explicitRatePerKg).toFixed(4), source: 'MANUAL' }
  }
  if (input.explicitRatePerKg && !input.manualOverride) {
    return { ratePerKg: money(input.explicitRatePerKg).toFixed(4), source: 'MANUAL' }
  }

  if (input.customerExceptionRatePerKg) {
    return { ratePerKg: money(input.customerExceptionRatePerKg).toFixed(4), source: 'CUSTOMER' }
  }

  const customerRate =
    input.method === 'AIR'
      ? input.customer.airShippingRatePerKg?.toString()
      : input.method === 'LAND'
        ? input.customer.landShippingRatePerKg?.toString()
        : input.customer.seaShippingRatePerKg?.toString()

  if (customerRate) {
    return { ratePerKg: money(customerRate).toFixed(4), source: 'CUSTOMER' }
  }

  if (!input.defaultRatePerKg) {
    throw new Error('PRICING_NOT_FOUND')
  }

  return { ratePerKg: money(input.defaultRatePerKg).toFixed(4), source: 'DEFAULT' }
}

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]

/**
 * Look up the best matching default rate for a shipment.
 * Tries the goods-type-specific rule first, then falls back to the general rule.
 */
export async function resolveDefaultRateFromDb(
  tx: Tx,
  input: { method: ShipmentMethod; currencyId: string; goodsTypeId?: string | null },
): Promise<string | null> {
  if (input.goodsTypeId) {
    const specific = await tx.pricingRule.findFirst({
      where: { method: input.method, active: true, currencyId: input.currencyId, goodsTypeId: input.goodsTypeId },
      orderBy: { effectiveFrom: 'desc' },
    })
    if (specific) return specific.ratePerKg.toString()
  }
  const general = await tx.pricingRule.findFirst({
    where: { method: input.method, active: true, currencyId: input.currencyId, goodsTypeId: null },
    orderBy: { effectiveFrom: 'desc' },
  })
  return general?.ratePerKg.toString() ?? null
}

/**
 * Look up a customer-specific exception rate for a goods type + method, if one exists.
 */
export async function resolveCustomerExceptionRate(
  tx: Tx,
  input: { customerId: string; goodsTypeId: string; method: ShipmentMethod },
): Promise<string | null> {
  const ex = await tx.customerPricingException.findFirst({
    where: { customerId: input.customerId, goodsTypeId: input.goodsTypeId, method: input.method, active: true },
  })
  return ex?.ratePerKg.toString() ?? null
}
