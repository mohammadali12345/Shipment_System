import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { logExport } from '../services/export/exportAudit.js'
import { pdfResponseHeaders } from '../services/documents/documentService.js'
import * as invoiceService from '../services/documents/invoiceService.js'
import { renderInvoicePdf, type InvoiceMode } from '../services/documents/invoicePdf.js'
import { serialize } from '../utils/serialize.js'

const draftBody = z.object({
  customerId: z.string().uuid(),
  shipmentIds: z.array(z.string().uuid()).min(1).max(200),
  notes: z.string().max(500).optional(),
})

export async function invoiceRoutes(app: FastifyInstance) {
  // Shipments of a customer that can go on an invoice.
  app.get('/customers/:customerId/shipments', { preHandler: [app.authenticate, requirePermission('invoices:read')] }, async (request) => {
    const { customerId } = request.params as { customerId: string }
    return serialize(await invoiceService.listInvoiceableShipments(app.prisma, customerId))
  })

  app.get('/customers/:customerId', { preHandler: [app.authenticate, requirePermission('invoices:read')] }, async (request) => {
    const { customerId } = request.params as { customerId: string }
    return serialize(await invoiceService.listInvoices(app.prisma, customerId))
  })

  // What the invoice would look like. Nothing is saved.
  app.post('/preview', { preHandler: [app.authenticate, requirePermission('invoices:write')] }, async (request) => {
    const body = draftBody.parse(request.body)
    return serialize(await invoiceService.buildInvoiceDraft(app.prisma, body))
  })

  // Saves the invoice. The saved copy never changes.
  app.post('/', { preHandler: [app.authenticate, requirePermission('invoices:write')] }, async (request) => {
    const body = draftBody.extend({ clientMutationId: z.string().max(128).optional(), replacesInvoiceId: z.string().uuid().optional() }).parse(request.body)
    const row = await invoiceService.issueInvoice(app.prisma, { ...body, userId: request.authUser!.id })
    return serialize(row)
  })

  // Voids the invoice (the saved copy is never touched). Needs the void right and a written reason.
  app.post('/:id/void', { preHandler: [app.authenticate, requirePermission('invoices:void')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({ reason: z.string().max(1000) }).parse(request.body)
    const voided = await invoiceService.voidInvoice(app.prisma, { invoiceId: id, reason: body.reason, userId: request.authUser!.id })
    return serialize(voided)
  })

  app.get('/:id', { preHandler: [app.authenticate, requirePermission('invoices:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await invoiceService.getInvoice(app.prisma, id))
  })

  // PDF of the saved copy. mode=download is the branded copy, mode=print is the plain black-and-white copy.
  app.get('/:id/pdf', { preHandler: [app.authenticate, requirePermission('invoices:read')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const mode: InvoiceMode = (request.query as { mode?: string }).mode === 'print' ? 'print' : 'download'
    const row = await invoiceService.getInvoice(app.prisma, id)
    const body = await renderInvoicePdf(
      row.snapshot as unknown as invoiceService.InvoiceSnapshot,
      mode,
      row.status === 'VOID' && row.voidedAt ? { voidedAt: row.voidedAt, replacedByNumber: row.replacedBy?.invoiceNumber ?? null } : undefined,
    )
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: `invoice-${mode}-pdf`,
      entityType: 'Invoice',
      entityId: id,
      format: 'pdf',
    })
    const headers = pdfResponseHeaders(`${row.invoiceNumber}${mode === 'print' ? '-print' : ''}.pdf`)
    return reply.header('Content-Type', headers['Content-Type']).header('Content-Disposition', headers['Content-Disposition']).send(body)
  })
}
