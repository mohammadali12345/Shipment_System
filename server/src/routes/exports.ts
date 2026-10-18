import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { logExport } from '../services/export/exportAudit.js'
import {
  exportAccountLedger,
  exportCollections,
  exportCustomers,
  exportDebts,
  exportDeliveries,
  exportExpenses,
  exportLoads,
  exportReceivings,
  exportReport,
  exportShipments,
} from '../services/export/exportService.js'
import type { ExportFormat } from '../services/export/exportCore.js'

const formatSchema = z.enum(['csv', 'xlsx']).default('xlsx')

function parseFormat(value: string | undefined): ExportFormat {
  return formatSchema.parse(value ?? 'xlsx')
}

export async function exportRoutes(app: FastifyInstance) {
  app.get('/customers', { preHandler: [app.authenticate, requirePermission('customers:read'), requirePermission('customers:export')] }, async (request, reply) => {
    const query = request.query as Record<string, string | undefined>
    const format = parseFormat(query.format)
    const ids = query.ids ? query.ids.split(',').filter(Boolean) : undefined
    const result = await exportCustomers(app.prisma, {
      format,
      search: query.search,
      status: query.status,
      areaId: query.areaId,
      balanceFilter: query.balanceFilter as 'outstanding' | 'clear' | undefined,
      ids,
    })
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'customers-export',
      format,
      filters: { search: query.search, status: query.status, areaId: query.areaId, balanceFilter: query.balanceFilter, ids },
    })
    return reply
      .header('Content-Type', result.contentType)
      .header('Content-Disposition', result.disposition)
      .send(result.body)
  })

  app.get('/debts', { preHandler: [app.authenticate, requirePermission('accounts:read')] }, async (request, reply) => {
    const query = request.query as Record<string, string | undefined>
    const format = parseFormat(query.format)
    const direction =
      query.direction === 'OWES_US' || query.direction === 'WE_OWE' ? query.direction : undefined
    const result = await exportDebts(app.prisma, {
      format,
      search: query.search,
      accountType: query.accountType,
      direction,
      currencyId: query.currencyId,
    })
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'debts-export',
      format,
      filters: query,
    })
    return reply
      .header('Content-Type', result.contentType)
      .header('Content-Disposition', result.disposition)
      .send(result.body)
  })

  app.get('/receivings', { preHandler: [app.authenticate, requirePermission('receiving:read')] }, async (request, reply) => {
    const query = request.query as Record<string, string | undefined>
    const format = parseFormat(query.format)
    const result = await exportReceivings(app.prisma, {
      format,
      search: query.search,
      status: query.status,
      merchantId: query.merchantId,
      goodsTypeId: query.goodsTypeId,
    })
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'receivings-export',
      format,
      filters: query,
    })
    return reply
      .header('Content-Type', result.contentType)
      .header('Content-Disposition', result.disposition)
      .send(result.body)
  })

  app.get('/shipments', { preHandler: [app.authenticate, requirePermission('shipments:read')] }, async (request, reply) => {
    const query = request.query as Record<string, string | undefined>
    const format = parseFormat(query.format)
    const result = await exportShipments(app.prisma, {
      format,
      search: query.search,
      status: query.status,
      loadId: query.loadId,
      customerId: query.customerId,
      method: query.method,
      loadAssignment: query.loadAssignment as 'unassigned' | 'assigned' | undefined,
    })
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'shipments-export',
      format,
      filters: query,
    })
    return reply
      .header('Content-Type', result.contentType)
      .header('Content-Disposition', result.disposition)
      .send(result.body)
  })

  app.get('/collections', { preHandler: [app.authenticate, requirePermission('collections:read')] }, async (request, reply) => {
    const query = request.query as Record<string, string | undefined>
    const format = parseFormat(query.format)
    const driverId = request.authUser!.role === 'DRIVER'
      ? request.authUser!.driverId ?? undefined
      : query.driverId
    const result = await exportCollections(app.prisma, {
      format,
      search: query.search,
      deliveryId: query.deliveryId,
      shipmentId: query.shipmentId,
      customerId: query.customerId,
      driverId,
      currencyId: query.currencyId,
      collectedFrom: query.collectedFrom ? new Date(query.collectedFrom) : undefined,
      collectedTo: query.collectedTo ? new Date(query.collectedTo) : undefined,
    })
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'collections-export',
      format,
      filters: { ...query, driverId },
    })
    return reply
      .header('Content-Type', result.contentType)
      .header('Content-Disposition', result.disposition)
      .send(result.body)
  })

  app.get('/expenses', { preHandler: [app.authenticate, requirePermission('expenses:read')] }, async (request, reply) => {
    const query = request.query as Record<string, string | undefined>
    const format = parseFormat(query.format)
    const loadLinked = query.loadLinked === 'true' ? true : query.loadLinked === 'false' ? false : undefined
    const result = await exportExpenses(app.prisma, {
      format,
      search: query.search,
      loadId: query.loadId,
      category: query.category,
      currencyId: query.currencyId,
      loadLinked,
      office: query.office,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      role: request.authUser!.role,
    })
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'expenses-export',
      format,
      filters: query,
    })
    return reply
      .header('Content-Type', result.contentType)
      .header('Content-Disposition', result.disposition)
      .send(result.body)
  })

  app.get('/deliveries', { preHandler: [app.authenticate, requirePermission('deliveries:read')] }, async (request, reply) => {
    const query = request.query as Record<string, string | undefined>
    const format = parseFormat(query.format)
    const driverId = request.authUser!.role === 'DRIVER'
      ? request.authUser!.driverId ?? undefined
      : query.driverId
    const result = await exportDeliveries(app.prisma, {
      format,
      search: query.search,
      status: query.status,
      paymentStatus: query.paymentStatus,
      driverId,
      areaId: query.areaId,
      loadId: query.loadId,
      customerId: query.customerId,
    })
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'deliveries-export',
      format,
      filters: { ...query, driverId },
    })
    return reply
      .header('Content-Type', result.contentType)
      .header('Content-Disposition', result.disposition)
      .send(result.body)
  })

  app.get('/loads', { preHandler: [app.authenticate, requirePermission('loads:read')] }, async (request, reply) => {
    const query = request.query as Record<string, string | undefined>
    const format = parseFormat(query.format)
    const result = await exportLoads(app.prisma, {
      format,
      search: query.search,
      status: query.status,
      method: query.method,
    })
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'loads-export',
      format,
      filters: query,
    })
    return reply
      .header('Content-Type', result.contentType)
      .header('Content-Disposition', result.disposition)
      .send(result.body)
  })

  app.get('/accounts/:id/ledger', { preHandler: [app.authenticate, requirePermission('accounts:read')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const query = request.query as Record<string, string | undefined>
    const format = parseFormat(query.format)
    const result = await exportAccountLedger(app.prisma, id, {
      format,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      entryType: query.entryType,
    })
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'account-statement-export',
      entityType: 'Account',
      entityId: id,
      format,
      filters: query,
    })
    return reply
      .header('Content-Type', result.contentType)
      .header('Content-Disposition', result.disposition)
      .send(result.body)
  })

  app.get('/reports/:reportKey', { preHandler: [app.authenticate, requirePermission('reports:read')] }, async (request, reply) => {
    const { reportKey } = request.params as { reportKey: string }
    const query = request.query as Record<string, string | undefined>
    const format = parseFormat(query.format)
    const result = await exportReport(app.prisma, reportKey, request.authUser!.permissions, {
      dateFrom: query.dateFrom ? new Date(query.dateFrom) : undefined,
      dateTo: query.dateTo ? new Date(query.dateTo) : undefined,
      currencyId: query.currencyId,
      driverId: query.driverId,
      customerId: query.customerId,
      category: query.category,
    }, format)
    await logExport(app.prisma, {
      userId: request.authUser!.id,
      documentType: 'report-export',
      entityId: reportKey,
      format,
      filters: query,
    })
    return reply
      .header('Content-Type', result.contentType)
      .header('Content-Disposition', result.disposition)
      .send(result.body)
  })
}
