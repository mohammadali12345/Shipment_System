/** Import pipeline types (Phase I). */

export type ImportJobStatus =
  | 'UPLOADED'
  | 'VALIDATING'
  | 'PREVIEW_READY'
  | 'FAILED_VALIDATION'
  | 'IMPORTING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED'

export interface ImportJob {
  id: string
  entityType: string
  status: ImportJobStatus
  fileName: string
  fileHash: string
  fileSize: number
  sourceFormat: 'CSV' | 'XLSX'
  createdAt: string
  validatedAt?: string | null
  committedAt?: string | null
  totalRows: number
  validRows: number
  warningRows: number
  invalidRows: number
  insertedRows: number
  updatedRows: number
  skippedRows: number
  duplicateRows: number
  commitToken?: string | null
  errorSummary?: string | null
  metadata?: ImportJobMetadata
  issues?: ImportIssue[]
  uploadedBy?: { name: string; email: string }
}

export interface ImportJobMetadata {
  columnMapping?: Record<string, string>
  preview?: ImportPreviewPayload
  reconciliation?: Record<string, unknown>
  duplicateFileWarning?: boolean
}

export interface ImportPreviewPayload {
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
  rows: Array<{
    rowNumber: number
    classification: string
    mapped: Record<string, string>
    existingCode?: string
  }>
  columnMapping?: Record<string, string>
  fieldDefs?: Array<{ key: string; label: string; required: boolean }>
  detectedColumns?: Array<{ sourceHeader: string; sampleValues: string[] }>
}

export interface ImportIssue {
  id: string
  rowNumber: number
  severity: 'ERROR' | 'WARNING'
  columnName?: string | null
  fieldKey?: string | null
  message: string
  sourceValue?: string | null
  classification?: string | null
}

export interface ImportValidationError {
  row: number
  field: string
  message: string
  value?: string
}

export interface ImportMappingConfig {
  entityType: string
  columns: Array<{ sourceHeader: string; targetField: string; required?: boolean }>
}
