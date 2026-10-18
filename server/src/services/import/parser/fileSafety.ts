import { createHash } from 'node:crypto'
import path from 'node:path'
import { AppError } from '../../../utils/errors.js'
import {
  ALLOWED_EXTENSIONS,
  CSV_MIME,
  MAX_IMPORT_FILE_BYTES,
  XLSX_MIME,
} from '../importConstants.js'
import type { ImportSourceFormat } from '@prisma/client'

export function sha256File(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

export function detectFormat(fileName: string, mimeType?: string): ImportSourceFormat {
  const ext = path.extname(fileName).slice(1).toLowerCase()
  if (!ALLOWED_EXTENSIONS.includes(ext as (typeof ALLOWED_EXTENSIONS)[number])) {
    throw new AppError('IMPORT_INVALID_FILE', 'Only .csv and .xlsx files are supported.', 400)
  }
  if (mimeType) {
    const m = mimeType.toLowerCase()
    if (ext === 'csv' && !CSV_MIME.some((t) => m.includes(t.split('/')[1] ?? t))) {
      if (!m.includes('csv') && m !== 'application/octet-stream') {
        // allow octet-stream from browsers
      }
    }
    if (ext === 'xlsx' && !XLSX_MIME.includes(m) && m !== 'application/octet-stream') {
      // extension wins for our validation when mime is generic
    }
  }
  return ext === 'csv' ? 'CSV' : 'XLSX'
}

export function assertFileSafety(fileName: string, buffer: Buffer, mimeType?: string): ImportSourceFormat {
  if (!buffer.length) {
    throw new AppError('IMPORT_EMPTY_FILE', 'The uploaded file is empty.', 400)
  }
  if (buffer.length > MAX_IMPORT_FILE_BYTES) {
    throw new AppError('IMPORT_FILE_TOO_LARGE', `File exceeds ${MAX_IMPORT_FILE_BYTES / (1024 * 1024)}MB limit.`, 400)
  }
  return detectFormat(fileName, mimeType)
}

/** Reject legacy macro-enabled workbooks by extension (never execute macros). */
export function rejectMacroWorkbooks(fileName: string): void {
  const ext = path.extname(fileName).toLowerCase()
  if (ext === '.xlsm' || ext === '.xlsb' || ext === '.xls') {
    throw new AppError('IMPORT_UNSUPPORTED_FORMAT', 'Macro-enabled or legacy Excel formats are not supported. Use .xlsx or .csv.', 400)
  }
}
