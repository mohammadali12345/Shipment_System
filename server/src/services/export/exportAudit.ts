import { randomUUID } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function auditEntityId(entityId: string | undefined, userId: string): string {
  if (entityId && UUID_RE.test(entityId)) return entityId
  return userId
}

export async function logExport(
  prisma: PrismaClient,
  input: {
    userId: string
    documentType: string
    entityType?: string
    entityId?: string
    filters?: Record<string, unknown>
    format?: string
  },
) {
  await writeAudit(prisma, {
    userId: input.userId,
    action: 'UPDATE',
    entityType: input.entityType ?? 'DocumentExport',
    entityId: auditEntityId(input.entityId, input.userId),
    afterJson: {
      documentType: input.documentType,
      exportId: randomUUID(),
      format: input.format,
      filters: input.filters ?? {},
    },
  })
}
