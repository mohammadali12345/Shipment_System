import type { ColumnMapping, ImportFieldDef, ParsedSheet } from '../importTypes.js'
import type { DetectedColumn } from '../importTypes.js'

const HEADER_ALIASES: Record<string, string[]> = {
  name: ['name', 'client name', 'customer name', 'full name'],
  code: ['code', 'customer code', 'client code', 'cust code'],
  phone: ['phone', 'telephone', 'tel', 'mobile 1', 'primary phone'],
  secondaryPhone: ['secondary phone', 'mobile', 'mobile 2', 'alt phone'],
  address: ['address', 'street'],
  area: ['area', 'district', 'region', 'zone'],
  status: ['status', 'active'],
  notes: ['notes', 'note', 'comments', 'remarks'],
  merchantType: ['type', 'merchant type', 'supplier type'],
}

export function getFieldDefsForEntity(entityType: string): ImportFieldDef[] {
  switch (entityType) {
    case 'CUSTOMERS':
      return [
        { key: 'name', label: 'Name', required: true },
        { key: 'code', label: 'Customer code', required: false },
        { key: 'phone', label: 'Phone', required: true },
        { key: 'secondaryPhone', label: 'Secondary phone', required: false },
        { key: 'address', label: 'Address', required: false },
        { key: 'area', label: 'Area', required: false },
        { key: 'status', label: 'Status', required: false },
        { key: 'notes', label: 'Notes', required: false },
        { key: 'createdAt', label: 'Created date', required: false },
      ]
    case 'MERCHANTS':
      return [
        { key: 'name', label: 'Name', required: true },
        { key: 'code', label: 'Code', required: false },
        { key: 'phone', label: 'Phone', required: false },
        { key: 'address', label: 'Address', required: false },
        { key: 'merchantType', label: 'Type (MERCHANT/SUPPLIER/TRADER)', required: false },
        { key: 'status', label: 'Status', required: false },
        { key: 'notes', label: 'Notes', required: false },
      ]
    default:
      return []
  }
}

function suggestTarget(header: string, fieldDefs: ImportFieldDef[]): string | undefined {
  const h = header.trim().toLowerCase()
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    if (fieldDefs.some((f) => f.key === key) && aliases.some((a) => h === a || h.includes(a))) {
      return key
    }
  }
  const direct = fieldDefs.find((f) => f.key.toLowerCase() === h || f.label.toLowerCase() === h)
  return direct?.key
}

export function detectColumns(sheet: ParsedSheet, entityType: string): DetectedColumn[] {
  const fieldDefs = getFieldDefsForEntity(entityType)
  return sheet.headers.map((sourceHeader) => {
    const sampleValues = sheet.rows.slice(0, 5).map((r) => r[sourceHeader] ?? '').filter(Boolean)
    return {
      sourceHeader,
      sampleValues,
      suggestedTarget: suggestTarget(sourceHeader, fieldDefs),
    }
  })
}

export function buildDefaultMapping(detected: DetectedColumn[]): ColumnMapping {
  const mapping: ColumnMapping = {}
  for (const col of detected) {
    if (col.suggestedTarget && !mapping[col.suggestedTarget]) {
      mapping[col.suggestedTarget] = col.sourceHeader
    }
  }
  return mapping
}

export function applyColumnMapping(
  sheet: ParsedSheet,
  mapping: ColumnMapping,
): Array<{ rowNumber: number; raw: Record<string, string>; mapped: Record<string, string> }> {
  return sheet.rows.map((row, idx) => {
    const mapped: Record<string, string> = {}
    for (const [target, sourceHeader] of Object.entries(mapping)) {
      if (sourceHeader) mapped[target] = row[sourceHeader] ?? ''
    }
    return { rowNumber: idx + 2, raw: row, mapped }
  })
}

export function unmappedSourceColumns(detected: DetectedColumn[], mapping: ColumnMapping): string[] {
  const used = new Set(Object.values(mapping))
  return detected.map((d) => d.sourceHeader).filter((h) => !used.has(h))
}

export function validateRequiredMapping(entityType: string, mapping: ColumnMapping): string[] {
  const defs = getFieldDefsForEntity(entityType)
  const missing: string[] = []
  for (const f of defs.filter((d) => d.required)) {
    if (!mapping[f.key]?.trim()) missing.push(f.label)
  }
  return missing
}
