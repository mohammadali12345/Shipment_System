import { describe, expect, it } from 'vitest'
import { nextStepFor, type NextStepInput } from '../../../src/lib/nextStep.js'

const allowed = { addToLoad: true, processArrival: true, assignDriver: true, collectPayment: true, customerPays: true, seeHandOver: true }
const none = { addToLoad: false, processArrival: false, assignDriver: false, collectPayment: false, customerPays: false, seeHandOver: false }
const base = (over: Partial<NextStepInput>): NextStepInput => ({ status: 'WAITING_FOR_LOAD', archived: false, hasLoad: false, can: allowed, ...over })
const delivery = (over: Partial<NonNullable<NextStepInput['delivery']>> = {}) => ({
  deliveryStatus: 'READY', amountDue: '100.00', amountCollected: '0.00', driverName: null, currencyCode: 'USD', ...over,
})

describe('what happens next for a shipment', () => {
  it('asks for a load when there is none, and only offers the button to people who may add to a load', () => {
    expect(nextStepFor(base({})).action).toEqual({ kind: 'add-to-load', label: 'Add to a load' })
    expect(nextStepFor(base({ can: none })).action).toBeUndefined()
  })

  it('follows the journey stage by stage', () => {
    expect(nextStepFor(base({ status: 'LOADING', hasLoad: true })).id).toBe('loading')
    expect(nextStepFor(base({ status: 'ON_THE_WAY', hasLoad: true })).id).toBe('on-the-way')
    expect(nextStepFor(base({ status: 'ARRIVED', hasLoad: true })).action).toEqual({ kind: 'link', label: 'Process the arrival', to: '/lebanon-arrival' })
    expect(nextStepFor(base({ status: 'READY_FOR_DELIVERY', hasLoad: true, delivery: delivery() })).action?.kind).toBe('assign-driver')
  })

  it('shows who has the shipment and what the customer still owes', () => {
    const assigned = nextStepFor(base({ status: 'ASSIGNED', hasLoad: true, delivery: delivery({ deliveryStatus: 'ASSIGNED', driverName: 'Ali' }) }))
    expect(assigned.title).toBe('With Ali')
    const out = nextStepFor(base({ status: 'OUT_FOR_DELIVERY', hasLoad: true, delivery: delivery({ deliveryStatus: 'OUT_FOR_DELIVERY', amountCollected: '40.50' }) }))
    expect(out.text).toBe('The customer still has USD 59.50 to pay.')
    expect(out.action).toEqual({ kind: 'link', label: 'Collect payment', to: '/deliveries' })
  })

  it('does money maths without floating point errors', () => {
    const tricky = nextStepFor(base({ status: 'OUT_FOR_DELIVERY', hasLoad: true, delivery: delivery({ deliveryStatus: 'OUT_FOR_DELIVERY', amountDue: '0.30', amountCollected: '0.10' }) }))
    expect(tricky.text).toBe('The customer still has USD 0.20 to pay.')
    const paid = nextStepFor(base({ status: 'OUT_FOR_DELIVERY', hasLoad: true, delivery: delivery({ deliveryStatus: 'OUT_FOR_DELIVERY', amountCollected: '100.00' }) }))
    expect(paid.text).toBe('The customer has paid in full.')
  })

  it('a delivered shipment with money left sends finance to "Customer pays us", others to the delivery payment', () => {
    const unpaid = delivery({ deliveryStatus: 'DELIVERED', amountCollected: '10.00' })
    expect(nextStepFor(base({ status: 'DELIVERED', hasLoad: true, delivery: unpaid })).action).toMatchObject({ label: 'Customer pays us', quick: 'pay' })
    const staff = nextStepFor(base({ status: 'DELIVERED', hasLoad: true, delivery: unpaid, can: { ...none, collectPayment: true } }))
    expect(staff.action).toEqual({ kind: 'link', label: 'Collect payment', to: '/deliveries' })
  })

  it('is done when delivered and paid, pointing to hand over for those who may see it', () => {
    const done = nextStepFor(base({ status: 'DELIVERED', hasLoad: true, delivery: delivery({ deliveryStatus: 'DELIVERED', amountCollected: '100.00' }) }))
    expect(done.tone).toBe('done')
    expect(done.also?.to).toBe('/hand-over')
    const quiet = nextStepFor(base({ status: 'DELIVERED', hasLoad: true, can: none, delivery: delivery({ deliveryStatus: 'DELIVERED', amountCollected: '100.00' }) }))
    expect(quiet.also).toBeUndefined()
  })

  it('treats a failed delivery and an archived shipment as special cases', () => {
    expect(nextStepFor(base({ status: 'OUT_FOR_DELIVERY', hasLoad: true, delivery: delivery({ deliveryStatus: 'FAILED' }) })).tone).toBe('problem')
    expect(nextStepFor(base({ archived: true })).id).toBe('archived')
  })

  it('trusts the delivery status when the shipment status has not moved', () => {
    // The shipment still says "ready for delivery" but a driver already has it.
    const withDriver = nextStepFor(base({ status: 'READY_FOR_DELIVERY', hasLoad: true, delivery: delivery({ deliveryStatus: 'ASSIGNED', driverName: 'Ali' }) }))
    expect(withDriver.title).toBe('With Ali')
    const out = nextStepFor(base({ status: 'READY_FOR_DELIVERY', hasLoad: true, delivery: delivery({ deliveryStatus: 'OUT_FOR_DELIVERY' }) }))
    expect(out.id).toBe('out')
    const delivered = nextStepFor(base({ status: 'READY_FOR_DELIVERY', hasLoad: true, delivery: delivery({ deliveryStatus: 'DELIVERED', amountCollected: '100.00' }) }))
    expect(delivered.id).toBe('done')
  })
})
