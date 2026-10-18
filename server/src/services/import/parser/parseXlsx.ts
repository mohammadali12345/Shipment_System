import ExcelJS from 'exceljs'
import type { ParsedSheet } from '../importTypes.js'
import { AppError } from '../../../utils/errors.js'
import { MAX_IMPORT_ROWS } from '../importConstants.js'

function cellToString(value: ExcelJS.CellValue): string {
  if (value == null) return ''
  if (typeof value === 'object') {
    if ('formula' in value || 'sharedFormula' in value) {
      const result = (value as ExcelJS.CellFormulaValue).result
      return cellToString(result as ExcelJS.CellValue)
    }
    if ('richText' in value && Array.isArray((value as ExcelJS.CellRichTextValue).richText)) {
      return (value as ExcelJS.CellRichTextValue).richText.map((r) => r.text).join('')
    }
    if (value instanceof Date) return value.toISOString()
    if ('text' in value && typeof (value as { text: string }).text === 'string') {
      return (value as { text: string }).text
    }
    return String(value)
  }
  return String(value)
}

export async function parseXlsxBuffer(buffer: Buffer, sheetName?: string): Promise<ParsedSheet> {
  const workbook = new ExcelJS.Workbook()
  try {
    await workbook.xlsx.load(Uint8Array.from(buffer) as unknown as ExcelJS.Buffer)
  } catch {
    throw new AppError('IMPORT_MALFORMED_XLSX', 'Could not read Excel workbook.', 400)
  }
  const sheet =
    (sheetName ? workbook.getWorksheet(sheetName) : undefined) ??
    workbook.worksheets[0]
  if (!sheet) {
    throw new AppError('IMPORT_NO_WORKSHEET', 'Workbook has no worksheets.', 400)
  }
  const headerRow = sheet.getRow(1)
  if (!headerRow || headerRow.cellCount === 0) {
    throw new AppError('IMPORT_INVALID_HEADERS', 'First row must contain column headers.', 400)
  }
  const headers: string[] = []
  headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    headers[colNumber - 1] = cellToString(cell.value).trim()
  })
  const effectiveHeaders = headers.map((h, i) => h || `Column_${i + 1}`)
  const rows: Record<string, string>[] = []
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return
    const record: Record<string, string> = {}
    let hasData = false
    effectiveHeaders.forEach((h, idx) => {
      const cell = row.getCell(idx + 1)
      const v = cellToString(cell.value).trim()
      record[h] = v
      if (v) hasData = true
    })
    if (!hasData) return
    rows.push(record)
    if (rows.length > MAX_IMPORT_ROWS) {
      throw new AppError('IMPORT_TOO_MANY_ROWS', `Maximum ${MAX_IMPORT_ROWS} data rows allowed.`, 400)
    }
  })
  return { headers: effectiveHeaders, rows, sheetName: sheet.name }
}
