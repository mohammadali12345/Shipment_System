import type { UserRole } from '@prisma/client'
import { AppError } from '../utils/errors.js'

/**
 * The one place that defines who may do what.
 *
 * Authority order (highest first):
 *   ADMIN > OWNER > FINANCE > TURKEY_OPERATIONS = LEBANON_OPERATIONS > DRIVER
 *
 * - ADMIN holds every permission and is the only role that manages users, roles, permissions,
 *   security settings and the audit log by default.
 * - OWNER has broad business and financial visibility from an EXPLICIT list below. It does not inherit
 *   Admin permissions: anything not listed is denied, and Admin-only rights can never be granted to it.
 * - Every other role has an explicit list and the Admin can grant or remove single rights per person.
 * Every API route declares the permission it needs (see `requirePermission`); the route table test
 * proves each route refuses every role that lacks it.
 */
export type Permission =
  | 'customers:read'
  | 'customers:write'
  | 'customers:override'
  | 'customers:export'
  | 'handovers:read'
  | 'handovers:write'
  | 'handovers:net'
  | 'receiving:read'
  | 'receiving:write'
  | 'shipments:read'
  | 'shipments:write'
  | 'loads:read'
  | 'loads:write'
  | 'arrival:read'
  | 'arrival:write'
  /** Depot supervisor (owner decision 4 Dec 2026): completes or reopens a load's depot verification. */
  | 'depot:verify'
  /** Depot supervisor: resolves a depot discrepancy (missing, damaged, extra or wrong goods). */
  | 'depot:resolve'
  | 'drivers:read'
  | 'drivers:write'
  | 'deliveries:read'
  | 'deliveries:write'
  | 'deliveries:assign'
  | 'collections:read'
  | 'collections:write'
  | 'accounts:read'
  | 'accounts:write'
  | 'finance:read'
  | 'finance:write'
  | 'finance:sensitive'
  | 'finance:reverse'
  | 'finance:approve'
  | 'cash:write'
  | 'cash:count'
  | 'expenses:read'
  | 'expenses:write'
  | 'settlements:read'
  | 'settlements:write'
  | 'reports:read'
  | 'reports:profit'
  | 'settings:read'
  | 'settings:write'
  | 'merchants:read'
  | 'merchants:write'
  | 'users:manage'
  | 'security:manage'
  | 'records:archive'
  | 'records:delete'
  | 'invoices:read'
  | 'invoices:write'
  | 'invoices:void'
  | 'audit:read'
  | 'imports:read'
  | 'imports:write'
  | 'imports:commit'
  | 'imports:financial'
  | 'exports:read'
  | 'system-flow:read'
  | 'orders:read'
  | 'orders:write'
  /** A customer reads their own page (goods, money, statement) and tells the office about a payment. Customers only. */
  | 'portal:self'

export const ALL_PERMISSIONS: Permission[] = [
  'customers:read', 'customers:write', 'customers:override', 'customers:export',
  'handovers:read', 'handovers:write', 'handovers:net',
  'receiving:read', 'receiving:write',
  'shipments:read', 'shipments:write',
  'loads:read', 'loads:write',
  'arrival:read', 'arrival:write', 'depot:verify', 'depot:resolve',
  'drivers:read', 'drivers:write',
  'deliveries:read', 'deliveries:write', 'deliveries:assign',
  'collections:read', 'collections:write',
  'accounts:read', 'accounts:write',
  'finance:read', 'finance:write', 'finance:sensitive', 'finance:reverse', 'finance:approve',
  'cash:write', 'cash:count',
  'expenses:read', 'expenses:write',
  'settlements:read', 'settlements:write',
  'reports:read', 'reports:profit',
  'settings:read', 'settings:write',
  'merchants:read', 'merchants:write',
  'users:manage', 'security:manage', 'audit:read',
  'records:archive', 'records:delete',
  'invoices:read', 'invoices:write', 'invoices:void',
  'imports:read', 'imports:write', 'imports:commit', 'imports:financial',
  'exports:read', 'system-flow:read',
  'orders:read', 'orders:write',
  'portal:self',
]

/** Rights only a customer login holds. No staff role holds them and they can never be granted to staff. */
export const CUSTOMER_ONLY_PERMISSIONS: Permission[] = ['portal:self']

const PERMISSION_SET = new Set<string>(ALL_PERMISSIONS)

export function isPermission(value: string): value is Permission {
  return PERMISSION_SET.has(value)
}

/** Authority rank. A person can only manage someone of a lower rank; nobody can raise their own. */
export const ROLE_RANK: Record<UserRole, number> = {
  ADMIN: 100,
  OWNER: 80,
  FINANCE: 50,
  TURKEY_OPERATIONS: 40,
  LEBANON_OPERATIONS: 40,
  DRIVER: 10,
  CUSTOMER: 0,
}

/** Rights that belong to the Admin role alone. They can never be given to any other role or person. */
export const ADMIN_RESERVED_PERMISSIONS: Permission[] = ['users:manage', 'security:manage']

/**
 * Rights the Admin holds by default and no other role holds by default. The Admin may grant one of these
 * to a specific person (for example `audit:read` to the Owner), except the reserved ones above.
 */
export const ADMIN_DEFAULT_ONLY_PERMISSIONS: Permission[] = ['audit:read', 'finance:reverse', 'finance:approve', 'cash:write', 'invoices:void']

const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  ADMIN: ALL_PERMISSIONS.filter((p) => !CUSTOMER_ONLY_PERMISSIONS.includes(p)),

  // Explicit list. Not "everything minus": a permission added to the system later is NOT inherited by the Owner.
  OWNER: [
    'customers:read', 'customers:write', 'customers:override', 'customers:export',
    'handovers:read', 'handovers:write', 'handovers:net',
    'receiving:read', 'receiving:write',
    'shipments:read', 'shipments:write',
    'loads:read', 'loads:write',
    'arrival:read', 'arrival:write', 'depot:verify', 'depot:resolve',
    'drivers:read', 'drivers:write',
    'deliveries:read', 'deliveries:write', 'deliveries:assign',
    'collections:read', 'collections:write',
    'accounts:read', 'accounts:write',
    'finance:read', 'finance:write', 'finance:sensitive', 'cash:count',
    'expenses:read', 'expenses:write',
    'settlements:read', 'settlements:write',
    'reports:read', 'reports:profit',
    'settings:read', 'settings:write',
    'merchants:read', 'merchants:write',
    'records:archive', 'records:delete',
    'invoices:read', 'invoices:write',
    'imports:read', 'imports:write', 'imports:commit', 'imports:financial',
    'exports:read', 'system-flow:read',
    'orders:read', 'orders:write',
  ],

  FINANCE: [
    'accounts:read', 'accounts:write',
    'finance:read', 'finance:write', 'finance:sensitive', 'cash:count',
    'expenses:read', 'expenses:write',
    'settlements:read', 'settlements:write',
    'handovers:read', 'handovers:write',
    // Owner decision P1 (27 Nov 2026): Finance reads deliveries and drivers (its own queues open them).
    'deliveries:read', 'drivers:read',
    'reports:read', 'reports:profit',
    'customers:read', 'customers:export', 'merchants:read',
    'invoices:read', 'collections:read',
    'imports:read', 'imports:financial', 'imports:commit',
    'exports:read', 'system-flow:read',
  ],

  TURKEY_OPERATIONS: [
    'customers:read', 'customers:write',
    'receiving:read', 'receiving:write',
    'shipments:read', 'shipments:write',
    'loads:read', 'loads:write',
    'merchants:read', 'merchants:write',
    'expenses:read', 'expenses:write',
    'imports:read', 'imports:write', 'imports:commit',
    'exports:read', 'system-flow:read',
    'orders:read', 'orders:write',
  ],

  LEBANON_OPERATIONS: [
    'arrival:read', 'arrival:write',
    'drivers:read', 'drivers:write',
    'deliveries:read', 'deliveries:write', 'deliveries:assign',
    'collections:read', 'collections:write',
    'handovers:read', 'handovers:write',
    'expenses:read', 'expenses:write',
    'customers:read', 'shipments:read', 'loads:read',
    'exports:read', 'system-flow:read',
  ],

  // A driver works only on his own deliveries: start, collect money, mark delivered or failed.
  // He cannot assign deliveries to anyone (no `deliveries:assign`).
  DRIVER: [
    'deliveries:read', 'deliveries:write',
    'collections:read', 'collections:write',
  ],

  // A customer sees only their own page. Nothing else, ever: see the customer guard in middleware/auth.ts.
  CUSTOMER: ['portal:self'],
}

export { ROLE_PERMISSIONS }

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false
}

export function assertPermissionGranted(permissions: Permission[], permission: Permission): void {
  if (!permissions.includes(permission)) {
    throw new AppError('FORBIDDEN', 'You do not have permission to perform this action.', 403)
  }
}
