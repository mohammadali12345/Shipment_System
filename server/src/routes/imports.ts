import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import {
  cancelImportJob,
  commitImportJob,
  exportImportIssues,
  getImportMappingSuggestion,
  listImportJobs,
  uploadImportJob,
  validateImportJob,
} from '../services/import/importService.js'
import type { ImportEntityType } from '@prisma/client'
import { AppError } from '../utils/errors.js'

const entitySchema = z.enum([
  'CUSTOMERS',
  'MERCHANTS',
  'RECEIVINGS',
  'SHIPMENTS',
  'LOADS',
  'OPENING_BALANCES',
  'EXPENSES',
  'TRANSFERS',
  'WRITE_OFFS',
])

function assertImportEntity(role: string, entityType: ImportEntityType) {
  const financial = ['OPENING_BALANCES', 'EXPENSES', 'TRANSFERS', 'WRITE_OFFS']
  if (financial.includes(entityType) && !['OWNER', 'ADMIN', 'FINANCE'].includes(role)) {
    throw new AppError('FORBIDDEN', 'Financial import not permitted for this role.', 403)
  }
  if (
    ['CUSTOMERS', 'MERCHANTS', 'RECEIVINGS', 'SHIPMENTS', 'LOADS'].includes(entityType) &&
    role === 'FINANCE'
  ) {
    throw new AppError('FORBIDDEN', 'Finance role may only import financial templates.', 403)
  }
  if (role === 'LEBANON_OPERATIONS' || role === 'DRIVER') {
    throw new AppError('FORBIDDEN', 'Import not permitted for this role.', 403)
  }
}

export async function importRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [app.authenticate, requirePermission('imports:read')] }, async (request) => {
    return listImportJobs(app.prisma, request.authUser!.id)
  })

  app.post('/upload', { preHandler: [app.authenticate, requirePermission('imports:write')] }, async (request, reply) => {
    const data = await request.file()
    if (!data) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'File is required.' } })
    }
    const entityType = entitySchema.parse((request.query as { entityType?: string }).entityType)
    assertImportEntity(request.authUser!.role, entityType)
    const allowDuplicateFile = (request.query as { allowDuplicateFile?: string }).allowDuplicateFile === 'true'
    const buffer = await data.toBuffer()
    const job = await uploadImportJob(app.prisma, {
      entityType,
      fileName: data.filename,
      buffer,
      mimeType: data.mimetype,
      userId: request.authUser!.id,
      allowDuplicateFile: allowDuplicateFile && ['OWNER', 'ADMIN'].includes(request.authUser!.role),
    })
    return reply.status(201).send(job)
  })

  app.get('/:jobId/mapping', { preHandler: [app.authenticate, requirePermission('imports:read')] }, async (request) => {
    const { jobId } = request.params as { jobId: string }
    return getImportMappingSuggestion(app.prisma, jobId, request.authUser!.id)
  })

  app.post('/:jobId/validate', { preHandler: [app.authenticate, requirePermission('imports:write')] }, async (request) => {
    const { jobId } = request.params as { jobId: string }
    const body = z
      .object({
        columnMapping: z.record(z.string(), z.string()).optional(),
        preferDayFirst: z.boolean().optional(),
      })
      .parse(request.body ?? {})
    const job = await validateImportJob(app.prisma, {
      jobId,
      userId: request.authUser!.id,
      columnMapping: body.columnMapping,
      preferDayFirst: body.preferDayFirst,
    })
    return job
  })

  app.post('/:jobId/commit', { preHandler: [app.authenticate, requirePermission('imports:commit')] }, async (request) => {
    const { jobId } = request.params as { jobId: string }
    const body = z
      .object({
        commitToken: z.string().uuid(),
        skipPossibleDuplicates: z.boolean().optional(),
      })
      .parse(request.body)
    const job = await commitImportJob(app.prisma, {
      jobId,
      userId: request.authUser!.id,
      commitToken: body.commitToken,
      skipPossibleDuplicates: body.skipPossibleDuplicates,
    })
    return job
  })

  app.post('/:jobId/cancel', { preHandler: [app.authenticate, requirePermission('imports:write')] }, async (request) => {
    const { jobId } = request.params as { jobId: string }
    return cancelImportJob(app.prisma, jobId, request.authUser!.id)
  })

  app.get('/:jobId/issues', { preHandler: [app.authenticate, requirePermission('imports:read')] }, async (request, reply) => {
    const { jobId } = request.params as { jobId: string }
    const format = (request.query as { format?: string }).format === 'csv' ? 'csv' : 'xlsx'
    const result = await exportImportIssues(app.prisma, jobId, request.authUser!.id, format)
    return reply
      .header('Content-Type', result.contentType)
      .header('Content-Disposition', `attachment; filename="${result.filename}"`)
      .send(result.body)
  })

  app.get('/:jobId', { preHandler: [app.authenticate, requirePermission('imports:read')] }, async (request, reply) => {
    const { jobId } = request.params as { jobId: string }
    const job = await app.prisma.importJob.findUnique({
      where: { id: jobId },
      include: { issues: { take: 500, orderBy: { rowNumber: 'asc' } }, uploadedBy: { select: { name: true, email: true } } },
    })
    if (!job) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Job not found.' } })
    return job
  })
}
