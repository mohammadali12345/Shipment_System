import type { PrismaClient } from '@prisma/client'
import { parseMoneyValue, parseCurrencyCode } from '../normalizers/money.js'
import { trimOrUndefined } from '../normalizers/strings.js'
import { parseDateValue } from '../normalizers/dates.js'
import type { ColumnMapping, ParsedSheet } from '../importTypes.js'
import { applyColumnMapping } from '../validators/columnMapping.js'
import { customerOpeningBalanceEntry } from '../finance/openingBalanceSign.js'

export interface OpeningBalanceRowValidation {
  rowNumber: number
  accountCode?: string
  accountType: 'CUSTOMER' | 'MERCHANT' | 'DRIVER' | 'EMPLOYEE'
  currency: 'USD' | 'LBP' | 'TRY'
  amount: string
  orientation: { debit: string; credit: string }
  issues: Array<{ severity: 'ERROR' | 'WARNING'; message: string }>
}

/**
 * Opening balance rows: party code, currency, signed amount (customer owes company = positive per import template).
 * Client-specific column layout must be mapped — no hard-coded workbook layout.
 */
export async function validateOpeningBalanceRows(
  prisma: PrismaClient,
  sheet: ParsedSheet,
  mapping: ColumnMapping,
  options?: { preferDayFirst?: boolean },
): Promise<OpeningBalanceRowValidation[]> {
  const mappedRows = applyColumnMapping(sheet, mapping)
  const results: OpeningBalanceRowValidation[] = []

  for (const { rowNumber, mapped } of mappedRows) {
    const issues: OpeningBalanceRowValidation['issues'] = []
    const code = trimOrUndefined(mapped.accountCode ?? mapped.code)
    const typeRaw = (mapped.accountType ?? 'CUSTOMER').toUpperCase()
    const accountType = ['CUSTOMER', 'MERCHANT', 'DRIVER', 'EMPLOYEE'].includes(typeRaw)
      ? (typeRaw as OpeningBalanceRowValidation['accountType'])
      : 'CUSTOMER'
    if (!['CUSTOMER', 'MERCHANT', 'DRIVER', 'EMPLOYEE'].includes(typeRaw)) {
      issues.push({ severity: 'ERROR', message: `Unknown account type: ${mapped.accountType}` })
    }

    const currency = parseCurrencyCode(mapped.currency)
    if (!currency) {
      issues.push({ severity: 'ERROR', message: `Currency required (USD/LBP/TRY). Got: ${mapped.currency}` })
    }

    let amountStr = '0'
    try {
      const amt = parseMoneyValue(mapped.amount ?? mapped.balance)
      amountStr = amt?.toFixed(2) ?? '0'
      if (!amt || amt.isZero()) {
        issues.push({ severity: 'WARNING', message: 'Zero balance — row will be skipped on commit.' })
      }
    } catch (e) {
      issues.push({ severity: 'ERROR', message: e instanceof Error ? e.message : 'Invalid amount' })
    }

    if (mapped.effectiveDate?.trim()) {
      const dr = parseDateValue(mapped.effectiveDate, { preferDayFirst: options?.preferDayFirst })
      if (!dr.ok) issues.push({ severity: 'ERROR', message: dr.error })
    }

    if (!code) issues.push({ severity: 'ERROR', message: 'Account code is required.' })

    const orientation =
      currency && !issues.some((i) => i.severity === 'ERROR')
        ? customerOpeningBalanceEntry(accountType, amountStr, currency)
        : { debit: '0', credit: '0' }

    results.push({
      rowNumber,
      accountCode: code,
      accountType,
      currency: currency ?? 'USD',
      amount: amountStr,
      orientation,
      issues,
    })
  }

  void prisma
  return results
}
