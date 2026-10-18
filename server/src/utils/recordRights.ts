import type { FastifyRequest } from 'fastify'
import { assertPermissionGranted } from '../auth/permissions.js'

/**
 * Archiving or restoring a customer, merchant, employee or driver is a status change on the record.
 * Ordinary edits need the usual "write" permission; moving a record in or out of the archive also needs
 * "records:archive", which the Admin gives to roles in Users & Access.
 */
export function assertArchiveRight(
  request: FastifyRequest,
  change: { before: string | null | undefined; after: string | undefined; isArchived: (status: string) => boolean },
) {
  if (change.after === undefined || change.before == null) return
  if (change.isArchived(change.before) === change.isArchived(change.after)) return
  assertPermissionGranted(request.authUser!.permissions, 'records:archive')
}

export const archivedWhenInactive = (status: string) => status === 'INACTIVE'
export const archivedWhenNotActive = (status: string) => status !== 'ACTIVE'
