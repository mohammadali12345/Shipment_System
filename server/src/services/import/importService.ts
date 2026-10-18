import { randomUUID } from 'node:crypto'
import type { ImportEntityType, ImportJobStatus, PrismaClient } from '@prisma/client'
import { AppError } from '../../utils/errors.js'
import { assertFileSafety, rejectMacroWorkbooks, sha256File } from './parser/fileSafety.js'
import { parseCsvBuffer } from './parser/parseCsv.js'
import { parseXlsxBuffer } from './parser/parseXlsx.js'
import { writeStagingFile, readStagingFile, deleteStagingFile } from './importStaging.js'
import type {
  CommitImportInput,
  ImportJobMetadata,
  ImportPreviewResult,
  UploadImportInput,
  ValidateImportInput,
  ParsedSheet,
} from './importTypes.js'
import {
  buildDefaultMapping,
  detectColumns,
  getFieldDefsForEntity,
  validateRequiredMapping,
} from './validators/columnMapping.js'
import { validateCustomerRows } from './adapters/customerImportAdapter.js'
import { validateMerchantRows } from './adapters/merchantImportAdapter.js'
import { commitCustomerImportRows } from './commit/customerCommit.js'
import { commitMerchantImportRows } from './commit/merchantCommit.js'
import { logImportEvent } from './importAudit.js'
import { buildReconciliationSummary } from './reconciliation/reconciliationReport.js'
import { PREVIEW_ROW_CAP } from './importConstants.js'
import { rowsToCsv, rowsToXlsx } from '../export/exportCore.js'

async function parseSheet(format: 'CSV' | 'XLSX', buffer: Buffer, sheetName?: string): Promise<ParsedSheet> {
  if (format === 'CSV') return parseCsvBuffer(buffer)
  return parseXlsxBuffer(buffer, sheetName)
}

function countPreview(validations: Array<{ classification: string; issues: Array<{ severity: string }> }>) {
  let valid = 0
  let warnings = 0
  let invalid = 0
  let newC = 0
  let matched = 0
  let possibleDuplicate = 0
  let skipped = 0
  for (const v of validations) {
    const hasError = v.issues.some((i) => i.severity === 'ERROR')
    const hasWarn = v.issues.some((i) => i.severity === 'WARNING')
    if (hasError || v.classification === 'INVALID') invalid++
    else valid++
    if (hasWarn) warnings++
    if (v.classification === 'NEW') newC++
    if (v.classification === 'MATCHED_EXISTING') matched++
    if (v.classification === 'POSSIBLE_DUPLICATE') possibleDuplicate++
    if (v.classification === 'SKIPPED') skipped++
  }
  return { valid, warnings, invalid, new: newC, matched, possibleDuplicate, skipped }
}

export async function uploadImportJob(prisma: PrismaClient, input: UploadImportInput) {
  rejectMacroWorkbooks(input.fileName)
  const format = assertFileSafety(input.fileName, input.buffer, input.mimeType)
  const fileHash = sha256File(input.buffer)

  const prior = await prisma.importJob.findFirst({
    where: {
      fileHash,
      status: { notIn: ['CANCELLED', 'FAILED'] },
    },
    orderBy: { createdAt: 'desc' },
  })

  if (prior && !input.allowDuplicateFile) {
    throw new AppError(
      'IMPORT_DUPLICATE_FILE',
      `This file was already uploaded (${prior.fileName}, ${prior.status}). Owner/Admin may pass allowDuplicateFile to continue.`,
      409,
      { existingJobId: prior.id, fileHash },
    )
  }

  const job = await prisma.importJob.create({
    data: {
      entityType: input.entityType,
      fileName: input.fileName,
      fileHash,
      fileSize: input.buffer.length,
      sourceFormat: format,
      status: 'UPLOADED',
      uploadedById: input.userId,
      metadata: {
        duplicateFileWarning: Boolean(prior),
        allowDuplicateFile: Boolean(input.allowDuplicateFile),
      },
    },
  })

  const stagingPath = await writeStagingFile(job.id, input.buffer)
  await prisma.importJob.update({
    where: { id: job.id },
    data: { metadata: { ...(job.metadata as object), stagingPath } },
  })

  await logImportEvent(prisma, {
    userId: input.userId,
    jobId: job.id,
    action: 'upload',
    fileName: input.fileName,
    fileHash,
    entityType: input.entityType,
    status: 'UPLOADED',
  })

  return prisma.importJob.findUniqueOrThrow({ where: { id: job.id } })
}

export async function getImportMappingSuggestion(prisma: PrismaClient, jobId: string, userId: string) {
  const job = await assertJobAccess(prisma, jobId, userId)
  const sheet = await loadSheet(job)
  const detected = detectColumns(sheet, job.entityType)
  const columnMapping = buildDefaultMapping(detected)
  return {
    jobId: job.id,
    entityType: job.entityType,
    detectedColumns: detected,
    fieldDefs: getFieldDefsForEntity(job.entityType),
    columnMapping,
    unmapped: detected.map((d) => d.sourceHeader).filter((h) => !Object.values(columnMapping).includes(h)),
  }
}

async function loadSheet(job: { id: string; sourceFormat: 'CSV' | 'XLSX'; metadata: unknown }) {
  const meta = job.metadata as ImportJobMetadata
  if (!meta.stagingPath) throw new AppError('IMPORT_NO_FILE', 'Staging file missing.', 400)
  // The uploaded file is kept in a temporary folder on the server. On a hosting service that restarts or sleeps the
  // folder is emptied, so a missing file is a normal event: ask for the upload again instead of failing with a 500.
  const buffer = await readStagingFile(meta.stagingPath).catch((err: NodeJS.ErrnoException) => {
    if (err?.code === 'ENOENT') throw new AppError('IMPORT_FILE_EXPIRED', 'The uploaded file is no longer available (the server was restarted). Upload the file again.', 409)
    throw err
  })
  return parseSheet(job.sourceFormat, buffer, meta.sheetName)
}

async function assertJobAccess(prisma: PrismaClient, jobId: string, userId: string) {
  const job = await prisma.importJob.findUnique({ where: { id: jobId } })
  if (!job) throw new AppError('NOT_FOUND', 'Import job not found.', 404)
  if (job.uploadedById !== userId) {
    const uploader = await prisma.user.findUnique({ where: { id: userId } })
    if (!uploader || !['OWNER', 'ADMIN'].includes(uploader.role)) {
      throw new AppError('FORBIDDEN', 'Cannot access this import job.', 403)
    }
  }
  return job
}

export async function validateImportJob(prisma: PrismaClient, input: ValidateImportInput) {
  const job = await assertJobAccess(prisma, input.jobId, input.userId)
  if (!['UPLOADED', 'PREVIEW_READY', 'FAILED_VALIDATION'].includes(job.status)) {
    throw new AppError('IMPORT_INVALID_STATE', `Cannot validate job in status ${job.status}.`, 400)
  }

  await prisma.importJob.update({
    where: { id: job.id },
    data: { status: 'VALIDATING' },
  })

  const meta = job.metadata as ImportJobMetadata
  const sheet = await loadSheet(job)
  const columnMapping = input.columnMapping ?? meta.columnMapping ?? buildDefaultMapping(detectColumns(sheet, job.entityType))

  const missing = validateRequiredMapping(job.entityType, columnMapping)
  if (missing.length) {
    await prisma.importJob.update({
      where: { id: job.id },
      data: {
        status: 'FAILED_VALIDATION',
        errorSummary: `Missing required column mapping: ${missing.join(', ')}`,
      },
    })
    throw new AppError('IMPORT_MAPPING', `Map required fields: ${missing.join(', ')}`, 400)
  }

  const preferDayFirst = input.preferDayFirst ?? (meta as { preferDayFirst?: boolean }).preferDayFirst ?? true

  let preview: ImportPreviewResult
  const allIssues: Array<{
    rowNumber: number
    severity: 'ERROR' | 'WARNING'
    columnName?: string
    fieldKey?: string
    message: string
    sourceValue?: string
    classification?: string
  }> = []

  if (job.entityType === 'CUSTOMERS') {
    const validations = await validateCustomerRows(prisma, sheet, columnMapping, { preferDayFirst })
    const counts = countPreview(validations)
    preview = {
      detectedColumns: detectColumns(sheet, job.entityType),
      fieldDefs: getFieldDefsForEntity(job.entityType),
      columnMapping,
      rows: validations.slice(0, PREVIEW_ROW_CAP).map((v) => ({
        rowNumber: v.rowNumber,
        classification: v.classification,
        mapped: v.mapped,
        existingId: v.existingId,
        existingCode: v.existingCode,
      })),
      counts: { total: validations.length, ...counts },
    }
    for (const v of validations) {
      for (const issue of v.issues) {
        allIssues.push({
          rowNumber: v.rowNumber,
          severity: issue.severity,
          fieldKey: issue.fieldKey,
          columnName: issue.columnName,
          message: issue.message,
          sourceValue: issue.sourceValue,
          classification: v.classification,
        })
      }
    }
  } else if (job.entityType === 'MERCHANTS') {
    const validations = await validateMerchantRows(prisma, sheet, columnMapping)
    const counts = countPreview(validations)
    preview = {
      detectedColumns: detectColumns(sheet, job.entityType),
      fieldDefs: getFieldDefsForEntity(job.entityType),
      columnMapping,
      rows: validations.slice(0, PREVIEW_ROW_CAP).map((v) => ({
        rowNumber: v.rowNumber,
        classification: v.classification,
        mapped: v.mapped,
        existingId: v.existingId,
        existingCode: v.existingCode,
      })),
      counts: { total: validations.length, ...counts },
    }
    for (const v of validations) {
      for (const issue of v.issues) {
        allIssues.push({ rowNumber: v.rowNumber, severity: issue.severity, fieldKey: issue.fieldKey, message: issue.message, classification: v.classification })
      }
    }
  } else {
    throw new AppError('IMPORT_NOT_IMPLEMENTED', `${job.entityType} import adapter awaits client source template review.`, 501)
  }

  const commitToken = randomUUID()
  const status: ImportJobStatus = preview.counts.invalid > 0 && preview.counts.valid === 0 ? 'FAILED_VALIDATION' : 'PREVIEW_READY'

  await prisma.$transaction(async (tx) => {
    await tx.importIssue.deleteMany({ where: { importJobId: job.id } })
    if (allIssues.length) {
      await tx.importIssue.createMany({
        data: allIssues.slice(0, 5000).map((i) => ({
          importJobId: job.id,
          rowNumber: i.rowNumber,
          severity: i.severity,
          columnName: i.columnName,
          fieldKey: i.fieldKey,
          message: i.message,
          sourceValue: i.sourceValue,
          classification: i.classification as import('@prisma/client').ImportPreviewClassification | undefined,
        })),
      })
    }
    await tx.importJob.update({
      where: { id: job.id },
      data: {
        status,
        validatedAt: new Date(),
        commitToken,
        totalRows: preview.counts.total,
        validRows: preview.counts.valid,
        warningRows: preview.counts.warnings,
        invalidRows: preview.counts.invalid,
        duplicateRows: preview.counts.possibleDuplicate,
        metadata: {
          ...meta,
          columnMapping,
          preferDayFirst,
          preview,
        } as object,
        errorSummary: status === 'FAILED_VALIDATION' ? 'All rows invalid.' : null,
      },
    })
  })

  await logImportEvent(prisma, {
    userId: input.userId,
    jobId: job.id,
    action: 'validate',
    fileName: job.fileName,
    fileHash: job.fileHash,
    entityType: job.entityType,
    status,
    rowCounts: preview.counts as unknown as Record<string, number>,
  })

  return prisma.importJob.findUniqueOrThrow({
    where: { id: job.id },
    include: { issues: { take: 200, orderBy: { rowNumber: 'asc' } } },
  })
}

export async function commitImportJob(prisma: PrismaClient, input: CommitImportInput) {
  const job = await assertJobAccess(prisma, input.jobId, input.userId)
  if (job.status !== 'PREVIEW_READY') {
    throw new AppError('IMPORT_INVALID_STATE', 'Job must be in PREVIEW_READY to commit.', 400)
  }
  if (!job.commitToken || job.commitToken !== input.commitToken) {
    throw new AppError('IMPORT_COMMIT_TOKEN', 'Invalid or expired commit token. Re-run preview.', 400)
  }
  const meta = job.metadata as ImportJobMetadata
  if (meta.commitLockedAt) {
    throw new AppError('IMPORT_ALREADY_COMMITTING', 'Import commit already in progress or completed.', 409)
  }

  await prisma.importJob.update({
    where: { id: job.id },
    data: { status: 'IMPORTING', metadata: { ...meta, commitLockedAt: new Date().toISOString() } as object, commitToken: null },
  })

  const sheet = await loadSheet(job)
  const columnMapping = meta.columnMapping ?? {}
  const preferDayFirst = (meta as { preferDayFirst?: boolean }).preferDayFirst ?? true

  let inserted = 0
  let skipped = 0
  let duplicate = 0

  try {
    if (job.entityType === 'CUSTOMERS') {
      const validations = await validateCustomerRows(prisma, sheet, columnMapping, { preferDayFirst })
      const commitRows = validations.filter((v) => v.classification !== 'INVALID')
      const result = await commitCustomerImportRows(prisma, {
        jobId: job.id,
        userId: input.userId,
        rows: commitRows,
        skipPossibleDuplicates: input.skipPossibleDuplicates ?? true,
      })
      inserted = result.inserted
      skipped = result.skipped
      duplicate = result.duplicate
    } else if (job.entityType === 'MERCHANTS') {
      const validations = await validateMerchantRows(prisma, sheet, columnMapping)
      const result = await commitMerchantImportRows(prisma, {
        jobId: job.id,
        userId: input.userId,
        rows: validations,
      })
      inserted = result.inserted
      skipped = result.skipped
    } else {
      throw new AppError('IMPORT_NOT_IMPLEMENTED', `${job.entityType} commit awaits client templates.`, 501)
    }

    const customerCount = await prisma.customer.count({ where: { deletedAt: null } })
    const reconciliation = buildReconciliationSummary(
      {
        customers: (meta.preview?.counts.new ?? 0) as number,
        inserted,
      },
      { customers: customerCount, inserted },
    )

    await prisma.importJob.update({
      where: { id: job.id },
      data: {
        status: 'COMPLETED',
        committedAt: new Date(),
        insertedRows: inserted,
        skippedRows: skipped,
        duplicateRows: duplicate,
        metadata: { ...meta, reconciliation } as object,
      },
    })

    await logImportEvent(prisma, {
      userId: input.userId,
      jobId: job.id,
      action: 'commit',
      fileName: job.fileName,
      fileHash: job.fileHash,
      entityType: job.entityType,
      status: 'COMPLETED',
      rowCounts: { inserted, skipped, duplicate },
    })
  } catch (e) {
    await prisma.importJob.update({
      where: { id: job.id },
      data: {
        status: 'FAILED',
        errorSummary: e instanceof Error ? e.message : 'Commit failed',
      },
    })
    throw e
  }

  return prisma.importJob.findUniqueOrThrow({ where: { id: job.id } })
}

export async function listImportJobs(prisma: PrismaClient, userId: string, limit = 50) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } })
  const where =
    user.role === 'OWNER' || user.role === 'ADMIN'
      ? {}
      : { uploadedById: userId }
  return prisma.importJob.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: { uploadedBy: { select: { id: true, name: true, email: true } } },
  })
}

export async function exportImportIssues(
  prisma: PrismaClient,
  jobId: string,
  userId: string,
  format: 'csv' | 'xlsx',
) {
  const job = await assertJobAccess(prisma, jobId, userId)
  const issues = await prisma.importIssue.findMany({
    where: { importJobId: jobId },
    orderBy: [{ rowNumber: 'asc' }, { severity: 'asc' }],
  })
  const rows = issues.map((i) => ({
    row: String(i.rowNumber),
    severity: i.severity,
    column: i.columnName ?? '',
    field: i.fieldKey ?? '',
    message: i.message,
    value: i.sourceValue ?? '',
    classification: i.classification ?? '',
  }))
  const columns = [
    { key: 'row', header: 'Row' },
    { key: 'severity', header: 'Severity' },
    { key: 'column', header: 'Column' },
    { key: 'field', header: 'Field' },
    { key: 'message', header: 'Message' },
    { key: 'value', header: 'Source Value' },
    { key: 'classification', header: 'Classification' },
  ]
  if (format === 'csv') {
    return { body: rowsToCsv(rows, columns), contentType: 'text/csv; charset=utf-8', filename: `import-issues-${job.id}.csv` }
  }
  const body = await rowsToXlsx(rows, columns, 'Issues')
  return {
    body,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `import-issues-${job.id}.xlsx`,
  }
}

export async function cancelImportJob(prisma: PrismaClient, jobId: string, userId: string) {
  const job = await assertJobAccess(prisma, jobId, userId)
  if (['COMPLETED', 'IMPORTING'].includes(job.status)) {
    throw new AppError('IMPORT_INVALID_STATE', 'Cannot cancel completed or in-progress job.', 400)
  }
  const meta = job.metadata as ImportJobMetadata
  if (meta.stagingPath) await deleteStagingFile(meta.stagingPath)
  await prisma.importJob.update({ where: { id: job.id }, data: { status: 'CANCELLED' } })
  await logImportEvent(prisma, {
    userId,
    jobId,
    action: 'cancel',
    fileName: job.fileName,
    fileHash: job.fileHash,
    entityType: job.entityType,
    status: 'CANCELLED',
  })
}
