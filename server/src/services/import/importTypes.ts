import type { ImportEntityType, ImportPreviewClassification, ImportSourceFormat } from '@prisma/client'

export type ColumnMapping = Record<string, string>

export interface ParsedSheet {
  headers: string[]
  rows: Record<string, string>[]
  sheetName?: string
}

export interface ImportFieldDef {
  key: string
  label: string
  required: boolean
}

export interface DetectedColumn {
  sourceHeader: string
  sampleValues: string[]
  suggestedTarget?: string
}

export interface PreviewRowSummary {
  rowNumber: number
  classification: ImportPreviewClassification
  mapped: Record<string, string>
  existingId?: string
  existingCode?: string
}

export interface ImportPreviewResult {
  detectedColumns: DetectedColumn[]
  fieldDefs: ImportFieldDef[]
  columnMapping: ColumnMapping
  rows: PreviewRowSummary[]
  counts: {
    total: number
    valid: number
    warnings: number
    invalid: number
    new: number
    matched: number
    possibleDuplicate: number
    skipped: number
  }
  financeSummary?: Record<string, { debit: string; credit: string }>
  masterDataUnresolved?: Array<{ rowNumber: number; field: string; value: string; resolution: string }>
}

export interface ImportJobMetadata {
  columnMapping?: ColumnMapping
  sheetName?: string
  stagingPath?: string
  duplicateFileWarning?: boolean
  allowDuplicateFile?: boolean
  preview?: ImportPreviewResult
  reconciliation?: ImportReconciliationSummary
  commitLockedAt?: string
}

export interface ImportReconciliationSummary {
  source: Record<string, string | number>
  database: Record<string, string | number>
  difference: Record<string, string | number>
}

export interface UploadImportInput {
  entityType: ImportEntityType
  fileName: string
  buffer: Buffer
  mimeType?: string
  userId: string
  allowDuplicateFile?: boolean
}

export interface ValidateImportInput {
  jobId: string
  userId: string
  columnMapping?: ColumnMapping
  preferDayFirst?: boolean
  masterDataApprovals?: Record<string, 'create' | 'skip'>
}

export interface CommitImportInput {
  jobId: string
  userId: string
  commitToken: string
  skipPossibleDuplicates?: boolean
}

export type ImportAdapterId = ImportEntityType

export interface NormalizedRow {
  rowNumber: number
  raw: Record<string, string>
  normalized: Record<string, string | undefined>
}
