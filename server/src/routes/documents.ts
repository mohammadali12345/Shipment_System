import { dayBound } from '../utils/businessDay.js'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { driverScope } from '../utils/driverScope.js'
import { requirePermission } from '../middleware/auth.js'
import { logExport } from '../services/export/exportAudit.js'
import {
  generateAccountStatementPdf,
  generateCollectionReceiptPdf,
  generatePaymentReceiptPdf,
  generateCollectionReportPdf,
  generateCustomerStatementPdf,
  generateCreditNotePdf,
  generateDriverDeliverySheetPdf,
  generateFinancialReportPdf,
  generateLoadManifestPdf,
  generatePackingListPdf,
  pdfResponseHeaders,
} from '../services/documents/documentService.js'

export function sendPdf(reply: import('fastify').FastifyReply, result: { body: Buffer; filename: string }) {
  const headers = pdfResponseHeaders(result.filename)
  return reply.header('Content-Type', headers['Content-Type']).header('Content-Disposition', headers['Content-Disposition']).send(result.body)
}

export async function documentRoutes(app: FastifyInstance) {
  app.get('/customers/:id/statement', { preHandler: [app.authenticate, requirePermission('customers:read'), requirePermission('finance:sensitive')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const query = request.query as Record<string, string | undefined>
    const result = await generateCustomerStatementPdf(app.prisma, id, {
      from: dayBound(query.from, 'from'),
      to: dayBound(query.to, 'to'),
      currencyId: query.currencyId,
    })
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'customer-statement-pdf',
      entityType: 'Customer',
      entityId: id,
      format: 'pdf',
      filters: query,
    })
    return sendPdf(reply, result)
  })

  app.get('/credit-notes/:id/pdf', { preHandler: [app.authenticate, requirePermission('customers:read')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = await generateCreditNotePdf(app.prisma, id)
    await logExport(app.prisma, { userId: request.authUser!.id, documentType: 'credit-note-pdf', entityType: 'CreditNote', entityId: id, format: 'pdf', filters: {} })
    return sendPdf(reply, result)
  })

  app.get('/accounts/:id/statement', { preHandler: [app.authenticate, requirePermission('accounts:read')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const query = request.query as Record<string, string | undefined>
    const result = await generateAccountStatementPdf(app.prisma, id, {
      from: dayBound(query.from, 'from'),
      to: dayBound(query.to, 'to'),
      entryType: query.entryType,
    })
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'account-statement-pdf',
      entityType: 'Account',
      entityId: id,
      format: 'pdf',
      filters: query,
    })
    return sendPdf(reply, result)
  })

  app.get('/collections/:id/receipt', { preHandler: [app.authenticate, requirePermission('collections:read')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = await generateCollectionReceiptPdf(app.prisma, id)
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'collection-receipt-pdf',
      entityType: 'Collection',
      entityId: id,
      format: 'pdf',
    })
    return sendPdf(reply, result)
  })

  app.get('/payments/:id/receipt', { preHandler: [app.authenticate, requirePermission('accounts:read')] }, async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params)
    const result = await generatePaymentReceiptPdf(app.prisma, id)
    await logExport(app.prisma, { userId: request.authUser!.id, documentType: 'payment-receipt-pdf', entityType: 'LedgerEntry', entityId: id, format: 'pdf' })
    return sendPdf(reply, result)
  })

  app.get('/receivings/:id/packing-list', { preHandler: [app.authenticate, requirePermission('receiving:read')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = await generatePackingListPdf(app.prisma, id)
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'packing-list-pdf',
      entityType: 'Receiving',
      entityId: id,
      format: 'pdf',
    })
    return sendPdf(reply, result)
  })

  app.get('/loads/:id/manifest', { preHandler: [app.authenticate, requirePermission('loads:read')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = await generateLoadManifestPdf(app.prisma, id)
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'load-manifest-pdf',
      entityType: 'Load',
      entityId: id,
      format: 'pdf',
    })
    return sendPdf(reply, result)
  })

  app.get('/drivers/:id/delivery-sheet', { preHandler: [app.authenticate, requirePermission('drivers:read')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const query = request.query as Record<string, string | undefined>
    if (request.authUser!.role === 'DRIVER' && request.authUser!.driverId !== id) {
      throw new (await import('../utils/errors.js')).AppError('FORBIDDEN', 'You can only print your own delivery sheet.', 403)
    }
    const result = await generateDriverDeliverySheetPdf(app.prisma, id, {
      date: query.date ? new Date(query.date) : undefined,
    })
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'driver-delivery-sheet-pdf',
      entityType: 'Driver',
      entityId: id,
      format: 'pdf',
      filters: query,
    })
    return sendPdf(reply, result)
  })

  app.get('/reports/collections', { preHandler: [app.authenticate, requirePermission('collections:read')] }, async (request, reply) => {
    const query = request.query as Record<string, string | undefined>
    const driverId = driverScope(request) ?? query.driverId
    const result = await generateCollectionReportPdf(app.prisma, {
      driverId,
      customerId: query.customerId,
      currencyId: query.currencyId,
      collectedFrom: query.collectedFrom ? new Date(query.collectedFrom) : undefined,
      collectedTo: query.collectedTo ? new Date(query.collectedTo) : undefined,
    })
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'collection-report-pdf',
      format: 'pdf',
      filters: { ...query, driverId },
    })
    return sendPdf(reply, result)
  })

  app.get('/reports/:reportKey/pdf', { preHandler: [app.authenticate, requirePermission('reports:read')] }, async (request, reply) => {
    const { reportKey } = request.params as { reportKey: string }
    const query = request.query as Record<string, string | undefined>
    if (reportKey !== 'expenses' && reportKey !== 'load-profit') {
      throw new (await import('../utils/errors.js')).AppError('INVALID_REPORT', 'PDF export is available for expenses and load-profit reports.', 422)
    }
    const result = await generateFinancialReportPdf(app.prisma, reportKey, request.authUser!.permissions, {
      dateFrom: dayBound(query.dateFrom, 'from'),
      dateTo: dayBound(query.dateTo, 'to'),
      currencyId: query.currencyId,
      category: query.category,
    })
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: `${reportKey}-report-pdf`,
      entityId: reportKey,
      format: 'pdf',
      filters: query,
    })
    return sendPdf(reply, result)
  })
}
