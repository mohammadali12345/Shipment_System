/**
 * Requirements 07–11 and 15: deposits, estimates, invoices, the customer statement, order payment status and
 * overpayments, checked against the ledger in the isolated test database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { makeWorld } from './fixtures.js'
import { createCustomerOrder, createMerchantOrder, recordOrderDeposit } from '../services/operations/customerOrderService.js'
import { computeOrderPayments } from '../services/operations/orderPayment.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
import { recordCollection } from '../services/finance/ledger.js'
import { reverseEvent } from '../services/finance/reversalService.js'
import { buildInvoiceDraft, issueInvoice } from '../services/documents/invoiceService.js'
import { getCustomerDetail } from '../services/master/customerService.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `REQ0715-${Date.now()}`
let seq = 0
const uid = (label: string) => `${TAG}-${label}-${++seq}`

const code = async (p: Promise<unknown>) => {
  try { await p; return 'OK' } catch (e) { return (e as { code?: string }).code ?? String(e) }
}

describe.skipIf(!runIntegration)('Requirements 07–15: accounting (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>

  beforeAll(async () => { w = await makeWorld(prisma, uid) }, 60_000)
  afterAll(async () => { await prisma.$disconnect() })

  /** A ready delivery (shipping 100.00 charged at arrival) whose receiving belongs to a customer order. */
  async function orderWithDelivery() {
    const s = await w.readyDelivery()
    const order = await createCustomerOrder(prisma, { customerId: s.customer.id, description: 'order', estimatedGoodsValue: '9999.00', goodsCurrencyId: w.usd, userId: w.owner })
    const mo = await createMerchantOrder(prisma, { customerOrderId: order.id, merchantId: s.merchant.id, estimatedGoodsValue: '9999.00', userId: w.owner } as never)
    await prisma.receiving.update({ where: { id: s.receiving.id }, data: { merchantOrderId: mo.id } })
    return { ...s, order }
  }

  it('07: a deposit without a cashbox is refused and changes nothing; with one it reaches the ledger once', async () => {
    const s = await orderWithDelivery()
    const before = await w.bal(s.account.id)
    expect(await code(recordOrderDeposit(prisma, s.order.id, { amount: '40.00', userId: w.finance }))).toBe('CASHBOX_REQUIRED')
    expect((await prisma.customerOrder.findUniqueOrThrow({ where: { id: s.order.id } })).depositCollected.toString()).toBe('0')

    const cashBefore = await w.bal(w.cashA)
    const key = uid('dep')
    await recordOrderDeposit(prisma, s.order.id, { amount: '40.00', userId: w.finance, cashboxAccountId: w.cashA, clientMutationId: key })
    await recordOrderDeposit(prisma, s.order.id, { amount: '40.00', userId: w.finance, cashboxAccountId: w.cashA, clientMutationId: key })

    expect((await prisma.customerOrder.findUniqueOrThrow({ where: { id: s.order.id } })).depositCollected.toString()).toBe('40')
    expect(Number(await w.bal(s.account.id))).toBeCloseTo(Number(before) - 40, 2)
    expect(Number(await w.bal(w.cashA))).toBeCloseTo(Number(cashBefore) + 40, 2)
    expect(await prisma.ledgerEntry.count({ where: { referenceType: 'MANUAL', referenceId: s.order.id, type: 'ADVANCE' } })).toBe(1)
    // It shows in the customer statement with the running balance.
    const detail = await getCustomerDetail(prisma, s.customer.id)
    expect(detail.ledgerEntries.some((e) => e.type === 'ADVANCE' && e.credit === '40.00')).toBe(true)
  }, 120_000)

  it('08: estimates on an order never create ledger charges', async () => {
    const s = await orderWithDelivery()
    expect(await prisma.ledgerEntry.count({ where: { referenceId: s.order.id } })).toBe(0)
    const pay = (await computeOrderPayments(prisma, [s.order.id])).get(s.order.id)!
    // Only the posted shipping charge (100.00) counts, never the 9999.00 estimate.
    expect(pay.byCurrency).toEqual([expect.objectContaining({ shipping: '100.00', goods: '0.00', charged: '100.00' })])
  }, 120_000)

  it('11: order payment status follows the ledger: Unpaid → Partially Paid → Paid', async () => {
    const s = await orderWithDelivery()
    await confirmGoodsPayment(prisma, s.receiving.id, { responsibility: 'COMPANY_ADVANCES', createdById: w.finance })
    const status = async () => (await computeOrderPayments(prisma, [s.order.id])).get(s.order.id)!
    const first = await status()
    expect(first.paymentStatus).toBe('UNPAID')
    const charged = Number(first.byCurrency[0].charged)
    expect(Number(first.byCurrency[0].goods)).toBe(1000)
    const l = first.byCurrency[0]
    expect(charged).toBeCloseTo(1000 + Number(l.commission) + 100, 2) // goods + commission (standard rate) + shipping

    await recordOrderDeposit(prisma, s.order.id, { amount: '500.00', userId: w.finance, cashboxAccountId: w.cashA, clientMutationId: uid('d') })
    expect((await status()).paymentStatus).toBe('PARTIAL')

    await recordCollection(prisma, { deliveryId: s.delivery.id, amount: '100.00', paymentMethod: 'CASH', createdById: w.finance, cashboxAccountId: w.cashA, clientMutationId: uid('c') })
    await recordOrderDeposit(prisma, s.order.id, { amount: (charged - 600).toFixed(2), userId: w.finance, cashboxAccountId: w.cashA, clientMutationId: uid('d') })
    const last = await status()
    expect(last.paymentStatus).toBe('PAID')
    expect(last.byCurrency[0].remaining).toBe('0.00')
  }, 120_000)

  it('15 + 09: an overpayment becomes an advance, is not counted twice on the invoice, and can be reversed', async () => {
    const s = await w.readyDelivery()
    const col = await recordCollection(prisma, { deliveryId: s.delivery.id, amount: '150.00', paymentMethod: 'CASH', createdById: w.finance, cashboxAccountId: w.cashA, confirmAdvance: true, clientMutationId: uid('c') })
    expect((await prisma.delivery.findUniqueOrThrow({ where: { id: s.delivery.id } })).amountCollected.toString()).toBe('100')
    const adv = await prisma.ledgerEntry.findMany({ where: { referenceType: 'COLLECTION', referenceId: col.id, type: 'ADVANCE' } })
    expect(adv.map((e) => e.credit.toString())).toEqual(['50'])
    expect(await w.bal(s.account.id)).toBe('-50.00') // the customer has 50.00 in advance

    // The invoice shows 100.00 paid on this shipment, not 150.00.
    const draft = await buildInvoiceDraft(prisma, { customerId: s.customer.id, shipmentIds: [s.shipment.id] })
    expect(draft.shipments[0].paidRecorded).toBe('100.00')
    expect(draft.totals.remaining).toBe('0.00')
    await issueInvoice(prisma, { customerId: s.customer.id, shipmentIds: [s.shipment.id], userId: w.finance })
    // A second live invoice for the same shipment would bill it twice.
    expect(await code(issueInvoice(prisma, { customerId: s.customer.id, shipmentIds: [s.shipment.id], userId: w.finance }))).toBe('SHIPMENT_ALREADY_INVOICED')

    // Reversing the overpaid collection takes 100.00 off the delivery (not 150.00, which was refused before).
    await reverseEvent(prisma, { kind: 'COLLECTION', id: col.id, reason: 'test reversal', actorId: w.owner })
    expect((await prisma.delivery.findUniqueOrThrow({ where: { id: s.delivery.id } })).amountCollected.toString()).toBe('0')
    expect(await w.bal(s.account.id)).toBe('100.00')
  }, 120_000)

  it('10: the customer statement running balance ends at the account balance', async () => {
    const s = await w.readyDelivery()
    await recordCollection(prisma, { deliveryId: s.delivery.id, amount: '30.00', paymentMethod: 'CASH', createdById: w.finance, cashboxAccountId: w.cashA, clientMutationId: uid('c') })
    await recordCollection(prisma, { deliveryId: s.delivery.id, amount: '20.00', paymentMethod: 'CASH', createdById: w.finance, cashboxAccountId: w.cashA, clientMutationId: uid('c') })
    const detail = await getCustomerDetail(prisma, s.customer.id)
    // Newest first: the first row carries the closing balance.
    expect(detail.ledgerEntries[0].runningBalance).toBe(await w.bal(s.account.id))
    expect(detail.ledgerEntries[0].runningBalance).toBe('50.00')
    expect(detail.ledgerEntries.length).toBe(3)
  }, 120_000)
})
