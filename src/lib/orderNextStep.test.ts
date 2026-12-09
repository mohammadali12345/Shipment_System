import { describe, expect, it } from 'vitest'
import type { OrderWorkspace } from '../api/customerOrders'
import type { Permission } from '../auth/permissions'
import { orderProgress } from './orderNextStep'

const all = () => true
const none = () => false
const only = (...p: Permission[]) => (x: Permission) => p.includes(x)

function ws(patch: Partial<OrderWorkspace> = {}): OrderWorkspace {
  return {
    order: { id: 'o1', orderNumber: 'CO0001', status: 'OPEN', paymentStatus: 'UNPAID', createdAt: '2026-11-01T10:00:00Z', customer: { id: 'c1', code: 'C-001', name: 'Ali', paymentRule: 'PAY_ON_DELIVERY' } },
    merchantOrders: [],
    shipments: [],
    hidden: { shipments: false, loads: false, deliveries: false },
    ...patch,
  }
}
const mo = (receivings: OrderWorkspace['merchantOrders'][number]['receivings'], status = 'RECEIVED') => ({
  id: 'mo1', merchantOrderNumber: 'MO0001', status, createdAt: '2026-11-01T10:00:00Z', merchant: { id: 'm1', code: 'M-1', name: 'Bazaar' }, receivings,
})
const rcv = (patch: Partial<OrderWorkspace['merchantOrders'][number]['receivings'][number]> = {}) => ({
  id: 'r1', receivingNumber: 'RCV-0001', status: 'RECEIVED', receivedAt: '2026-11-02T10:00:00Z', weightKg: '10', parcels: 1, shared: false,
  goodsPaymentStatus: 'UNPAID', goodsResponsibility: 'COMPANY_ADVANCES', goodsConfirmed: true,
  lines: [{ id: 'l1', pieces: 1, weightKg: '10', shipmentId: null as string | null }], ...patch,
})
const shp = (patch: Partial<OrderWorkspace['shipments'][number]> = {}): OrderWorkspace['shipments'][number] => ({
  id: 's1', shipmentNumber: 'SHP-0001', status: 'WAITING_FOR_LOAD', method: 'SEA', weightKg: '10', parcels: 1, finalShippingCharge: '100.00',
  receivingId: 'r1', receivingLineId: 'l1', createdAt: '2026-11-03T10:00:00Z', shippingCurrency: { code: 'USD' }, plannedDriver: null,
  load: null, delivery: null, ...patch,
})

describe('orderProgress', () => {
  it('asks Turkey to receive the goods for the order itself (no merchant order needed); button only with receiving:write', () => {
    expect(orderProgress(ws(), all).next).toMatchObject({ title: 'Receive the goods for this order', owner: 'Turkey operations', action: { kind: 'receive-goods', customerOrderId: expect.any(String) } })
    const p = orderProgress(ws(), none)
    expect(p.next.owner).toBe('Turkey operations')
    expect(p.next.action).toBeUndefined()
    expect(p.stageIndex).toBe(1)
  })

  it('asks to confirm the weight of an incomplete receiving, opening the receiving drawer', () => {
    const p = orderProgress(ws({ merchantOrders: [mo([rcv({ status: 'INCOMPLETE' })])] }), all)
    expect(p.stageIndex).toBe(2)
    expect(p.next.action).toEqual({ kind: 'open-receiving', receivingId: 'r1', label: 'Confirm weight' })
  })

  it('asks to create the shipment and flags unconfirmed goods money without blocking', () => {
    const p = orderProgress(ws({ merchantOrders: [mo([rcv({ goodsConfirmed: false, goodsResponsibility: null })])] }), only('shipments:write'))
    expect(p.stageIndex).toBe(3)
    expect(p.next.action).toMatchObject({ kind: 'create-shipment', receivingId: 'r1', customerId: 'c1' })
    expect(p.attention.some((a) => a.text.includes('not confirmed'))).toBe(true)
    expect(p.attention.find((a) => a.text.includes('not confirmed'))?.action).toBeUndefined() // no receiving:write
  })

  it('walks the chain: load → check-in (Lebanon) → driver → collect → done', () => {
    const goods = [mo([rcv({ lines: [{ id: 'l1', pieces: 1, weightKg: '10', shipmentId: 's1' }] })])]
    expect(orderProgress(ws({ merchantOrders: goods, shipments: [shp()] }), all).next.title).toContain('on a load')

    const arrived = shp({ load: { id: 'L1', loadNumber: 'LD-1', status: 'ARRIVED', arrivalProcessedAt: null, readyForDeliveryAt: null } })
    const turkey = orderProgress(ws({ merchantOrders: goods, shipments: [arrived] }), only('shipments:write'))
    expect(turkey.next).toMatchObject({ title: 'Check in LD-1', owner: 'Lebanon operations' })
    expect(turkey.next.action).toBeUndefined()

    const delivery = { id: 'd1', deliveryNumber: 'DEL-1', deliveryStatus: 'READY', paymentStatus: 'UNPAID', amountDue: '100.00', amountCollected: '0.00', deliveredAt: null, failureReason: null, driver: null, plannedDriver: { id: 'dr', name: 'Sami' }, officeCredit: '0.00', remainingAtDoor: '100.00' }
    const checkedIn = shp({ load: { id: 'L1', loadNumber: 'LD-1', status: 'ARRIVED', arrivalProcessedAt: '2026-11-05T10:00:00Z', readyForDeliveryAt: null }, delivery })
    expect(orderProgress(ws({ merchantOrders: goods, shipments: [checkedIn] }), all).next.title).toBe('Unload LD-1')

    const ready = shp({ load: { id: 'L1', loadNumber: 'LD-1', status: 'READY_FOR_DELIVERY', arrivalProcessedAt: '2026-11-05T10:00:00Z', readyForDeliveryAt: '2026-11-05T12:00:00Z' }, delivery })
    const assign = orderProgress(ws({ merchantOrders: goods, shipments: [ready] }), all)
    expect(assign.stageIndex).toBe(6)
    expect(assign.next.text).toContain('Sami')

    const delivered = { ...ready, delivery: { ...delivery, deliveryStatus: 'DELIVERED', remainingAtDoor: '40.00' } }
    expect(orderProgress(ws({ merchantOrders: goods, shipments: [delivered] }), all).next.title).toBe('Collect 40.00 USD for SHP-0001')

    const paid = { ...ready, delivery: { ...delivery, deliveryStatus: 'DELIVERED', remainingAtDoor: '0.00', officeCredit: '100.00' } }
    const done = orderProgress(ws({ merchantOrders: goods, shipments: [paid] }), all)
    expect(done.next.tone).toBe('done')
    expect(done.attention.some((a) => a.text.includes('paid at the office'))).toBe(true)
  })

  it('says when a part is not visible to the role instead of guessing', () => {
    const goods = [mo([rcv({ lines: [{ id: 'l1', pieces: 1, weightKg: '10', shipmentId: 's1' }] })])]
    const p = orderProgress(ws({ merchantOrders: goods, shipments: [shp({ load: { id: 'L1', loadNumber: 'LD-1', status: 'READY_FOR_DELIVERY', arrivalProcessedAt: '2026-11-05T10:00:00Z', readyForDeliveryAt: null } })], hidden: { shipments: false, loads: false, deliveries: true } }), all)
    expect(p.next.text).toContain('not visible')
  })
})
