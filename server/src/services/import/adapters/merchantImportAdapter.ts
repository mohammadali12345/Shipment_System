import type { PrismaClient } from '@prisma/client'
import type { ImportPreviewClassification } from '@prisma/client'
import {
  normalizeMerchantCode,
  normalizeMerchantType,
  normalizePhone,
  normalizeStatus,
  trimOrUndefined,
} from '../normalizers/strings.js'
import type { ColumnMapping, ParsedSheet } from '../importTypes.js'
import { applyColumnMapping } from '../validators/columnMapping.js'

export interface MerchantRowValidation {
  rowNumber: number
  mapped: Record<string, string>
  normalized: Record<string, string | undefined>
  classification: ImportPreviewClassification
  existingId?: string
  existingCode?: string
  issues: Array<{ severity: 'ERROR' | 'WARNING'; fieldKey?: string; message: string; sourceValue?: string }>
}

export async function validateMerchantRows(
  prisma: PrismaClient,
  sheet: ParsedSheet,
  mapping: ColumnMapping,
): Promise<MerchantRowValidation[]> {
  const mappedRows = applyColumnMapping(sheet, mapping)
  const merchants = await prisma.merchant.findMany({
    select: { id: true, code: true, name: true, phone: true },
  })
  const byCode = new Map(merchants.map((m) => [m.code.toUpperCase(), m]))
  const byNamePhone = new Map(merchants.map((m) => [`${m.name.toLowerCase()}|${normalizePhone(m.phone ?? '') ?? ''}`, m]))

  return mappedRows.map(({ rowNumber, mapped }) => {
    const issues: MerchantRowValidation['issues'] = []
    const normalized: Record<string, string | undefined> = {
      name: trimOrUndefined(mapped.name),
      code: normalizeMerchantCode(mapped.code),
      phone: normalizePhone(mapped.phone),
      address: trimOrUndefined(mapped.address),
      merchantType: normalizeMerchantType(mapped.merchantType) ?? 'MERCHANT',
      status: normalizeStatus(mapped.status),
      notes: trimOrUndefined(mapped.notes),
    }

    if (!normalized.name) {
      issues.push({ severity: 'ERROR', fieldKey: 'name', message: 'Name is required.' })
    }

    let classification: ImportPreviewClassification = 'NEW'
    let existingId: string | undefined
    let existingCode: string | undefined

    if (issues.some((i) => i.severity === 'ERROR')) {
      classification = 'INVALID'
    } else if (normalized.code && byCode.has(normalized.code.toUpperCase())) {
      const ex = byCode.get(normalized.code.toUpperCase())!
      classification = 'MATCHED_EXISTING'
      existingId = ex.id
      existingCode = ex.code
    } else {
      const key = `${normalized.name!.toLowerCase()}|${normalized.phone ?? ''}`
      const ex = byNamePhone.get(key)
      if (ex && normalized.phone) {
        classification = 'MATCHED_EXISTING'
        existingId = ex.id
        existingCode = ex.code
      }
    }

    return { rowNumber, mapped, normalized, classification, existingId, existingCode, issues }
  })
}
