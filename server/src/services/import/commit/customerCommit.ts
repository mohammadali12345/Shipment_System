import type { Prisma, PrismaClient } from '@prisma/client'
import { nextNumberAvoiding } from '../../numberSequence.js'
import { writeAudit } from '../../../middleware/auth.js'
import { bumpSequenceIfHigher } from '../reconciliation/numberSequenceReconcile.js'
import type { CustomerRowValidation } from '../adapters/customerImportAdapter.js'
import { parseDateValue } from '../normalizers/dates.js'

async function resolveOrGenerateCustomerCode(
  tx: Prisma.TransactionClient,
  preferred?: string,
): Promise<string> {
  if (preferred) {
    const existing = await tx.customer.findUnique({ where: { code: preferred } })
    if (!existing) {
      await bumpSequenceIfHigher(tx, 'customer', [preferred])
      return preferred
    }
  }
  return nextNumberAvoiding(tx, 'customer', 'C-', 3, async (c) => (await tx.customer.count({ where: { code: c } })) > 0)
}

export async function commitCustomerImportRows(
  prisma: PrismaClient,
  input: {
    jobId: string
    userId: string
    rows: CustomerRowValidation[]
    skipPossibleDuplicates: boolean
  },
): Promise<{ inserted: number; skipped: number; duplicate: number }> {
  let inserted = 0
  let skipped = 0
  let duplicate = 0
  const usd = await prisma.currency.findFirstOrThrow({ where: { code: 'USD' } })

  await prisma.$transaction(async (tx) => {
    for (const row of input.rows) {
      if (row.classification === 'INVALID') {
        skipped++
        continue
      }
      if (row.classification === 'MATCHED_EXISTING') {
        skipped++
        continue
      }
      if (row.classification === 'POSSIBLE_DUPLICATE' && input.skipPossibleDuplicates) {
        duplicate++
        skipped++
        continue
      }
      if (row.classification !== 'NEW' && row.classification !== 'POSSIBLE_DUPLICATE') {
        skipped++
        continue
      }

      const code = await resolveOrGenerateCustomerCode(tx, row.normalized.code)
      const mutationKey = `import:${input.jobId}:row:${row.rowNumber}`

      const existingMutation = await tx.customer.findFirst({
        where: { notes: { contains: mutationKey } },
      })
      if (existingMutation) {
        skipped++
        continue
      }

      let createdAt: Date | undefined
      if (row.mapped.createdAt?.trim()) {
        const dr = parseDateValue(row.mapped.createdAt)
        if (dr.ok) createdAt = dr.date
      }

      const noteParts = [row.normalized.notes, `[import:${input.jobId}:row:${row.rowNumber}]`].filter(Boolean)
      const customer = await tx.customer.create({
        data: {
          code,
          name: row.normalized.name!,
          phone: row.normalized.phone!,
          secondaryPhone: row.normalized.secondaryPhone,
          address: row.normalized.address,
          areaId: row.normalized.areaId as string | undefined,
          notes: noteParts.join(' '),
          status: (row.normalized.status as 'ACTIVE' | 'INACTIVE') ?? 'ACTIVE',
          ...(createdAt ? { createdAt } : {}),
        },
      })

      await tx.account.create({
        data: { type: 'CUSTOMER', customerId: customer.id, currencyId: usd.id },
      })

      await writeAudit(prisma, {
        userId: input.userId,
        action: 'CREATE',
        entityType: 'Customer',
        entityId: customer.id,
        afterJson: { ...customer, importJobId: input.jobId, sourceRow: row.rowNumber },
      })

      inserted++
    }
  })

  return { inserted, skipped, duplicate }
}
