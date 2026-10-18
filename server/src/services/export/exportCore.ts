import ExcelJS from 'exceljs'

export const MAX_EXPORT_ROWS = 10_000

export type ExportFormat = 'csv' | 'xlsx'

export interface ExportColumn {
  key: string
  header: string
}

export function sanitizeFilename(name: string): string {
  return name.replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 200)
}

export function formatDateStamp(date = new Date()): string {
  return date.toISOString().slice(0, 10)
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`
  return value
}

export function rowsToCsv(rows: Record<string, string>[], columns: ExportColumn[]): string {
  const header = columns.map((c) => escapeCsvCell(c.header)).join(',')
  const body = rows.map((row) =>
    columns.map((c) => escapeCsvCell(row[c.key] ?? '')).join(','),
  )
  return [header, ...body].join('\r\n')
}

export async function rowsToXlsx(
  rows: Record<string, string>[],
  columns: ExportColumn[],
  sheetName = 'Export',
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(sheetName.slice(0, 31))
  sheet.addRow(columns.map((c) => c.header))
  for (const row of rows) {
    sheet.addRow(columns.map((c) => row[c.key] ?? ''))
  }
  sheet.getRow(1).font = { bold: true }
  const buffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(buffer)
}

export function exportContentType(format: ExportFormat): string {
  return format === 'csv'
    ? 'text/csv; charset=utf-8'
    : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
}

export function contentDisposition(filename: string): string {
  const safe = sanitizeFilename(filename)
  return `attachment; filename="${safe}"`
}

export function exportExtension(format: ExportFormat): string {
  return format === 'csv' ? 'csv' : 'xlsx'
}

export async function buildExportBuffer(
  format: ExportFormat,
  rows: Record<string, string>[],
  columns: ExportColumn[],
  sheetName?: string,
): Promise<Buffer | string> {
  if (format === 'csv') return rowsToCsv(rows, columns)
  return rowsToXlsx(rows, columns, sheetName)
}
