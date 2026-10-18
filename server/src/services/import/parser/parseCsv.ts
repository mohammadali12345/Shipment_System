import type { ParsedSheet } from '../importTypes.js'
import { AppError } from '../../../utils/errors.js'
import { MAX_IMPORT_ROWS } from '../importConstants.js'

function parseCsvLine(line: string): string[] {
  const cells: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cur += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      cells.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  cells.push(cur)
  return cells
}

export function parseCsvBuffer(buffer: Buffer): ParsedSheet {
  let text = buffer.toString('utf8')
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  if (!text.trim()) {
    throw new AppError('IMPORT_EMPTY_FILE', 'CSV has no content.', 400)
  }
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0)
  if (!lines.length) {
    throw new AppError('IMPORT_EMPTY_FILE', 'CSV has no rows.', 400)
  }
  const headers = parseCsvLine(lines[0]).map((h) => h.trim())
  if (!headers.some((h) => h.length > 0)) {
    throw new AppError('IMPORT_INVALID_HEADERS', 'CSV header row is missing or empty.', 400)
  }
  const rows: Record<string, string>[] = []
  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i])
    if (cells.every((c) => !c.trim())) continue
    const row: Record<string, string> = {}
    headers.forEach((h, idx) => {
      row[h] = cells[idx] ?? ''
    })
    rows.push(row)
    if (rows.length > MAX_IMPORT_ROWS) {
      throw new AppError('IMPORT_TOO_MANY_ROWS', `Maximum ${MAX_IMPORT_ROWS} data rows allowed.`, 400)
    }
  }
  return { headers, rows }
}
