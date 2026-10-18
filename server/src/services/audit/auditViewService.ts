import type { AuditAction, Prisma, PrismaClient, UserRole } from '@prisma/client'
import { AppError } from '../../utils/errors.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'

/**
 * The audit log viewer ("who did what and when").
 *  - Admin sees everything, including sign-ins, lockouts, password and permission changes and where they came from.
 *  - Anyone else who was given the audit right (for example the Owner) sees business events only: money, records and
 *    status changes. Security events and the address a person connected from stay with the Admin.
 *  - Secrets never leave the server: password hashes, tokens and similar keys are removed from every record.
 */

/** Events about accounts and access. Only the Admin can see them. */
export const SECURITY_ACTIONS: AuditAction[] = [
  'LOGIN', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGE', 'PASSWORD_RESET', 'ACCOUNT_LOCKED', 'ACCOUNT_UNLOCKED',
  'SESSION_REVOKED', 'PERMISSION_CHANGE', 'SETTING_CHANGE',
]

const SECRET_KEY = /pass(word)?(hash)?|secret|token|authorization|cookie|apikey|api_key/i

/** Removes secret-looking keys from a JSON value (deeply) and shortens very long text. */
export function redact(value: unknown, depth = 0): unknown {
  if (value == null || depth > 6) return value ?? null
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1))
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SECRET_KEY.test(key) ? '[hidden]' : redact(v, depth + 1)
    }
    return out
  }
  if (typeof value === 'string' && value.length > 600) return `${value.slice(0, 600)}…`
  return value
}

export interface AuditQuery {
  entityType?: string
  entityId?: string
  userId?: string
  action?: string
  from?: Date
  to?: Date
  search?: string
}

export async function listAudit(
  prisma: PrismaClient,
  input: PaginationParams & AuditQuery,
  viewer: { role: UserRole },
) {
  const isAdmin = viewer.role === 'ADMIN'
  const where: Prisma.AuditLogWhereInput = {}
  if (input.entityType) where.entityType = input.entityType
  if (input.entityId) where.entityId = input.entityId
  if (input.userId) where.userId = input.userId
  if (input.action) {
    const wanted = input.action as AuditAction
    if (!isAdmin && SECURITY_ACTIONS.includes(wanted)) throw new AppError('FORBIDDEN', 'Only the Admin can see security events.', 403)
    where.action = wanted
  } else if (!isAdmin) {
    where.action = { notIn: SECURITY_ACTIONS }
  }
  if (input.from || input.to) {
    where.createdAt = {}
    if (input.from) where.createdAt.gte = input.from
    if (input.to) where.createdAt.lte = input.to
  }
  if (input.search) {
    where.OR = [
      { entityType: { contains: input.search, mode: 'insensitive' } },
      { user: { name: { contains: input.search, mode: 'insensitive' } } },
      { user: { email: { contains: input.search, mode: 'insensitive' } } },
    ]
  }

  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: { user: { select: { id: true, name: true, role: true } } },
    }),
  ])

  return {
    data: rows.map((r) => ({
      id: r.id,
      at: r.createdAt,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      user: r.user ? { id: r.user.id, name: r.user.name, role: r.user.role } : null,
      before: redact(r.beforeJson),
      after: redact(r.afterJson),
      ...(isAdmin ? { ipAddress: r.ipAddress, userAgent: r.userAgent } : {}),
    })),
    pagination: paginationMeta(input.page, input.pageSize, total),
    canSeeSecurity: isAdmin,
  }
}

/** The kinds of records and actions that exist, for the filters. */
export async function auditFilterOptions(prisma: PrismaClient, viewer: { role: UserRole }) {
  const types = await prisma.auditLog.findMany({ distinct: ['entityType'], select: { entityType: true }, orderBy: { entityType: 'asc' } })
  const actions = (await prisma.auditLog.findMany({ distinct: ['action'], select: { action: true } })).map((a) => a.action)
  return {
    entityTypes: types.map((t) => t.entityType),
    actions: viewer.role === 'ADMIN' ? actions : actions.filter((a) => !SECURITY_ACTIONS.includes(a)),
  }
}
