import type { PrismaClient } from '@prisma/client'
import type { ImportPreviewClassification } from '@prisma/client'
import {
  normalizeCustomerCode,
  normalizePhone,
  normalizeStatus,
  trimOrUndefined,
  trimPreserveEmpty,
} from '../normalizers/strings.js'
import { parseDateValue } from '../normalizers/dates.js'
import type { ColumnMapping } from '../importTypes.js'
import { applyColumnMapping } from '../validators/columnMapping.js'
import type { ParsedSheet } from '../importTypes.js'

export interface CustomerRowValidation {
  rowNumber: number
  raw: Record<string, string>
  mapped: Record<string, string>
  normalized: Record<string, string | undefined>
  classification: ImportPreviewClassification
  existingId?: string
  existingCode?: string
  issues: Array<{ severity: 'ERROR' | 'WARNING'; fieldKey?: string; columnName?: string; message: string; sourceValue?: string }>
}

export async function validateCustomerRows(
  prisma: PrismaClient,
  sheet: ParsedSheet,
  mapping: ColumnMapping,
  options?: { preferDayFirst?: boolean },
): Promise<CustomerRowValidation[]> {
  const mappedRows = applyColumnMapping(sheet, mapping)
  const areas = await prisma.area.findMany({ select: { id: true, name: true } })
  const areaByLower = new Map(areas.map((a) => [a.name.toLowerCase(), a.id]))

  const customers = await prisma.customer.findMany({
    where: { deletedAt: null },
    select: { id: true, code: true, name: true, phone: true, address: true },
  })
  const byCode = new Map(customers.map((c) => [c.code.toUpperCase(), c]))
  const byPhone = new Map<string, typeof customers[0]>()
  for (const c of customers) {
    const p = normalizePhone(c.phone)
    if (p) byPhone.set(p, c)
  }

  return mappedRows.map(({ rowNumber, raw, mapped }) => {
    const issues: CustomerRowValidation['issues'] = []
    const normalized: Record<string, string | undefined> = {
      name: trimOrUndefined(mapped.name),
      code: normalizeCustomerCode(mapped.code),
      phone: normalizePhone(mapped.phone),
      secondaryPhone: normalizePhone(mapped.secondaryPhone),
      address: trimOrUndefined(mapped.address),
      areaName: trimOrUndefined(mapped.area),
      status: normalizeStatus(mapped.status),
      notes: trimOrUndefined(mapped.notes),
    }

    if (!normalized.name) {
      issues.push({ severity: 'ERROR', fieldKey: 'name', message: 'Name is required.', sourceValue: mapped.name })
    }
    if (!normalized.phone) {
      issues.push({ severity: 'ERROR', fieldKey: 'phone', message: 'Valid phone is required.', sourceValue: mapped.phone })
    }

    if (mapped.createdAt?.trim()) {
      const dr = parseDateValue(mapped.createdAt, { preferDayFirst: options?.preferDayFirst })
      if (!dr.ok) {
        issues.push({
          severity: dr.ambiguous ? 'WARNING' : 'ERROR',
          fieldKey: 'createdAt',
          message: dr.error,
          sourceValue: mapped.createdAt,
        })
      }
    }

    if (normalized.areaName) {
      const areaId = areaByLower.get(normalized.areaName.toLowerCase())
      if (!areaId) {
        issues.push({
          severity: 'WARNING',
          fieldKey: 'area',
          message: `Unknown area "${normalized.areaName}". Resolve in master data step or leave unmapped.`,
          sourceValue: normalized.areaName,
        })
      } else {
        normalized.areaId = areaId
      }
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
    } else if (normalized.phone && byPhone.has(normalized.phone)) {
      const ex = byPhone.get(normalized.phone)!
      classification = 'POSSIBLE_DUPLICATE'
      existingId = ex.id
      existingCode = ex.code
      issues.push({
        severity: 'WARNING',
        fieldKey: 'phone',
        message: `Possible duplicate of ${ex.code} (${ex.name}).`,
        sourceValue: mapped.phone,
      })
    } else if (
      normalized.name &&
      customers.some(
        (c) =>
          c.name.toLowerCase() === normalized.name!.toLowerCase() &&
          (!normalized.phone || normalizePhone(c.phone) !== normalized.phone),
      )
    ) {
      issues.push({
        severity: 'WARNING',
        fieldKey: 'name',
        message: 'Similar customer name exists with different phone.',
        sourceValue: normalized.name,
      })
    }

    return {
      rowNumber,
      raw,
      mapped: Object.fromEntries(Object.entries(mapped).map(([k, v]) => [k, trimPreserveEmpty(v)])),
      normalized,
      classification,
      existingId,
      existingCode,
      issues,
    }
  })
}
