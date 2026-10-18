/**
 * Phase I.5 — Inspect client workbooks without importing.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ExcelJS from 'exceljs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const INPUT_DIR = path.join(ROOT, 'client-data')
const OUT_DIR = path.join(ROOT, 'docs', 'client-workbook-reviews')

type SheetKind =
  | 'UNCLASSIFIED'
  | 'Customers'
  | 'Merchants/Suppliers'
  | 'Turkey Receiving'
  | 'Shipments'
  | 'Loads'
  | 'Customer balances'
  | 'Merchant balances'
  | 'Driver balances'
  | 'Employee advances/balances'
  | 'Collections/payments'
  | 'Expenses'
  | 'Transfers'
  | 'Write-offs/adjustments'
  | 'Profit/reconciliation only'
  | 'Ignore/reference-only'

interface ColumnProfile {
  header: string
  sampleValues: string[]
  hasFormula: boolean
  looksLikeDate: boolean
  looksLikeMoney: boolean
  currencyHints: string[]
  blankCount: number
}

interface SheetProfile {
  sheetName: string
  rowCount: number
  headerRow: number
  headers: string[]
  columns: ColumnProfile[]
  formulaCellCount: number
  mergedCellCount: number
  blankRowSkips: number
  subtotalHints: string[]
  suggestedClassification: SheetKind
  mappingRows: Array<{
    sourceColumn: string
    sampleValue: string
    targetModel: string
    targetField: string
    normalization: string
    required: string
    financialImpact: string
    duplicateRule: string
    notes: string
  }>
}

function cellToString(value: ExcelJS.CellValue): string {
  if (value == null) return ''
  if (typeof value === 'object') {
    if ('formula' in value || 'sharedFormula' in value) {
      return `[formula→${cellToString((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue)}]`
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

function looksLikeMoney(s: string): boolean {
  return /[$€£]|USD|LBP|TRY|\d+[.,]\d{2}/i.test(s)
}

function looksLikeDate(s: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}/.test(s) ||
    /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(s) ||
    (/^\d+(\.\d+)?$/.test(s) && Number(s) > 20000 && Number(s) < 80000)
  )
}

function currencyHints(s: string): string[] {
  const hints: string[] = []
  if (/USD|\$/i.test(s)) hints.push('USD')
  if (/LBP/i.test(s)) hints.push('LBP')
  if (/TRY|TL|₺/i.test(s)) hints.push('TRY')
  return hints
}

async function ensureDir(p: string) {
  await fs.mkdir(p, { recursive: true })
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = []
  let entries: Awaited<ReturnType<typeof fs.readdir>>
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const ent of entries) {
    const p = path.join(dir, ent.name)
    if (ent.isDirectory()) out.push(...(await walk(p)))
    else if (/\.(xlsx|csv)$/i.test(ent.name)) out.push(p)
  }
  return out
}

async function listInputFiles(): Promise<string[]> {
  return (await walk(INPUT_DIR)).sort()
}

async function inspectXlsx(filePath: string): Promise<{ workbookName: string; sheets: SheetProfile[] }> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(filePath)
  const workbookName = path.basename(filePath)
  const sheets: SheetProfile[] = []

  for (const sheet of workbook.worksheets) {
    const headerRow = 1
    let headers: string[] = []
    const colSamples: Map<number, string[]> = new Map()
    const colFormula: Map<number, boolean> = new Map()
    const colBlank: Map<number, number> = new Map()
    let formulaCellCount = 0
    const mergedCellCount = sheet.model.merges?.length ?? 0
    let dataRows = 0
    let blankRowSkips = 0
    const subtotalHints: string[] = []

    const header = sheet.getRow(1)
    header.eachCell({ includeEmpty: true }, (cell, col) => {
      headers[col - 1] = cellToString(cell.value).trim() || `Column_${col}`
    })
    headers = headers.filter((h, i) => h !== `Column_${i + 1}` || sheet.getRow(1).getCell(i + 1).value != null)
    if (!headers.length) {
      headers = Array.from({ length: sheet.columnCount }, (_, i) => `Column_${i + 1}`)
    }

    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return
      let hasData = false
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const raw = cell.value
        const isFormula = raw != null && typeof raw === 'object' && ('formula' in raw || 'sharedFormula' in raw)
        if (isFormula) {
          formulaCellCount++
          colFormula.set(colNumber, true)
        }
        const text = cellToString(raw).trim()
        if (text) {
          hasData = true
          const arr = colSamples.get(colNumber) ?? []
          if (arr.length < 5) arr.push(text)
          colSamples.set(colNumber, arr)
          if (/total|subtotal|grand|sum|balance sheet|profit/i.test(text)) {
            subtotalHints.push(`Row ${rowNumber}: ${text.slice(0, 80)}`)
          }
        } else {
          colBlank.set(colNumber, (colBlank.get(colNumber) ?? 0) + 1)
        }
      })
      if (hasData) dataRows++
      else blankRowSkips++
    })

    const columns: ColumnProfile[] = headers.map((h, idx) => {
      const col = idx + 1
      const samples = colSamples.get(col) ?? []
      return {
        header: h,
        sampleValues: samples,
        hasFormula: colFormula.get(col) ?? false,
        looksLikeDate: samples.some(looksLikeDate),
        looksLikeMoney: samples.some(looksLikeMoney),
        currencyHints: [...new Set(samples.flatMap(currencyHints))],
        blankCount: colBlank.get(col) ?? 0,
      }
    })

    const mappingRows = columns.map((c) => ({
      sourceColumn: c.header,
      sampleValue: c.sampleValues[0] ?? '',
      targetModel: 'TBD — verify manually',
      targetField: 'TBD',
      normalization: c.looksLikeDate ? 'date (check dd/mm vs mm/dd)' : c.looksLikeMoney ? 'decimal/money' : 'trim string',
      required: 'TBD',
      financialImpact: c.looksLikeMoney ? 'TBD — confirm transaction vs report' : 'none unless mapped',
      duplicateRule: 'TBD',
      notes: c.hasFormula ? 'Column has formulas — import stored values only' : '',
    }))

    sheets.push({
      sheetName: sheet.name,
      rowCount: dataRows,
      headerRow,
      headers,
      columns,
      formulaCellCount,
      mergedCellCount,
      blankRowSkips,
      subtotalHints: subtotalHints.slice(0, 15),
      suggestedClassification: 'UNCLASSIFIED',
      mappingRows,
    })
  }

  return { workbookName, sheets }
}

function mdReport(workbookName: string, sheets: SheetProfile[]): string {
  const lines: string[] = [
    `# Workbook review: ${workbookName}`,
    '',
    `_Generated by \`npm run inspect:workbooks\`. Classifications must be verified before adapters are implemented._`,
    '',
  ]
  for (const s of sheets) {
    lines.push(`## Sheet: ${s.sheetName}`)
    lines.push('')
    lines.push(`| Metric | Value |`)
    lines.push(`|--------|-------|`)
    lines.push(`| Data rows (excl. header) | ${s.rowCount} |`)
    lines.push(`| Formula cells | ${s.formulaCellCount} |`)
    lines.push(`| Merged regions | ${s.mergedCellCount} |`)
    lines.push(`| Skipped blank rows | ${s.blankRowSkips} |`)
    lines.push(`| Classification (set manually) | **${s.suggestedClassification}** |`)
    lines.push('')
    if (s.subtotalHints.length) {
      lines.push('**Possible totals/subtotals (do not import as transactions):**')
      for (const t of s.subtotalHints) lines.push(`- ${t}`)
      lines.push('')
    }
    lines.push('### Column mapping (verify before import)')
    lines.push('')
    lines.push(
      '| SOURCE COLUMN | SAMPLE | TARGET MODEL | TARGET FIELD | NORMALIZATION | REQUIRED? | FINANCIAL IMPACT | DUPLICATE RULE | NOTES |',
    )
    lines.push('|---------------|--------|--------------|--------------|---------------|-----------|------------------|----------------|-------|')
    for (const m of s.mappingRows) {
      lines.push(
        `| ${m.sourceColumn} | ${m.sampleValue.replace(/\|/g, '\\|')} | ${m.targetModel} | ${m.targetField} | ${m.normalization} | ${m.required} | ${m.financialImpact} | ${m.duplicateRule} | ${m.notes} |`,
      )
    }
    lines.push('')
  }
  return lines.join('\n')
}

async function main() {
  await ensureDir(OUT_DIR)
  const files = await listInputFiles()
  if (!files.length) {
    console.log('No workbooks found in client-data/. Add .xlsx or .csv files and re-run.')
    process.exit(0)
  }
  for (const f of files) {
    if (f.toLowerCase().endsWith('.csv')) {
      console.log(`CSV inspection not yet automated for ${f} — use xlsx or extend script.`)
      continue
    }
    const { workbookName, sheets } = await inspectXlsx(f)
    const outName = workbookName.replace(/[^\w.-]+/g, '_') + '.md'
    await fs.writeFile(path.join(OUT_DIR, outName), mdReport(workbookName, sheets), 'utf8')
    console.log(`Wrote docs/client-workbook-reviews/${outName} (${sheets.length} sheet(s))`)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
