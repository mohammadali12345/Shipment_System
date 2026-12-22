import { describe, expect, it } from 'vitest'
import type { ApiDeliveryListItem } from '../api/types'
import { collectionAmounts, shownPaymentStatus, splitCollection } from './collectionAmounts'

const office = (instruction: string | null, over: Record<string, unknown> = {}, delivery: Record<string, unknown> = {}) => ({
  deliveryStatus: 'OUT_FOR_DELIVERY', amountDue: '100.00', amountCollected: '0.00', remaining: '100.00',
  collection: { instruction, shippingLeft: '100.00', goodsLeft: '1000.00', fullAmount: '1100.00', toCollectNow: '100.00', goodsCollected: '0.00', ...over }, ...delivery,
}) as unknown as ApiDeliveryListItem

describe('the money of a delivery', () => {
  it('without a decision of the office only the shipping is collected', () => {
    expect(collectionAmounts(office(null))).toMatchObject({ total: '100.00', paid: '0.00', toCollect: '100.00', limit: '100.00' })
  })
  it('collect in full: the goods money counts, it is not an advance', () => {
    expect(collectionAmounts(office('FULL', { toCollectNow: '1100.00' }))).toMatchObject({ total: '1100.00', toCollect: '1100.00', limit: '1100.00' })
  })
  it('goods money already taken at the door is paid', () => {
    expect(collectionAmounts(office('FULL', { shippingLeft: '0.00', goodsLeft: '400.00', goodsCollected: '600.00', toCollectNow: '400.00' }, { amountCollected: '100.00' })))
      .toMatchObject({ total: '1100.00', paid: '700.00', toCollect: '400.00', limit: '400.00' })
  })
  it('do not collect, and a cancelled delivery', () => {
    expect(collectionAmounts(office('NONE_ON_ACCOUNT', { toCollectNow: '0.00' }))).toMatchObject({ toCollect: '0.00', limit: '100.00' })
    expect(collectionAmounts(office('FULL', { shippingLeft: '0.00', toCollectNow: '0.00', collectedTotal: '0.00' }, { deliveryStatus: 'CANCELLED' }))).toMatchObject({ total: '0.00', paid: '0.00', limit: '0.00' })
  })
  it('a driver sees the same figures from the card', () => {
    const d = { driverCard: { total: '1100.00', alreadyPaid: '800.00', toCollect: '300.00' } } as unknown as ApiDeliveryListItem
    expect(collectionAmounts(d)).toMatchObject({ total: '1100.00', paid: '800.00', toCollect: '300.00', limit: '300.00' })
  })
  it('money taken pays the shipping first, then the goods, and only the rest is an advance', () => {
    expect(splitCollection('60', '100.00', '1100.00')).toEqual({ shipping: '60.00', goods: '0.00', advance: '0.00' })
    expect(splitCollection('1150.00', '100.00', '1100.00')).toEqual({ shipping: '100.00', goods: '1000.00', advance: '50.00' })
    expect(splitCollection('', null, '0')).toEqual({ shipping: '0.00', goods: '0.00', advance: '0.00' })
  })
  it('is not shown as paid while goods money is still to be collected', () => {
    expect(shownPaymentStatus(office('FULL', { toCollectNow: '950.00' }, { paymentStatus: 'PAID' }))).toBe('PARTIAL')
    expect(shownPaymentStatus(office('FULL', { toCollectNow: '0.00' }, { paymentStatus: 'PAID' }))).toBe('PAID')
  })
})
