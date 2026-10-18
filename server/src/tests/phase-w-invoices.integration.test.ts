/**
 * Customer invoices: saved copies, goods lines, estimated vs recorded payments, permissions. Isolated database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { createCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { createLoad, assignShipmentsToLoad } from '../services/operations/shipmentLoadService.js'
import { processLoadArrival, updateLoadStatus } from '../services/operations/loadService.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
import { recordPayment } from '../services/finance/financeService.js'
import { renderInvoicePdf } from '../services/documents/invoicePdf.js'
import type { InvoiceSnapshot } from '../services/documents/invoiceService.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `PHASE-W-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(!runIntegration)('Invoices (isolated database)', () => {
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  let ownerId = ''
  let turkeyId = ''
  let lebanonId = ''
  let usdId = ''
  let goodsTypeId = ''
  let cashboxId = ''

  const call = (role: string, method: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } })

  async function customerWith(options: { goodsValue?: string; weightKg?: string; fund?: string; arrive?: boolean }) {
    const customer = await createCustomer(prisma, {
      name: uid('cust'), phone: '+96170000000', seaShippingRatePerKg: '10.00', canManageRules: true, userId: ownerId, clientMutationId: uid('c'),
    })
    const merchant = await createMerchant(prisma, { name: uid('Merchant'), userId: ownerId })
    const receiving = await createReceiving(prisma, {
      customerId: customer.id, merchantId: merchant.id, goodsTypeId, description: uid('goods'), parcels: 3, pieces: 3,
      weightKg: options.weightKg ?? '8.000', goodsInvoiceValue: options.goodsValue ?? '2000.00', goodsCurrencyId: usdId,
      createdById: turkeyId, clientMutationId: uid('rcv'),
    })
    if (options.fund) {
      await confirmGoodsPayment(prisma, receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: options.fund, commissionPercent: '1', createdById: ownerId })
    }
    const shipment = await createShipmentFromReceiving(prisma, receiving.id, {
      method: 'SEA', shippingCurrencyId: usdId, manualRateOverride: true, shippingRatePerKg: '10.00', manualRateOverrideReason: 'test',
      createdById: turkeyId, clientMutationId: uid('shp'),
    })
    if (options.arrive) {
      const load = await createLoad(prisma, { method: 'SEA', origin: 'Mersin', destination: 'Tripoli', createdById: turkeyId, clientMutationId: uid('load') })
      await assignShipmentsToLoad(prisma, { shipmentIds: [shipment.id], loadId: load.id, userId: turkeyId })
      for (const s of ['LOADING', 'ON_THE_WAY', 'ARRIVED'] as const) await updateLoadStatus(prisma, load.id, s, turkeyId)
      await processLoadArrival(prisma, load.id, lebanonId, uid('arr'))
    }
    const account = await prisma.account.findFirstOrThrow({ where: { customerId: customer.id } })
    return { customer, receiving, shipment, account }
  }

  beforeAll(async () => {
    await prisma.$connect()
    const [{ current_database: db }] = await prisma.$queryRaw<Array<{ current_database: string }>>`SELECT current_database()`
    if (db === 'ship_erp') throw new Error('Refusing to run against the business database.')
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin', 'turkey', 'lebanon']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
    ownerId = (await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })).id
    turkeyId = (await prisma.user.findUniqueOrThrow({ where: { email: 'turkey@dev.shiperp.local' } })).id
    lebanonId = (await prisma.user.findUniqueOrThrow({ where: { email: 'lebanon@dev.shiperp.local' } })).id
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    usdId = usd.id
    goodsTypeId = (await prisma.goodsType.findFirstOrThrow()).id
    cashboxId = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd.id, label: { contains: 'Lebanon', mode: 'insensitive' } } })).id
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('the invoice shows the shipment, one-decimal weight, goods funding, commission and totals', async () => {
    const { customer, shipment } = await customerWith({ fund: '1000.00', arrive: true })
    const res = await call('admin', 'POST', '/api/invoices/preview', { customerId: customer.id, shipmentIds: [shipment.id] })
    expect(res.statusCode, JSON.stringify(res.json())).toBe(200)
    const inv = res.json() as Omit<InvoiceSnapshot, 'invoiceNumber' | 'issuedAt'>
    const line = inv.shipments[0]
    expect(line.weightKg).toBe('8.0')
    expect(line.ratePerKg).toBe('10.00')
    expect(line.method).toBe('SEA')
    expect(line.parcels).toBe(3)
    expect(line.shippingCharge).toBe('80.00')
    expect(line.charged).toBe(true)
    expect(line.goods).toMatchObject({ state: 'COMPANY_FUNDED', value: '2000.00', paidByCustomer: '1000.00', fundedByCompany: '1000.00', commission: '10.00', owed: '1010.00' })
    expect(inv.totals).toMatchObject({ shippingTotal: '80.00', goodsFunded: '1000.00', commission: '10.00', goodsOwed: '1010.00', grandTotal: '1090.00', paidTotal: '0.00', remaining: '1090.00' })
    expect(inv.customer.code).toBe(customer.code)
    expect(inv.currency).toBe('USD')
  })

  it('shipments not yet charged and goods not yet confirmed are shown but not counted as owed', async () => {
    const { customer, shipment } = await customerWith({})
    const inv = (await call('admin', 'POST', '/api/invoices/preview', { customerId: customer.id, shipmentIds: [shipment.id] })).json() as InvoiceSnapshot
    expect(inv.shipments[0].charged).toBe(false)
    expect(inv.shipments[0].goods).toMatchObject({ state: 'NOT_CONFIRMED', owed: '0.00' })
    expect(inv.totals.goodsOwed).toBe('0.00')
    expect(inv.totals.grandTotal).toBe('80.00')
    expect(inv.remarks.join(' ')).toMatch(/not confirmed/i)
  })

  it('payments on the account are shown as ESTIMATED, oldest receiving first, and the ledger is untouched', async () => {
    const { customer, shipment, account } = await customerWith({ fund: '1000.00', arrive: true })
    const ledgerBefore = await prisma.ledgerEntry.count({ where: { accountId: account.id } })
    await recordPayment(prisma, { accountId: account.id, amount: '500.00', paymentMethod: 'CASH', cashboxAccountId: cashboxId, appliesTo: 'GOODS', createdById: ownerId, clientMutationId: uid('pg') })
    await recordPayment(prisma, { accountId: account.id, amount: '30.00', paymentMethod: 'CASH', cashboxAccountId: cashboxId, appliesTo: 'SHIPPING', createdById: ownerId, clientMutationId: uid('ps') })
    const ledgerAfterPayments = await prisma.ledgerEntry.count({ where: { accountId: account.id } })
    const inv = (await call('admin', 'POST', '/api/invoices/preview', { customerId: customer.id, shipmentIds: [shipment.id] })).json() as InvoiceSnapshot
    expect(inv.shipments[0].goods!.paidEstimated).toBe('500.00')
    expect(inv.shipments[0].paidEstimated).toBe('30.00')
    expect(inv.shipments[0].paidRecorded).toBe('0.00')
    expect(inv.totals).toMatchObject({ paidRecorded: '0.00', paidEstimatedGoods: '500.00', paidEstimatedShipping: '30.00', paidTotal: '530.00', remaining: '560.00' })
    expect(inv.remarks.join(' ')).toMatch(/estimated/i)
    // Looking at an invoice never writes to the ledger.
    expect(await prisma.ledgerEntry.count({ where: { accountId: account.id } })).toBe(ledgerAfterPayments)
    expect(ledgerAfterPayments).toBeGreaterThan(ledgerBefore)
  })

  it('an issued invoice is a saved copy: same number, same figures forever, and it cannot be edited or deleted', async () => {
    const { customer, shipment, account } = await customerWith({ fund: '1000.00', arrive: true })
    const key = uid('idem')
    const first = await call('admin', 'POST', '/api/invoices', { customerId: customer.id, shipmentIds: [shipment.id], clientMutationId: key })
    expect(first.statusCode, JSON.stringify(first.json())).toBe(200)
    const saved = first.json() as { id: string; invoiceNumber: string }
    expect(saved.invoiceNumber).toMatch(/^INV-\d+$/)
    // Same request again: same invoice, no second number.
    const again = await call('admin', 'POST', '/api/invoices', { customerId: customer.id, shipmentIds: [shipment.id], clientMutationId: key })
    expect((again.json() as { id: string }).id).toBe(saved.id)

    const before = (await call('admin', 'GET', `/api/invoices/${saved.id}`)).json() as { snapshot: InvoiceSnapshot }
    // Things change afterwards: a payment comes in.
    await recordPayment(prisma, { accountId: account.id, amount: '200.00', paymentMethod: 'CASH', cashboxAccountId: cashboxId, appliesTo: 'GOODS', createdById: ownerId, clientMutationId: uid('late') })
    const after = (await call('admin', 'GET', `/api/invoices/${saved.id}`)).json() as { snapshot: InvoiceSnapshot }
    expect(after.snapshot).toEqual(before.snapshot)
    expect(before.snapshot.totals.remaining).toBe('1090.00')
    // A new invoice would show the payment; the saved one does not.
    const fresh = (await call('admin', 'POST', '/api/invoices/preview', { customerId: customer.id, shipmentIds: [shipment.id] })).json() as InvoiceSnapshot
    expect(fresh.totals.remaining).toBe('890.00')

    await expect(prisma.invoice.update({ where: { id: saved.id }, data: { totalAmount: '1.00' } })).rejects.toThrow(/cannot be changed or deleted/i)
    await expect(prisma.invoice.delete({ where: { id: saved.id } })).rejects.toThrow(/cannot be changed or deleted/i)
    expect(await prisma.auditLog.count({ where: { entityType: 'Invoice', entityId: saved.id } })).toBe(1)

    const list = (await call('admin', 'GET', `/api/invoices/customers/${customer.id}`)).json() as Array<{ invoiceNumber: string }>
    expect(list.map((i) => i.invoiceNumber)).toEqual([saved.invoiceNumber])
  })

  it('PDF: a branded download copy and a plain print copy, both rendered from the saved copy', async () => {
    const { customer, shipment } = await customerWith({ fund: '1000.00', arrive: true })
    const saved = (await call('admin', 'POST', '/api/invoices', { customerId: customer.id, shipmentIds: [shipment.id] })).json() as { id: string; invoiceNumber: string }
    for (const mode of ['download', 'print']) {
      const res = await app.inject({ method: 'GET', url: `/api/invoices/${saved.id}/pdf?mode=${mode}`, headers: { authorization: `Bearer ${tokens.admin}` } })
      expect(res.statusCode).toBe(200)
      expect(res.headers['content-type']).toContain('application/pdf')
      expect(res.rawPayload.subarray(0, 5).toString()).toBe('%PDF-')
      expect(res.rawPayload.length).toBeGreaterThan(2000)
      expect(String(res.headers['content-disposition'])).toContain(saved.invoiceNumber)
    }
    const row = await prisma.invoice.findUniqueOrThrow({ where: { id: saved.id } })
    const direct = await renderInvoicePdf(row.snapshot as unknown as InvoiceSnapshot, 'print')
    expect(direct.subarray(0, 5).toString()).toBe('%PDF-')
    expect((await app.inject({ method: 'GET', url: '/api/invoices/00000000-0000-4000-8000-000000000000/pdf', headers: { authorization: `Bearer ${tokens.admin}` } })).statusCode).toBe(404)
  })

  it('Admin and Owner can issue and read invoices; others cannot unless the Admin allows them', async () => {
    const { customer, shipment } = await customerWith({})
    const body = { customerId: customer.id, shipmentIds: [shipment.id] }
    expect((await call('owner', 'POST', '/api/invoices/preview', body)).statusCode).toBe(200)
    expect((await call('owner', 'GET', `/api/invoices/customers/${customer.id}`)).statusCode).toBe(200)
    for (const role of ['turkey', 'lebanon']) {
      expect((await call(role, 'POST', '/api/invoices/preview', body)).statusCode).toBe(403)
      expect((await call(role, 'POST', '/api/invoices', body)).statusCode).toBe(403)
      expect((await call(role, 'GET', `/api/invoices/customers/${customer.id}`)).statusCode).toBe(403)
    }
    const turkey = await prisma.user.findUniqueOrThrow({ where: { email: 'turkey@dev.shiperp.local' } })
    await prisma.user.update({ where: { id: turkey.id }, data: { permissionGrants: [...turkey.permissionGrants, 'invoices:read', 'invoices:write'] } })
    try {
      expect((await call('turkey', 'POST', '/api/invoices/preview', body)).statusCode).toBe(200)
    } finally {
      await prisma.user.update({ where: { id: turkey.id }, data: { permissionGrants: turkey.permissionGrants } })
    }
    expect((await call('turkey', 'POST', '/api/invoices/preview', body)).statusCode).toBe(403)
  })

  it('shipments of another customer, or none, are refused', async () => {
    const a = await customerWith({})
    const b = await customerWith({})
    const wrong = await call('admin', 'POST', '/api/invoices', { customerId: a.customer.id, shipmentIds: [b.shipment.id] })
    expect(wrong.statusCode).toBe(422)
    expect(wrong.json().error.code).toBe('SHIPMENT_NOT_ON_CUSTOMER')
    expect((await call('admin', 'POST', '/api/invoices', { customerId: a.customer.id, shipmentIds: [] })).statusCode).toBe(400)
    expect(await prisma.invoice.count({ where: { customerId: a.customer.id } })).toBe(0)
  })
})
