export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024
export const MAX_IMPORT_ROWS = 15_000
export const PREVIEW_ROW_CAP = 500
export const IMPORT_BATCH_SIZE = 200

export const ALLOWED_EXTENSIONS = ['csv', 'xlsx'] as const

export const CSV_MIME = ['text/csv', 'application/csv', 'text/plain']
export const XLSX_MIME = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
]
