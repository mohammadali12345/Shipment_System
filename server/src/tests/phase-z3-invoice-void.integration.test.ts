/**
 * Phase 4 (D-4): voiding an invoice. A reason and the void right are required; the original invoice and its saved copy
 * are never touched; the PDF shows VOID; a replacement links back; payments and balances do not change. Isolated DB only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'
import { makeWorld } from './fixtures.js'

const prisma = new PrismaClient()
const TAG = `PHASE-Z3-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Invoice void (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  let ownerGrants: string[] = []

  const call = (role: string, method: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } })
  const issue = async (customerId: string, shipmentIds: string[], extra: object = {}) => {
    const res = await call('admin', 'POST', '/api/invoices', { customerId, shipmentIds, clientMutationId: uid('inv'), ...extra })
    return res
  }

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin', 'finance', 'turkey']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
    ownerGrants = (await prisma.user.findUniqueOrThrow({ where: { id: w.owner } })).permissionGrants
  })
  afterAll(async () => {
    await prisma.user.update({ where: { id: w.owner }, data: { permissionGrants: ownerGrants } })
    await app.close()
    await prisma.$disconnect()
  })

  it('who may void: the Admin by default; the Owner only when the Admin grants it; nobody else', async () => {
    const d = await w.readyDelivery()
    const inv = (await issue(d.customer.id, [d.shipment.id])).json()
    for (const role of ['finance', 'turkey', 'owner']) {
      expect((await call(role, 'POST', `/api/invoices/${inv.id}/void`, { reason: 'Wrong shipment on it' })).statusCode, role).toBe(403)
    }
    await prisma.user.update({ where: { id: w.owner }, data: { permissionGrants: [...ownerGrants, 'invoices:void'] } })
    expect((await call('owner', 'POST', `/api/invoices/${inv.id}/void`, { reason: 'Owner voids after a grant' })).statusCode).toBe(200)
    await prisma.user.update({ where: { id: w.owner }, data: { permissionGrants: ownerGrants } })
  })

  it('a reason is required; a void happens once; the original invoice and its saved copy never change', async () => {
    const d = await w.readyDelivery()
    const inv = (await issue(d.customer.id, [d.shipment.id])).json()
    const before = await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })
    expect((await call('admin', 'POST', `/api/invoices/${inv.id}/void`, { reason: '' })).statusCode).toBe(422)
    expect((await call('admin', 'POST', `/api/invoices/${inv.id}/void`, { reason: 'no' })).statusCode).toBe(422)
    expect((await call('admin', 'POST', `/api/invoices/00000000-0000-4000-8000-000000000000/void`, { reason: 'Does not exist' })).statusCode).toBe(404)
    const done = await call('admin', 'POST', `/api/invoices/${inv.id}/void`, { reason: 'Customer asked for a corrected invoice' })
    expect(done.statusCode).toBe(200)
    const again = await call('admin', 'POST', `/api/invoices/${inv.id}/void`, { reason: 'Trying a second time' })
    expect(again.statusCode).toBe(409)
    expect(again.json().error.code).toBe('ALREADY_VOID')

    const after = await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })
    expect(JSON.stringify(after)).toBe(JSON.stringify(before)) // not one field of the invoice changed
    const audit = await prisma.auditLog.findFirst({ where: { entityType: 'Invoice', entityId: inv.id, action: 'STATUS_CHANGE' } })
    expect(JSON.stringify(audit?.afterJson)).toContain('Customer asked for a corrected invoice')

    // the database itself refuses edits and deletes of the invoice and of the void record
    await expect(prisma.$executeRawUnsafe(`UPDATE invoices SET total_amount = 1 WHERE id = '${inv.id}'::uuid`)).rejects.toThrow(/cannot be changed or deleted/)
    await expect(prisma.$executeRawUnsafe(`DELETE FROM invoices WHERE id = '${inv.id}'::uuid`)).rejects.toThrow(/cannot be changed or deleted/)
    await expect(prisma.$executeRawUnsafe(`UPDATE invoice_voids SET reason = 'changed' WHERE invoice_id = '${inv.id}'::uuid`)).rejects.toThrow(/cannot be changed or deleted/)
    await expect(prisma.$executeRawUnsafe(`DELETE FROM invoice_voids WHERE invoice_id = '${inv.id}'::uuid`)).rejects.toThrow(/cannot be changed or deleted/)
  })

  it('voiding changes no payment and no balance, and frees the shipments for a new invoice', async () => {
    const d = await w.readyDelivery()
    const inv = (await issue(d.customer.id, [d.shipment.id])).json()
    const balance = await w.bal(d.account.id)
    const entries = await prisma.ledgerEntry.count({ where: { account: { customerId: d.customer.id } } })
    const shipmentsBefore = (await call('admin', 'GET', `/api/invoices/customers/${d.customer.id}/shipments`)).json() as Array<{ id: string; onInvoices: string[]; onVoidInvoices: string[] }>
    expect(shipmentsBefore.find((s) => s.id === d.shipment.id)?.onInvoices).toEqual([inv.invoiceNumber])

    expect((await call('admin', 'POST', `/api/invoices/${inv.id}/void`, { reason: 'Issued by mistake' })).statusCode).toBe(200)
    expect(await w.bal(d.account.id)).toBe(balance)
    expect(await prisma.ledgerEntry.count({ where: { account: { customerId: d.customer.id } } })).toBe(entries)
    const shipmentsAfter = (await call('admin', 'GET', `/api/invoices/customers/${d.customer.id}/shipments`)).json() as typeof shipmentsBefore
    const row = shipmentsAfter.find((s) => s.id === d.shipment.id)!
    expect(row.onInvoices).toEqual([])
    expect(row.onVoidInvoices).toEqual([inv.invoiceNumber])

    const list = (await call('owner', 'GET', `/api/invoices/customers/${d.customer.id}`)).json() as Array<{ id: string; status: string; voidReason: string | null }>
    expect(list.find((i) => i.id === inv.id)).toMatchObject({ status: 'VOID', voidReason: 'Issued by mistake' })
  })

  it('the PDF of a voided invoice is marked VOID; the saved copy is unchanged', async () => {
    const d = await w.readyDelivery()
    const inv = (await issue(d.customer.id, [d.shipment.id])).json()
    const pdf = async (mode: string) => (await call('admin', 'GET', `/api/invoices/${inv.id}/pdf?mode=${mode}`)).rawPayload
    const plainBefore = await pdf('download')
    const printBefore = await pdf('print')
    expect(plainBefore.subarray(0, 4).toString()).toBe('%PDF')
    expect((await call('admin', 'POST', `/api/invoices/${inv.id}/void`, { reason: 'Printed on the wrong date' })).statusCode).toBe(200)
    const plainAfter = await pdf('download')
    const printAfter = await pdf('print')
    expect(plainAfter.subarray(0, 4).toString()).toBe('%PDF')
    // the marked copies differ from the unmarked ones (a VOID stamp and a header line were added)
    expect(plainAfter.length).toBeGreaterThan(plainBefore.length)
    expect(printAfter.length).toBeGreaterThan(printBefore.length)
    const row = await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })
    expect((row.snapshot as { invoiceNumber: string }).invoiceNumber).toBe(inv.invoiceNumber)
  })

  it('a replacement points back at the voided invoice, only for the same customer, only once, only when the old one is void', async () => {
    const d = await w.readyDelivery()
    const first = (await issue(d.customer.id, [d.shipment.id])).json()
    const notVoid = await issue(d.customer.id, [d.shipment.id], { replacesInvoiceId: first.id })
    expect(notVoid.statusCode).toBe(422)
    expect(notVoid.json().error.code).toBe('REPLACEMENT_NOT_VOID')

    expect((await call('admin', 'POST', `/api/invoices/${first.id}/void`, { reason: 'Rate was wrong' })).statusCode).toBe(200)
    const other = await w.readyDelivery()
    const wrongCustomer = await issue(other.customer.id, [other.shipment.id], { replacesInvoiceId: first.id })
    expect(wrongCustomer.json().error.code).toBe('REPLACEMENT_CUSTOMER_MISMATCH')

    const replacement = await issue(d.customer.id, [d.shipment.id], { replacesInvoiceId: first.id })
    expect(replacement.statusCode).toBe(200)
    expect(replacement.json().replacesInvoiceId).toBe(first.id)
    const second = await issue(d.customer.id, [d.shipment.id], { replacesInvoiceId: first.id })
    expect(second.statusCode).toBe(409)
    expect(second.json().error.code).toBe('ALREADY_REPLACED')

    const list = (await call('admin', 'GET', `/api/invoices/customers/${d.customer.id}`)).json() as Array<{ id: string; replaces: { invoiceNumber: string } | null; replacedBy: { invoiceNumber: string } | null; status: string }>
    expect(list.find((i) => i.id === first.id)).toMatchObject({ status: 'VOID', replacedBy: { invoiceNumber: replacement.json().invoiceNumber } })
    expect(list.find((i) => i.id === replacement.json().id)).toMatchObject({ status: 'ISSUED', replaces: { invoiceNumber: first.invoiceNumber } })
    // the voided one stays readable, with both numbers
    const detail = (await call('admin', 'GET', `/api/invoices/${first.id}`)).json()
    expect(detail.status).toBe('VOID')
    expect(detail.replacedBy.invoiceNumber).toBe(replacement.json().invoiceNumber)
  })
})
