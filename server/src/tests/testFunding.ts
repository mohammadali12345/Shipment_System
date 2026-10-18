/**
 * Puts cash into a cashbox in the ISOLATED test database, through the real cash-movement service, so tests that
 * pay money out of a cashbox start from a cashbox that actually holds the money (cashboxes can never go below zero).
 */
import type { PrismaClient } from '@prisma/client'
import { recordCashMovement } from '../services/finance/cashControlService.js'

export async function fundCashbox(prisma: PrismaClient, accountId: string, amount = '1000000.00') {
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@dev.shiperp.local' } })
  return recordCashMovement(prisma, {
    kind: 'COMPANY_INJECTION',
    accountId,
    amount,
    reason: 'Test funding',
    createdById: admin.id,
    confirmDuplicate: true,
  })
}

/** Funds every cashbox (all currencies). */
export async function fundAllCashboxes(prisma: PrismaClient, amount = '1000000.00') {
  const boxes = await prisma.account.findMany({ where: { type: 'INTERNAL' } })
  for (const box of boxes) await fundCashbox(prisma, box.id, amount)
}
