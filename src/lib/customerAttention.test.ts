import { describe, expect, it } from 'vitest'
import type { Permission } from '../auth/permissions'
import { customerAttention, type CustomerAttentionInput } from './customerAttention'

const base: CustomerAttentionInput = { customerId: 'c1', status: 'ACTIVE', creditLimit: null, balances: [], receivings: [], pendingReceivings: [], deliveries: [] }
const all = () => true
const none = () => false
const only = (...p: Permission[]) => (x: Permission) => p.includes(x)

describe('customerAttention', () => {
  it('is empty for an active customer with nothing pending', () => {
    expect(customerAttention(base, all)).toEqual([])
  })

  it('flags status and credit limit', () => {
    const items = customerAttention({ ...base, status: 'ON_HOLD', creditLimit: '100', balances: [{ code: 'USD', balance: '150.00' }] }, all)
    expect(items.map((i) => i.id)).toEqual(['status', 'limit-USD'])
  })

  it('offers confirm weight / create shipment only with the right permission', () => {
    const input = { ...base, receivings: [{ id: 'r1', receivingNumber: 'RCV-1', status: 'INCOMPLETE' }], pendingReceivings: [{ id: 'r2', receivingNumber: 'RCV-2' }] }
    const withRights = customerAttention(input, all)
    expect(withRights.find((i) => i.id === 'unweighed')?.action).toMatchObject({ kind: 'open-receiving', receivingId: 'r1' })
    expect(withRights.find((i) => i.id === 'no-shipment')?.action).toMatchObject({ kind: 'create-shipment', receivingId: 'r2' })
    const viewer = customerAttention(input, none)
    expect(viewer.every((i) => !i.action)).toBe(true)
    expect(customerAttention(input, only('receiving:write')).find((i) => i.id === 'no-shipment')?.action).toBeUndefined()
  })

  it('counts a shared receiving only when this customer still has a line without a shipment', () => {
    const shared = (shipped: boolean) => ({ ...base, pendingReceivings: [{ id: 'r', receivingNumber: 'RCV-9', lines: [{ customerId: 'c1', shipment: shipped ? { id: 's' } : null }, { customerId: 'c2', shipment: null }] }] })
    expect(customerAttention(shared(false), all).some((i) => i.id === 'no-shipment')).toBe(true)
    expect(customerAttention(shared(true), all).some((i) => i.id === 'no-shipment')).toBe(false)
  })

  it('uses what is left at the door (office payments counted), not the raw remaining', () => {
    const dl = { id: 'd', deliveryStatus: 'DELIVERED', remaining: '100.00', remainingAtDoor: '0.00', currency: { code: 'USD' } }
    expect(customerAttention({ ...base, deliveries: [dl] }, all).some((i) => i.id === 'owing')).toBe(false)
    expect(customerAttention({ ...base, deliveries: [{ ...dl, remainingAtDoor: '40.00' }] }, all).find((i) => i.id === 'owing')?.text).toContain('40.00 USD')
  })

  it('flags failed and delayed deliveries and open orders without a merchant', () => {
    const items = customerAttention({
      ...base,
      deliveries: [{ id: 'a', deliveryStatus: 'FAILED', remaining: '0', currency: { code: 'USD' }, shipment: { shipmentNumber: 'SHP-1' } }, { id: 'b', deliveryStatus: 'DELAYED', remaining: '0', currency: { code: 'USD' } }],
      orders: [{ id: 'o', orderNumber: 'CO-1', status: 'OPEN', merchantOrderCount: 0 }],
    }, all)
    expect(items.map((i) => i.tone)).toEqual(['problem', 'warning', 'info'])
  })
})
