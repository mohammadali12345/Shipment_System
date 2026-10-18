import { Decimal } from 'decimal.js'

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP })

export { Decimal }
export type MoneyDecimal = Decimal

export function d(value: Decimal.Value): Decimal {
  return new Decimal(value)
}

export function money(value: Decimal.Value): Decimal {
  return d(value).toDecimalPlaces(2)
}

export function weight(value: Decimal.Value): Decimal {
  return d(value).toDecimalPlaces(3)
}

export function calculateShippingCharge(input: {
  weightKg: Decimal
  ratePerKg: Decimal
  deliveryFee?: Decimal
  additionalFees?: Decimal
  discount?: Decimal
}): Decimal {
  const base = input.weightKg.mul(input.ratePerKg)
  return money(
    base
      .plus(input.deliveryFee ?? 0)
      .plus(input.additionalFees ?? 0)
      .minus(input.discount ?? 0),
  )
}

export function computePaymentStatus(amountDue: Decimal, amountCollected: Decimal): 'UNPAID' | 'PARTIAL' | 'PAID' {
  if (amountCollected.lte(0)) return 'UNPAID'
  if (amountCollected.lt(amountDue)) return 'PARTIAL'
  return 'PAID'
}

export function computeLedgerBalance(debit: Decimal, credit: Decimal): Decimal {
  return money(debit.minus(credit))
}
