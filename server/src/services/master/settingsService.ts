import type { PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'

const GENERAL_KEYS = [
  'companyName',
  'companyPhone',
  'companyEmail',
  'companyAddress',
  'companyCountry',
  'turkeyOffice',
  'lebanonOffice',
  'defaultCurrency',
  'timezone',
  'manualOverride',
] as const

export async function getSettingsBundle(prisma: PrismaClient) {
  const [appSettings, areas, goodsTypes, airportsPorts, currencies, pricingRules, numberSequences] =
    await Promise.all([
      prisma.appSetting.findMany(),
      prisma.area.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.goodsType.findMany({ orderBy: { name: 'asc' } }),
      prisma.airportPort.findMany({ orderBy: { name: 'asc' } }),
      prisma.currency.findMany({ orderBy: { code: 'asc' } }),
      prisma.pricingRule.findMany({ include: { currency: true }, orderBy: { method: 'asc' } }),
      prisma.numberSequence.findMany({ orderBy: { entityKey: 'asc' } }),
    ])

  const general: Record<string, unknown> = {}
  for (const row of appSettings) {
    general[row.key] = row.value
  }

  return {
    general,
    areas,
    goodsTypes,
    airportsPorts,
    currencies,
    pricingRules,
    numberSequences,
  }
}

export async function upsertAppSetting(
  prisma: PrismaClient,
  key: string,
  value: unknown,
  userId: string,
) {
  if (key === 'approval_thresholds') {
    throw new AppError('FORBIDDEN', 'Approval limits are changed on their own screen, by the Admin only.', 403)
  }
  if (key === GOODS_COMMISSION_KEY) {
    const n = Number(value)
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      throw new AppError('INVALID_COMMISSION', 'The commission must be a number from 0 to 100.', 422)
    }
    value = n
  }
  if (key === TRANSFER_FEE_KEY) {
    const n = typeof value === 'number' || (typeof value === 'string' && value.trim() !== '') ? Number(value) : NaN
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      throw new AppError('INVALID_TRANSFER_FEE', 'The transfer fee must be a number from 0 to 100.', 422)
    }
    value = n
  }
  const row = await prisma.appSetting.upsert({
    where: { key },
    create: { key, value: value as object },
    update: { value: value as object },
  })
  await writeAudit(prisma, {
    userId,
    action: 'UPDATE',
    entityType: 'AppSetting',
    entityId: row.id,
    afterJson: { key, value },
  })
  return row
}

export async function createArea(prisma: PrismaClient, name: string, userId: string) {
  const existing = await prisma.area.findUnique({ where: { name } })
  if (existing) throw new AppError('AREA_EXISTS', 'Area already exists.', 409)
  const maxSort = await prisma.area.aggregate({ _max: { sortOrder: true } })
  const area = await prisma.area.create({
    data: { name, sortOrder: (maxSort._max.sortOrder ?? 0) + 1 },
  })
  await writeAudit(prisma, { userId, action: 'CREATE', entityType: 'Area', entityId: area.id, afterJson: area })
  return area
}

export async function updateArea(
  prisma: PrismaClient,
  id: string,
  input: { name?: string; active?: boolean },
  userId: string,
) {
  const area = await prisma.area.update({ where: { id }, data: input })
  await writeAudit(prisma, { userId, action: 'UPDATE', entityType: 'Area', entityId: id, afterJson: area })
  return area
}

export async function createGoodsType(prisma: PrismaClient, name: string, userId: string) {
  const existing = await prisma.goodsType.findUnique({ where: { name } })
  if (existing) throw new AppError('GOODS_TYPE_EXISTS', 'Goods type already exists.', 409)
  const row = await prisma.goodsType.create({ data: { name } })
  await writeAudit(prisma, { userId, action: 'CREATE', entityType: 'GoodsType', entityId: row.id, afterJson: row })
  return row
}

export async function updateGoodsType(
  prisma: PrismaClient,
  id: string,
  input: { name?: string; active?: boolean },
  userId: string,
) {
  const row = await prisma.goodsType.update({ where: { id }, data: input })
  await writeAudit(prisma, { userId, action: 'UPDATE', entityType: 'GoodsType', entityId: id, afterJson: row })
  return row
}

export async function createAirportPort(
  prisma: PrismaClient,
  input: { name: string; method: 'AIR' | 'SEA' | 'LAND' },
  userId: string,
) {
  const row = await prisma.airportPort.create({ data: input })
  await writeAudit(prisma, { userId, action: 'CREATE', entityType: 'AirportPort', entityId: row.id, afterJson: row })
  return row
}

export async function updateAirportPort(
  prisma: PrismaClient,
  id: string,
  input: { name?: string; active?: boolean },
  userId: string,
) {
  const row = await prisma.airportPort.update({ where: { id }, data: input })
  await writeAudit(prisma, { userId, action: 'UPDATE', entityType: 'AirportPort', entityId: id, afterJson: row })
  return row
}

export async function updatePricingRule(
  prisma: PrismaClient,
  id: string,
  input: { ratePerKg?: string; active?: boolean; goodsTypeId?: string | null },
  userId: string,
) {
  const row = await prisma.pricingRule.update({
    where: { id },
    data: {
      ratePerKg: input.ratePerKg,
      active: input.active,
      ...(input.goodsTypeId !== undefined ? { goodsTypeId: input.goodsTypeId } : {}),
    },
  })
  await writeAudit(prisma, { userId, action: 'UPDATE', entityType: 'PricingRule', entityId: id, afterJson: row })
  return row
}

export async function createPricingRule(
  prisma: PrismaClient,
  input: { method: 'AIR' | 'SEA' | 'LAND'; ratePerKg: string; currencyId: string; goodsTypeId?: string | null; effectiveFrom?: string },
  userId: string,
) {
  const row = await prisma.pricingRule.create({
    data: {
      method: input.method,
      ratePerKg: input.ratePerKg,
      currencyId: input.currencyId,
      goodsTypeId: input.goodsTypeId ?? null,
      effectiveFrom: input.effectiveFrom ? new Date(input.effectiveFrom) : null,
    },
  })
  await writeAudit(prisma, { userId, action: 'CREATE', entityType: 'PricingRule', entityId: row.id, afterJson: row })
  return row
}

export async function updateCurrency(
  prisma: PrismaClient,
  id: string,
  input: { name?: string; symbol?: string | null; active?: boolean },
  userId: string,
) {
  const existing = await prisma.currency.findUnique({ where: { id } })
  if (!existing) throw new AppError('NOT_FOUND', 'Currency not found.', 404)
  if (input.active === false) {
    const used = await prisma.ledgerEntry.count({ where: { currencyId: id }, take: 1 })
    if (used > 0) {
      throw new AppError('CURRENCY_IN_USE', 'Cannot deactivate a currency used in ledger history.', 422)
    }
  }
  const row = await prisma.currency.update({ where: { id }, data: input })
  await writeAudit(prisma, { userId, action: 'UPDATE', entityType: 'Currency', entityId: id, afterJson: row })
  return row
}

export async function updateNumberSequencePrefix(
  prisma: PrismaClient,
  id: string,
  prefix: string,
  userId: string,
) {
  const { validateDocumentPrefix } = await import('../numberSequence.js')
  const safePrefix = validateDocumentPrefix(prefix)
  const before = await prisma.numberSequence.findUnique({ where: { id } })
  if (!before) throw new AppError('NOT_FOUND', 'Sequence not found.', 404)
  const row = await prisma.numberSequence.update({
    where: { id },
    data: { prefix: safePrefix },
  })
  await writeAudit(prisma, {
    userId,
    action: 'UPDATE',
    entityType: 'NumberSequence',
    entityId: id,
    beforeJson: { prefix: before.prefix, entityKey: before.entityKey },
    afterJson: { prefix: row.prefix, entityKey: row.entityKey, lastValue: row.lastValue },
  })
  return row
}

export { GENERAL_KEYS }

/** Default commission (percent) on goods the company funds. The Admin can change it, including to 0. */
export const GOODS_COMMISSION_KEY = 'goodsCommissionPercent'
export const GOODS_COMMISSION_FALLBACK = 1

export async function getGoodsCommissionDefault(prisma: PrismaClient): Promise<number> {
  const row = await prisma.appSetting.findUnique({ where: { key: GOODS_COMMISSION_KEY } })
  const n = row ? Number(row.value) : NaN
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : GOODS_COMMISSION_FALLBACK
}

/** Standard fee (percent) charged to the customer for sending money outside. Set by the Admin; 0 = no fee until it is set. */
export const TRANSFER_FEE_KEY = 'transferFeePercent'

export async function getTransferFeeDefault(prisma: PrismaClient): Promise<number> {
  const row = await prisma.appSetting.findUnique({ where: { key: TRANSFER_FEE_KEY } })
  const n = row ? Number(row.value) : NaN
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : 0
}

/**
 * Checks a transfer fee percent typed on a screen: the standard one may be used by anyone who may record the money,
 * another one only by a person who can change settings (Admin / Owner). Blank = no fee.
 */
export async function checkedTransferFee(prisma: PrismaClient, raw: string | number | undefined | null, permissions: string[]): Promise<string | undefined> {
  if (raw === undefined || raw === null || String(raw).trim() === '') return undefined
  const wanted = Number(String(raw).replace(',', '.'))
  if (!Number.isFinite(wanted) || wanted < 0 || wanted > 100) {
    throw new AppError('INVALID_TRANSFER_FEE', 'The transfer fee must be a number from 0 to 100.', 422)
  }
  if (wanted === 0) return undefined
  if (!permissions.includes('settings:write') && wanted !== await getTransferFeeDefault(prisma)) {
    throw new AppError('FORBIDDEN', 'Only an Admin or Owner can use a transfer fee different from the standard one.', 403)
  }
  return String(wanted)
}

/** Expense categories: the 12 built-in ones plus any the Admin adds. Switching off hides a category from new expenses only. */
/** Company-loss categories written only by the system (cash counts, driver shortages, goods refunds), never chosen. */
export const SYSTEM_EXPENSE_KEYS = ['CASH_DIFFERENCE', 'DRIVER_SHORTAGE_WRITE_OFF', 'GOODS_REFUND_WRITE_OFF'] as const

export async function listExpenseCategories(prisma: PrismaClient) {
  return prisma.expenseCategoryDef.findMany({
    where: { OR: [{ key: null }, { key: { notIn: [...SYSTEM_EXPENSE_KEYS] } }] },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  })
}

export async function createExpenseCategory(prisma: PrismaClient, name: string, userId: string) {
  const clean = name.trim()
  if (!clean) throw new AppError('VALIDATION_ERROR', 'Enter a name for the category.', 422)
  const existing = await prisma.expenseCategoryDef.findFirst({ where: { name: { equals: clean, mode: 'insensitive' } } })
  if (existing) throw new AppError('CATEGORY_EXISTS', 'A category with this name already exists.', 409)
  const maxSort = await prisma.expenseCategoryDef.aggregate({ _max: { sortOrder: true } })
  const row = await prisma.expenseCategoryDef.create({ data: { name: clean, sortOrder: (maxSort._max.sortOrder ?? 0) + 10 } })
  await writeAudit(prisma, { userId, action: 'CREATE', entityType: 'ExpenseCategory', entityId: row.id, afterJson: row })
  return row
}

export async function updateExpenseCategory(
  prisma: PrismaClient,
  id: string,
  input: { name?: string; active?: boolean },
  userId: string,
) {
  const before = await prisma.expenseCategoryDef.findUnique({ where: { id } })
  if (!before) throw new AppError('CATEGORY_NOT_FOUND', 'Category not found.', 404)
  const data: { name?: string; active?: boolean } = {}
  if (input.name !== undefined) {
    const clean = input.name.trim()
    if (!clean) throw new AppError('VALIDATION_ERROR', 'Enter a name for the category.', 422)
    const clash = await prisma.expenseCategoryDef.findFirst({ where: { id: { not: id }, name: { equals: clean, mode: 'insensitive' } } })
    if (clash) throw new AppError('CATEGORY_EXISTS', 'A category with this name already exists.', 409)
    data.name = clean
  }
  if (input.active !== undefined) data.active = input.active
  const row = await prisma.expenseCategoryDef.update({ where: { id }, data })
  await writeAudit(prisma, { userId, action: 'UPDATE', entityType: 'ExpenseCategory', entityId: id, beforeJson: before, afterJson: row })
  return row
}
