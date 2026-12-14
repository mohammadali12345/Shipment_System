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
  | 'depot:verify'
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
  | 'portal:self'

export type UserRole = ApiUserRole

export type ApiUserRole =
  | 'OWNER'
  | 'ADMIN'
  | 'TURKEY_OPERATIONS'
  | 'LEBANON_OPERATIONS'
  | 'FINANCE'
  | 'DRIVER'
  | 'CUSTOMER'

const ALL: Permission[] = [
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

/**
 * A mirror of server/src/auth/permissions.ts, used only to show or hide screens. The server is the authority
 * and enforces every permission on every API call; a test checks that this list matches the server's.
 * Admin is the highest authority; the Owner has an explicit list below Admin.
 */
const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  ADMIN: ALL.filter((p) => p !== 'portal:self'),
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
    // Kept in step with the server role list (server/src/auth/permissions.ts), which stays the authority.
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
  DRIVER: ['deliveries:read', 'deliveries:write', 'collections:read', 'collections:write'],
  CUSTOMER: ['portal:self'],
}

export function permissionsForRole(role: UserRole): Permission[] {
  return ROLE_PERMISSIONS[role] ?? []
}

export function hasPermissionInList(permissions: Permission[], permission: Permission): boolean {
  return permissions.includes(permission)
}

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false
}

export const ROUTE_PERMISSIONS: Record<string, Permission> = {
  '/': 'reports:read',
  '/system-flow': 'system-flow:read',
  '/customers': 'customers:read',
  '/turkey-receiving': 'receiving:read',
  '/shipments': 'shipments:read',
  '/loads': 'loads:read',
  '/lebanon-arrival': 'arrival:read',
  '/drivers': 'drivers:read',
  '/deliveries': 'deliveries:read',
  '/hand-over': 'handovers:read',
  '/money': 'finance:sensitive',
  '/accounts': 'accounts:read',
  '/debts': 'accounts:read',
  '/cashboxes': 'accounts:read',
  '/data-checks': 'finance:sensitive',
  '/expenses': 'expenses:read',
  '/settlements': 'settlements:read',
  '/employees': 'finance:read',
  '/merchants': 'merchants:read',
  '/reports': 'reports:read',
  '/settings': 'settings:read',
  '/import-center': 'imports:read',
  '/audit': 'audit:read',
  '/customer-orders': 'orders:read',
  // Same permission as the API each page reads. Without an entry the menu showed these pages to every role while
  // the page guard let in only Admin / Owner, so other roles met a link that then refused them.
  '/whatsapp-history': 'orders:read',
  '/warehouse-distribution': 'deliveries:read',
  '/depot': 'arrival:read',
  '/merchant-payables': 'finance:read',
  '/cashboxes/daily': 'finance:read',
  // Department workspaces (each queue inside is also limited by the person's own read rights).
  '/work/turkey': 'receiving:read',
  '/work/lebanon': 'arrival:read',
  '/work/finance': 'finance:read',
  '/payment-notices': 'finance:read',
  '/portal': 'portal:self',
}

export function permissionForPath(pathname: string): Permission | null {
  if (pathname.startsWith('/customers/')) return 'customers:read'
  if (pathname.startsWith('/loads/')) return 'loads:read'
  if (pathname.startsWith('/drivers/')) return 'drivers:read'
  if (pathname.startsWith('/shipments/new')) return 'shipments:write'
  if (pathname.startsWith('/shipments/')) return 'shipments:read'
  if (pathname.startsWith('/merchants/')) return 'merchants:read'
  if (pathname.startsWith('/customer-orders/')) return 'orders:read'
  // P0-8: report detail pages use the same right as the reports list (each report's API checks its own rights).
  if (pathname.startsWith('/reports/')) return 'reports:read'
  return ROUTE_PERMISSIONS[pathname] ?? null
}

export function canAccessPath(permissions: Permission[], role: UserRole, pathname: string): boolean {
  // A customer has their own page and nothing else; staff never open it.
  if (role === 'CUSTOMER' || pathname === '/portal') return role === 'CUSTOMER' && pathname === '/portal'
  if (pathname === '/') {
    if (role === 'DRIVER') return false
    return permissions.length > 0
  }
  const permission = permissionForPath(pathname)
  if (!permission) return permissions.includes('settings:write') || role === 'OWNER' || role === 'ADMIN'
  return hasPermissionInList(permissions, permission)
}

export function navigationPermissionForPath(path: string): Permission | null {
  return ROUTE_PERMISSIONS[path] ?? null
}

