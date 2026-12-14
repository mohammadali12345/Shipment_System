import type { PrismaClient, UserRole } from '@prisma/client'
import argon2 from 'argon2'
import { generateTemporaryPassword, passwordProblem } from '../../auth/passwordPolicy.js'
import { revokeUserSessions } from '../../auth/sessions.js'
import { AppError } from '../../utils/errors.js'
import { writeAudit } from '../../middleware/auth.js'
import { ADMIN_RESERVED_PERMISSIONS, isPermission, type Permission } from '../../auth/permissions.js'
import { diffPermissionOverrides, resolveEffectivePermissions } from '../../auth/resolvePermissions.js'
import { getRecordPolicy, saveRecordPolicy, type RecordPolicy } from '../../auth/recordPolicy.js'

/**
 * User accounts are managed by the Admin only. The routes need the "users:manage" permission (reserved for
 * the Admin role); the checks here repeat it so the rule still holds if a route is ever reused.
 */
const MANAGE_ROLES: UserRole[] = ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS', 'FINANCE', 'DRIVER']

const USER_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  active: true,
  driverId: true,
  lastLoginAt: true,
  mustChangePassword: true,
  lockedUntil: true,
  failedLoginCount: true,
  passwordChangedAt: true,
  createdAt: true,
  updatedAt: true,
  permissionGrants: true,
  permissionDenies: true,
} as const

/** Customer logins are changed from the customer's page only (so a customer can never be turned into staff). */
async function assertStaffLogin(prisma: PrismaClient, id: string) {
  const u = await prisma.user.findUnique({ where: { id }, select: { role: true } })
  if (u?.role === 'CUSTOMER') throw new AppError('CUSTOMER_LOGIN', "Manage this login from the customer's page.", 422)
}

function assertAdmin(actorRole: UserRole) {
  if (actorRole !== 'ADMIN') {
    throw new AppError('FORBIDDEN', 'Only an Admin can manage user accounts and permissions.', 403)
  }
}

/**
 * Rejects a permission list that tries to give an Admin-only right (manage users, security settings) to
 * anyone but an Admin, or take it from an Admin.
 */
function assertUserManagementStaysWithAdmin(role: UserRole, permissions: Permission[] | undefined) {
  if (!permissions) return
  if (role !== 'ADMIN' && ADMIN_RESERVED_PERMISSIONS.some((p) => permissions.includes(p))) {
    throw new AppError('FORBIDDEN', 'Managing users and security settings belongs to the Admin role. These rights cannot be given to other roles.', 403)
  }
  if (role === 'ADMIN' && ADMIN_RESERVED_PERMISSIONS.some((p) => !permissions.includes(p))) {
    throw new AppError('FORBIDDEN', 'An Admin always keeps the right to manage users and security settings.', 403)
  }
}

async function countOtherActiveAdmins(prisma: PrismaClient, exceptId: string) {
  return prisma.user.count({ where: { role: 'ADMIN', active: true, id: { not: exceptId } } })
}

export async function listUsers(prisma: PrismaClient) {
  const policy = await getRecordPolicy(prisma)
  // Customer logins are managed on the customer's page, not with the staff.
  const users = await prisma.user.findMany({ where: { role: { not: 'CUSTOMER' } }, orderBy: { createdAt: 'desc' }, select: USER_SELECT })
  return users.map((u) => ({
    ...u,
    permissions: resolveEffectivePermissions(u.role, u.permissionGrants, u.permissionDenies, policy),
  }))
}

export async function createUser(
  prisma: PrismaClient,
  actorId: string,
  actorRole: UserRole,
  input: {
    name: string
    email: string
    /** Leave out to have a strong temporary password made for the person. */
    password?: string
    phone?: string
    role: UserRole
    driverId?: string | null
    active?: boolean
    permissions?: Permission[]
  },
) {
  assertAdmin(actorRole)
  if (!MANAGE_ROLES.includes(input.role)) {
    throw new AppError('VALIDATION', 'Invalid role.', 422)
  }
  assertUserManagementStaysWithAdmin(input.role, input.permissions)
  const email = input.email.trim().toLowerCase()
  const existing = await prisma.user.findUnique({ where: { email } })
  if (existing) throw new AppError('EMAIL_EXISTS', 'Email already in use.', 409)

  const policy = await getRecordPolicy(prisma)
  let permissionGrants: string[] = []
  let permissionDenies: string[] = []
  if (input.permissions?.length) {
    const diff = diffPermissionOverrides(input.role, input.permissions, policy)
    permissionGrants = diff.grants
    permissionDenies = diff.denies
  }

  // Whatever password the Admin sets is temporary: the person must choose their own at first sign in.
  const temporaryPassword = input.password ?? generateTemporaryPassword()
  const problem = passwordProblem(temporaryPassword, { email, name: input.name })
  if (problem) throw new AppError('WEAK_PASSWORD', problem, 422)
  const passwordHash = await argon2.hash(temporaryPassword)
  const user = await prisma.user.create({
    data: {
      name: input.name.trim(),
      email,
      phone: input.phone?.trim() || null,
      passwordHash,
      role: input.role,
      driverId: input.driverId ?? null,
      active: input.active ?? true,
      mustChangePassword: true,
      passwordChangedAt: new Date(),
      permissionGrants,
      permissionDenies,
    },
    select: USER_SELECT,
  })

  await writeAudit(prisma, {
    userId: actorId,
    action: 'CREATE',
    entityType: 'User',
    entityId: user.id,
    afterJson: { email: user.email, role: user.role },
  })
  // The temporary password is returned once, to the Admin, and is never stored or logged in clear text.
  return { ...user, permissions: resolveEffectivePermissions(user.role, user.permissionGrants, user.permissionDenies, policy), temporaryPassword: input.password ? undefined : temporaryPassword }
}

export async function updateUser(
  prisma: PrismaClient,
  actorId: string,
  actorRole: UserRole,
  id: string,
  input: {
    name?: string
    phone?: string | null
    role?: UserRole
    active?: boolean
    driverId?: string | null
    permissions?: Permission[]
    password?: string
  },
) {
  assertAdmin(actorRole)
  await assertStaffLogin(prisma, id)
  const before = await prisma.user.findUnique({ where: { id } })
  if (!before) throw new AppError('NOT_FOUND', 'User not found.', 404)
  if (input.role !== undefined && !MANAGE_ROLES.includes(input.role)) {
    throw new AppError('VALIDATION', 'Invalid role.', 422)
  }

  const newRole = (input.role ?? before.role) as UserRole
  assertUserManagementStaysWithAdmin(newRole, input.permissions)

  // Never leave the system without an active Admin.
  const losesAdmin =
    before.role === 'ADMIN' && before.active && (input.active === false || (input.role !== undefined && input.role !== 'ADMIN'))
  if (losesAdmin && (await countOtherActiveAdmins(prisma, id)) === 0) {
    throw new AppError('LAST_ADMIN', 'This is the last active Admin. Make another Admin active first.', 422)
  }

  const policy = await getRecordPolicy(prisma)
  const data: Record<string, unknown> = {}
  if (input.name !== undefined) data.name = input.name.trim()
  if (input.phone !== undefined) data.phone = input.phone
  if (input.role !== undefined) data.role = input.role
  if (input.active !== undefined) data.active = input.active
  if (input.driverId !== undefined) data.driverId = input.driverId
  if (input.password) {
    const problem = passwordProblem(input.password, { email: before.email, name: before.name })
    if (problem) throw new AppError('WEAK_PASSWORD', problem, 422)
    data.passwordHash = await argon2.hash(input.password)
    data.mustChangePassword = true
    data.passwordChangedAt = new Date()
    data.failedLoginCount = 0
    data.lockedUntil = null
  }
  if (input.permissions) {
    const diff = diffPermissionOverrides(newRole, input.permissions, policy)
    data.permissionGrants = diff.grants
    data.permissionDenies = diff.denies
  } else if (input.role && input.role !== before.role) {
    data.permissionGrants = []
    data.permissionDenies = []
  }

  const user = await prisma.user.update({ where: { id }, data, select: USER_SELECT })
  if (input.password || input.active === false) await revokeUserSessions(prisma, id, input.password ? 'password_set_by_admin' : 'account_disabled')

  await writeAudit(prisma, {
    userId: actorId,
    action: input.permissions || input.role !== undefined ? 'PERMISSION_CHANGE' : 'UPDATE',
    entityType: 'User',
    entityId: id,
    beforeJson: { role: before.role, active: before.active },
    afterJson: { role: user.role, active: user.active, passwordChanged: Boolean(input.password), permissionsChanged: Boolean(input.permissions) },
  })
  return { ...user, permissions: resolveEffectivePermissions(user.role, user.permissionGrants, user.permissionDenies, policy) }
}

export async function updateRecordPolicy(
  prisma: PrismaClient,
  actorId: string,
  actorRole: UserRole,
  input: Partial<RecordPolicy>,
) {
  assertAdmin(actorRole)
  const before = await getRecordPolicy(prisma)
  const policy = await saveRecordPolicy(prisma, { archive: input.archive ?? before.archive, delete: input.delete ?? before.delete })
  await writeAudit(prisma, {
    userId: actorId,
    action: 'UPDATE',
    entityType: 'RecordPolicy',
    entityId: (await prisma.appSetting.findUniqueOrThrow({ where: { key: 'recordPolicy' } })).id,
    beforeJson: before,
    afterJson: policy,
  })
  return policy
}

export function parsePermissionList(values: string[] | undefined): Permission[] | undefined {
  if (!values) return undefined
  const out: Permission[] = []
  for (const v of values) {
    if (isPermission(v)) out.push(v)
  }
  return out
}

/** The Admin gives someone a new temporary password. It is shown once, ends their sessions and forces a change at next sign in. */
export async function resetUserPassword(prisma: PrismaClient, actorId: string, actorRole: UserRole, id: string) {
  assertAdmin(actorRole)
  await assertStaffLogin(prisma, id)
  const user = await prisma.user.findUnique({ where: { id } })
  if (!user) throw new AppError('NOT_FOUND', 'User not found.', 404)
  const temporaryPassword = generateTemporaryPassword()
  await prisma.user.update({
    where: { id },
    data: {
      passwordHash: await argon2.hash(temporaryPassword),
      mustChangePassword: true,
      passwordChangedAt: new Date(),
      failedLoginCount: 0,
      lockedUntil: null,
    },
  })
  const ended = await revokeUserSessions(prisma, id, 'password_reset_by_admin')
  await writeAudit(prisma, { userId: actorId, action: 'PASSWORD_RESET', entityType: 'User', entityId: id, afterJson: { sessionsEnded: ended } })
  return { temporaryPassword, sessionsEnded: ended }
}

export async function unlockUser(prisma: PrismaClient, actorId: string, actorRole: UserRole, id: string) {
  assertAdmin(actorRole)
  await assertStaffLogin(prisma, id)
  const user = await prisma.user.findUnique({ where: { id } })
  if (!user) throw new AppError('NOT_FOUND', 'User not found.', 404)
  await prisma.user.update({ where: { id }, data: { lockedUntil: null, failedLoginCount: 0 } })
  await writeAudit(prisma, { userId: actorId, action: 'ACCOUNT_UNLOCKED', entityType: 'User', entityId: id, afterJson: {} })
  return { ok: true }
}

export async function signOutEverywhere(prisma: PrismaClient, actorId: string, actorRole: UserRole, id: string) {
  assertAdmin(actorRole)
  await assertStaffLogin(prisma, id)
  const user = await prisma.user.findUnique({ where: { id } })
  if (!user) throw new AppError('NOT_FOUND', 'User not found.', 404)
  const ended = await revokeUserSessions(prisma, id, 'ended_by_admin')
  await writeAudit(prisma, { userId: actorId, action: 'SESSION_REVOKED', entityType: 'User', entityId: id, afterJson: { sessionsEnded: ended } })
  return { sessionsEnded: ended }
}
