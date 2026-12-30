import { describe, expect, it } from 'vitest'
import { buildReceivingInput, emptyDraft, emptyKind, emptyLine, firstOpenStep, isBlank, linePieces, nextCarton, upgradeDraft, stepErrors, totalWeight, type ReceivingDraft } from './receivingForm'

const line = (id: string, order: string, over = {}) => ({
  ...emptyLine(), customer: { id, name: id }, order: { type: 'ORDER' as const, id: `o-${order}`, orderNumber: order }, goodsTypeId: 'g', pieces: '2', weightKg: '0.1', value: '10', ...over,
})
const draft = (over: Partial<ReceivingDraft> = {}): ReceivingDraft => ({ ...emptyDraft(), merchantId: 'm', parcels: '1', lines: [line('a', 'ORD-1')], ...over })

describe('Add Goods form', () => {
  it('opens the first step that still needs something', () => {
    expect(isBlank(emptyDraft())).toBe(true)
    expect(firstOpenStep(emptyDraft())).toBe('order')
    expect(firstOpenStep(draft({ lines: [line('a', 'ORD-1', { order: null })] }))).toBe('order')
    expect(firstOpenStep(draft({ parcels: '0' }))).toBe('goods')
    expect(firstOpenStep(draft({ lines: [line('a', 'ORD-1', { weightKg: '' })] }))).toBe('weight')
    expect(firstOpenStep(draft({ lines: [line('a', 'ORD-1', { weightKg: '', weighLater: true })] }))).toBe('review')
  })

  it('links one customer’s goods to the order chosen, or to a new one made with them', () => {
    expect(buildReceivingInput(draft(), 'usd')).toMatchObject({ customerId: 'a', customerOrderId: 'o-ORD-1', merchantOrderId: null, lines: undefined, weightKg: '0.100', goodsInvoiceValue: '10.00' })
    const made = draft({ lines: [line('a', '', { order: { type: 'NEW', id: '', orderNumber: '' } })] })
    expect(buildReceivingInput(made, 'usd')).toMatchObject({ customerOrderId: null, merchantOrderId: null })
  })

  it('several kinds in one carton are counted one by one and weighed together', () => {
    const trousers = { ...emptyKind(), name: 'Trousers', pieces: '5' }
    const mixed = draft({ lines: [line('a', 'ORD-1', { description: 'Jackets', pieces: '10', weightKg: '8', more: [trousers] })] })
    expect(linePieces(mixed.lines[0])).toBe(15)
    expect(stepErrors(mixed, 'goods')).toEqual({})
    expect(buildReceivingInput(mixed, 'usd')).toMatchObject({ pieces: 15, description: '10 Jackets, 5 Trousers', weightKg: '8.000' })
    const unnamed = { ...mixed, lines: [{ ...mixed.lines[0], more: [{ ...trousers, name: '', pieces: '0' }] }] }
    expect(Object.keys(stepErrors(unnamed, 'goods'))).toHaveLength(2)
  })

  it('a form saved by the earlier version still opens', () => {
    const { more: _more, ...old } = line('a', '')
    const kept = upgradeDraft({ ...draft(), lines: [{ ...old, order: { type: 'NONE', id: '', orderNumber: '' } } as never] })
    expect(kept.lines[0]).toMatchObject({ order: { type: 'NEW' }, more: [] })
    expect(firstOpenStep(kept)).toBe('review')
  })

  it('a shared carton links every customer to their own order and waits for every weight', () => {
    const shared = draft({ shared: true, lines: [line('a', 'ORD-1'), line('b', 'ORD-2', { weightKg: '0.2' })] })
    const input = buildReceivingInput(shared, 'usd')
    expect(totalWeight(shared)).toBe('0.300')
    expect(input.customerOrderId).toBeNull()
    expect(input.lines?.map((l) => [l.customerId, l.customerOrderId])).toEqual([['a', 'o-ORD-1'], ['b', 'o-ORD-2']])
    const unweighed = { ...shared, lines: [shared.lines[0], { ...shared.lines[1], weighLater: true }] }
    expect(buildReceivingInput(unweighed, 'usd').weightKg).toBeUndefined()
    const twoOrders = { ...shared, lines: [line('a', 'ORD-1'), line('a', 'ORD-3')] }
    expect(Object.keys(stepErrors(twoOrders, 'order'))).toHaveLength(1)
  })

  it('the next carton keeps the customer and the order, not the goods', () => {
    const next = nextCarton(draft({ attempt: { id: 'x', content: 'y' } }))
    expect(next.lines[0]).toMatchObject({ customer: { id: 'a' }, order: { orderNumber: 'ORD-1' }, pieces: '', weightKg: '', value: '' })
    expect(next.attempt).toBeNull()
    expect(firstOpenStep(next)).toBe('goods')
  })
})
