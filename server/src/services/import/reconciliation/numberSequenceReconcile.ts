import type { Prisma, PrismaClient } from '@prisma/client'

type Tx = Prisma.TransactionClient | PrismaClient

const PREFIX_CONFIG: Record<string, { prefix: string; padLength: number }> = {
  customer: { prefix: 'C-', padLength: 3 },
  merchant: { prefix: 'M-', padLength: 3 },
  driver: { prefix: 'DRV-', padLength: 3 },
  employee: { prefix: 'EMP-', padLength: 3 },
  air_load: { prefix: 'AIR-', padLength: 4 },
  sea_load: { prefix: 'SEA-', padLength: 4 },
  receiving: { prefix: 'RCV-', padLength: 4 },
  shipment: { prefix: 'SHP-', padLength: 5 },
}

export function parseSequenceSuffix(code: string, prefix: string): number | null {
  if (!code.startsWith(prefix)) return null
  const rest = code.slice(prefix.length)
  if (!/^\d+$/.test(rest)) return null
  return Number.parseInt(rest, 10)
}

export async function bumpSequenceIfHigher(
  tx: Tx,
  entityKey: string,
  codes: string[],
): Promise<number | null> {
  const cfg = PREFIX_CONFIG[entityKey]
  if (!cfg) return null
  let maxSuffix = 0
  for (const code of codes) {
    const n = parseSequenceSuffix(code, cfg.prefix)
    if (n != null && n > maxSuffix) maxSuffix = n
  }
  if (maxSuffix === 0) return null

  const existing = await tx.numberSequence.findUnique({ where: { entityKey } })
  const current = existing?.lastValue ?? 0
  if (maxSuffix <= current) return current

  await tx.numberSequence.upsert({
    where: { entityKey },
    create: {
      entityKey,
      prefix: cfg.prefix,
      padLength: cfg.padLength,
      lastValue: maxSuffix,
    },
    update: { lastValue: maxSuffix },
  })
  return maxSuffix
}
