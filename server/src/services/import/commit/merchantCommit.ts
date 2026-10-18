import type { Prisma, PrismaClient } from '@prisma/client'
import { nextNumber } from '../../numberSequence.js'
import { writeAudit } from '../../../middleware/auth.js'
import { bumpSequenceIfHigher } from '../reconciliation/numberSequenceReconcile.js'
import type { MerchantRowValidation } from '../adapters/merchantImportAdapter.js'

async function resolveMerchantCode(tx: Prisma.TransactionClient, preferred?: string): Promise<string> {
  if (preferred) {
    const existing = await tx.merchant.findUnique({ where: { code: preferred } })
    if (!existing) {
      await bumpSequenceIfHigher(tx, 'merchant', [preferred])
      return preferred
    }
  }
  return nextNumber(tx, 'merchant', 'M-', 3)
}

export async function commitMerchantImportRows(
  prisma: PrismaClient,
  input: { jobId: string; userId: string; rows: MerchantRowValidation[] },
): Promise<{ inserted: number; skipped: number }> {
  let inserted = 0
  let skipped = 0
  const usd = await prisma.currency.findFirstOrThrow({ where: { code: 'USD' } })

  await prisma.$transaction(async (tx) => {
    for (const row of input.rows) {
      if (row.classification !== 'NEW') {
        skipped++
        continue
      }
      if (row.issues.some((i) => i.severity === 'ERROR')) {
        skipped++
        continue
      }

      const code = await resolveMerchantCode(tx, row.normalized.code)
      const merchant = await tx.merchant.create({
        data: {
          code,
          name: row.normalized.name!,
          phone: row.normalized.phone,
          address: row.normalized.address,
          merchantType: (row.normalized.merchantType as 'MERCHANT' | 'SUPPLIER' | 'TRADER') ?? 'MERCHANT',
          status: (row.normalized.status as 'ACTIVE' | 'INACTIVE') ?? 'ACTIVE',
          notes: row.normalized.notes
            ? `${row.normalized.notes} [import:${input.jobId}:row:${row.rowNumber}]`
            : `[import:${input.jobId}:row:${row.rowNumber}]`,
        },
      })
      await tx.account.create({
        data: { type: 'MERCHANT', merchantId: merchant.id, currencyId: usd.id },
      })
      await writeAudit(prisma, {
        userId: input.userId,
        action: 'CREATE',
        entityType: 'Merchant',
        entityId: merchant.id,
        afterJson: { ...merchant, importJobId: input.jobId },
      })
      inserted++
    }
  })

  return { inserted, skipped }
}
