import type { PrismaClient, UserRole } from '@prisma/client'
import { ADMIN_RESERVED_PERMISSIONS, ALL_PERMISSIONS, CUSTOMER_ONLY_PERMISSIONS, ROLE_PERMISSIONS, type Permission, isPermission } from './permissions.js'
import { DEFAULT_RECORD_POLICY, getRecordPolicy, type RecordPolicy } from './recordPolicy.js'

const RECORD_PERMISSIONS: Permission[] = ['records:archive', 'records:delete']

/**
 * What a user may do:
 *  1. the role's normal permissions,
 *  2. archive/delete rights as set by the Admin's record policy,
 *  3. the Admin's per-user extras (grants) and removals (denies).
 * Managing users is reserved for the Admin role: nobody else can hold it, and an Admin cannot lose it.
 */
export function resolveEffectivePermissions(
  role: UserRole,
  grants: string[] = [],
  denies: string[] = [],
  policy: RecordPolicy = DEFAULT_RECORD_POLICY,
): Permission[] {
  const set = new Set<Permission>((ROLE_PERMISSIONS[role] ?? []).filter((p) => !RECORD_PERMISSIONS.includes(p)))
  if (policy.archive.includes(role)) set.add('records:archive')
  if (policy.delete.includes(role)) set.add('records:delete')
  for (const g of grants) {
    if (isPermission(g)) set.add(g)
  }
  for (const d of denies) {
    if (isPermission(d)) set.delete(d)
  }
  if (role === 'CUSTOMER') {
    // A customer login holds its page right and nothing else, whatever is stored on it.
    return [...CUSTOMER_ONLY_PERMISSIONS]
  }
  for (const p of CUSTOMER_ONLY_PERMISSIONS) set.delete(p)
  if (role === 'ADMIN') {
    // The Admin always keeps the reserved rights and the record rights, whatever was removed by mistake.
    for (const p of ADMIN_RESERVED_PERMISSIONS) set.add(p)
    set.add('records:archive')
    set.add('records:delete')
  } else {
    // Reserved Admin rights can never be held by anyone else, even if one was stored as a grant.
    for (const p of ADMIN_RESERVED_PERMISSIONS) set.delete(p)
  }
  return ALL_PERMISSIONS.filter((p) => set.has(p))
}

/** Same as above, reading the Admin's current record policy from the database. */
export async function resolveUserPermissions(
  prisma: PrismaClient,
  user: { role: UserRole; permissionGrants: string[]; permissionDenies: string[] },
): Promise<Permission[]> {
  const policy = await getRecordPolicy(prisma)
  return resolveEffectivePermissions(user.role, user.permissionGrants, user.permissionDenies, policy)
}

export function diffPermissionOverrides(
  role: UserRole,
  target: Permission[],
  policy: RecordPolicy = DEFAULT_RECORD_POLICY,
): { grants: Permission[]; denies: Permission[] } {
  const base = new Set(resolveEffectivePermissions(role, [], [], policy))
  const want = new Set(target)
  const grants = [...want].filter((p) => !base.has(p))
  const denies = [...base].filter((p) => !want.has(p))
  return { grants, denies }
}

export function canViewFinancialSensitive(permissions: Permission[]): boolean {
  return permissions.includes('finance:sensitive')
}
