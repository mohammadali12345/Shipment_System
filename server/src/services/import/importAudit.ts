import type { PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'

export async function logImportEvent(
  prisma: PrismaClient,
  input: {
    userId: string
    jobId: string
    action: 'upload' | 'validate' | 'commit' | 'cancel'
    fileName: string
    fileHash: string
    entityType: string
    status: string
    rowCounts?: Record<string, number>
  },
) {
  await writeAudit(prisma, {
    userId: input.userId,
    action: 'IMPORT',
    entityType: 'ImportJob',
    entityId: input.jobId,
    afterJson: {
      phase: input.action,
      fileName: input.fileName,
      fileHash: input.fileHash,
      entityType: input.entityType,
      status: input.status,
      rowCounts: input.rowCounts,
    },
  })
}
