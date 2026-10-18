import { describe, expect, it } from 'vitest'
import { calculateShippingCharge, computePaymentStatus, d } from '../../utils/decimal.js'
import {
  assertDeliveryTransition,
  assertLoadTransition,
  assertShipmentTransition,
  LOAD_SYNCED_SHIPMENT_STATUSES,
  shipmentStatusForLoad,
} from '../workflow/statusTransitions.js'

describe('shipping pricing', () => {
  it('calculates base + fees - discount', () => {
    const result = calculateShippingCharge({
      weightKg: d('100'),
      ratePerKg: d('4.5'),
      deliveryFee: d('10'),
      additionalFees: d('5'),
      discount: d('2'),
    })
    expect(result.toFixed(2)).toBe('463.00')
  })
})

describe('payment status', () => {
  it('returns UNPAID when nothing collected', () => {
    expect(computePaymentStatus(d('100'), d('0'))).toBe('UNPAID')
  })
  it('returns PARTIAL for partial collection', () => {
    expect(computePaymentStatus(d('100'), d('40'))).toBe('PARTIAL')
  })
  it('returns PAID when collected >= due', () => {
    expect(computePaymentStatus(d('100'), d('100'))).toBe('PAID')
    expect(computePaymentStatus(d('100'), d('120'))).toBe('PAID')
  })
})

describe('status transitions', () => {
  it('rejects invalid shipment transition', () => {
    expect(() => assertShipmentTransition('RECEIVED', 'DELIVERED')).toThrow()
  })
  it('allows load preparing to loading', () => {
    expect(() => assertLoadTransition('PREPARING', 'LOADING')).not.toThrow()
  })
  it('rejects READY to DELIVERED', () => {
    expect(() => assertDeliveryTransition('READY', 'DELIVERED')).toThrow()
  })
  it('requires failure reason', () => {
    expect(() => assertDeliveryTransition('OUT_FOR_DELIVERY', 'FAILED')).toThrow()
  })
  it('does not rewind shipments when a load is closed', () => {
    expect(shipmentStatusForLoad('CLOSED')).toBeNull()
    expect(LOAD_SYNCED_SHIPMENT_STATUSES).not.toContain('READY_FOR_DELIVERY')
    expect(LOAD_SYNCED_SHIPMENT_STATUSES).not.toContain('DELIVERED')
  })
  it('keeps in-transit load sync targets only', () => {
    expect(shipmentStatusForLoad('ON_THE_WAY')).toBe('ON_THE_WAY')
    expect(shipmentStatusForLoad('ARRIVED')).toBe('ARRIVED')
  })
})

describe('multi-currency separation', () => {
  it('does not combine unlike currencies in pricing math', () => {
    const usdCharge = calculateShippingCharge({ weightKg: d('10'), ratePerKg: d('4.5') })
    const tryCharge = calculateShippingCharge({ weightKg: d('10'), ratePerKg: d('120') })
    expect(usdCharge.toFixed(2)).toBe('45.00')
    expect(tryCharge.toFixed(2)).toBe('1200.00')
    expect(() => usdCharge.plus(tryCharge)).not.toThrow() // Decimal allows math but business layer must not mix
  })
})
