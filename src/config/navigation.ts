import type { LucideIcon } from 'lucide-react'
import { BarChart3, Banknote, Briefcase, LayoutDashboard, Package, Settings, Truck, Users } from 'lucide-react'
import type { AccentFamily } from '../lib/accents'

/** Colour family of each sidebar group's icon tile. */
export const GROUP_ACCENT: Record<string, AccentFamily> = {
  dashboard: 'ops',
  work: 'ops',
  shipping: 'transport',
  deliveries: 'delivery',
  people: 'ops',
  finance: 'finance',
  reports: 'warning',
  admin: 'system',
}

/** Short labels for the mobile bottom bar. */
export const GROUP_SHORT_LABEL: Record<string, string> = {
  dashboard: 'Home',
  work: 'Work',
  shipping: 'Shipping',
  deliveries: 'Delivery',
  people: 'People',
  finance: 'Finance',
  reports: 'Reports',
  admin: 'Admin',
}

// ─── New sidebar group architecture ──────────────────────────────────────────

export interface SidebarItem {
  label: string
  path: string
  /** Extra paths that keep this item highlighted (detail pages). */
  match?: string[]
}

export interface SidebarGroupDef {
  id: string
  label: string
  icon: LucideIcon
  /** When set, this is a single direct link — no expandable children. */
  directPath?: string
  items: SidebarItem[]
  /** Roles that may see this group at all. Fine-grained filtering still happens via allowed(path). */
  roles: string[]
}

export interface BuiltSidebarGroup {
  id: string
  label: string
  icon: LucideIcon
  directPath?: string
  items: SidebarItem[]
}

const ADMIN_GROUP_IDS = new Set(['admin'])

const SIDEBAR_GROUPS: SidebarGroupDef[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    directPath: '/',
    items: [],
    roles: ['OWNER', 'ADMIN', 'FINANCE', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS'],
  },
  {
    // Department workspaces: where each office does its day's work without moving between pages.
    id: 'work',
    label: 'Workspaces',
    icon: Briefcase,
    items: [
      { label: 'Turkey operations', path: '/work/turkey' },
      { label: 'Lebanon operations', path: '/work/lebanon' },
      { label: 'Finance', path: '/work/finance' },
    ],
    roles: ['OWNER', 'ADMIN', 'FINANCE', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS'],
  },
  {
    id: 'shipping',
    label: 'Shipping Operations',
    icon: Package,
    items: [
      { label: 'Receivings', path: '/turkey-receiving' },
      { label: 'Shipments', path: '/shipments', match: ['/shipments', '/shipments/new'] },
      { label: 'Loads', path: '/loads' },
      { label: 'Lebanon Arrival', path: '/lebanon-arrival' },
    ],
    roles: ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS'],
  },
  {
    id: 'deliveries',
    label: 'Deliveries',
    icon: Truck,
    items: [
      { label: 'Depot', path: '/depot' },
      { label: 'Warehouse Distribution', path: '/warehouse-distribution' },
      { label: 'Deliveries & Collections', path: '/deliveries' },
      { label: 'Drivers', path: '/drivers' },
    ],
    roles: ['OWNER', 'ADMIN', 'LEBANON_OPERATIONS'],
  },
  {
    id: 'people',
    label: 'Customers & Merchants',
    icon: Users,
    items: [
      { label: 'Customers', path: '/customers' },
      { label: 'Customer Orders', path: '/customer-orders', match: ['/customer-orders', '/customer-orders/new'] },
      { label: 'Merchants', path: '/merchants' },
      { label: 'Merchant Payables', path: '/merchant-payables' },
      { label: 'Customer Balances', path: '/debts' },
    ],
    roles: ['OWNER', 'ADMIN', 'FINANCE', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS'],
  },
  {
    id: 'finance',
    label: 'Finance',
    icon: Banknote,
    items: [
      { label: 'Financial Overview', path: '/money' },
      { label: 'Payment History', path: '/accounts' },
      { label: 'Cashboxes', path: '/cashboxes' },
      { label: 'Daily Cashbox', path: '/cashboxes/daily' },
      { label: 'Driver Cash Handover', path: '/hand-over' },
      { label: 'Customer Payments', path: '/payment-notices' },
      { label: 'Expenses', path: '/expenses' },
      { label: 'Balance Checks', path: '/settlements' },
      { label: 'Data Integrity', path: '/data-checks' },
    ],
    roles: ['OWNER', 'ADMIN', 'FINANCE', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS'],
  },
  {
    id: 'reports',
    label: 'Reports',
    icon: BarChart3,
    directPath: '/reports',
    items: [],
    roles: ['OWNER', 'ADMIN', 'FINANCE'],
  },
  {
    id: 'admin',
    label: 'Administration',
    icon: Settings,
    items: [
      { label: 'Employees', path: '/employees' },
      { label: 'Settings', path: '/settings' },
      { label: 'Import Data', path: '/import-center' },
      { label: 'Audit Log', path: '/audit' },
      { label: 'WhatsApp History', path: '/whatsapp-history' },
      { label: 'System Flow', path: '/system-flow' },
    ],
    roles: ['OWNER', 'ADMIN', 'FINANCE', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS'],
  },
]

export function buildSidebarGroups(
  role: string | undefined,
  allowed: (path: string) => boolean,
): { main: BuiltSidebarGroup[]; admin: BuiltSidebarGroup[] } {
  const effectiveRole = role ?? 'OWNER'
  const main: BuiltSidebarGroup[] = []
  const admin: BuiltSidebarGroup[] = []

  for (const group of SIDEBAR_GROUPS) {
    if (!group.roles.includes(effectiveRole)) continue

    if (group.directPath) {
      if (!allowed(group.directPath)) continue
      const built: BuiltSidebarGroup = {
        id: group.id,
        label: group.label,
        icon: group.icon,
        directPath: group.directPath,
        items: [],
      }
      if (ADMIN_GROUP_IDS.has(group.id)) admin.push(built)
      else main.push(built)
    } else {
      const visibleItems = group.items.filter((item) => allowed(item.path))
      if (visibleItems.length === 0) continue
      const built: BuiltSidebarGroup = {
        id: group.id,
        label: group.label,
        icon: group.icon,
        items: visibleItems,
      }
      if (ADMIN_GROUP_IDS.has(group.id)) admin.push(built)
      else main.push(built)
    }
  }

  return { main, admin }
}

/** Whether the current pathname belongs to this group (used for auto-expand + active highlight). */
export function isGroupActive(group: BuiltSidebarGroup, pathname: string): boolean {
  if (group.directPath) {
    return group.directPath === '/'
      ? pathname === '/'
      : pathname === group.directPath || pathname.startsWith(group.directPath + '/')
  }
  return group.items.some((item) =>
    isItemActive(item, pathname),
  )
}

/** The group and item for a pathname, for breadcrumbs and module tabs. */
export function findNavContext(
  groups: BuiltSidebarGroup[],
  pathname: string,
): { group: BuiltSidebarGroup | null; item: SidebarItem | null } {
  for (const group of groups) {
    if (!isGroupActive(group, pathname)) continue
    // Most specific match wins (/cashboxes/daily over /cashboxes).
    const item =
      group.items
        .filter((i) => isItemActive(i, pathname))
        .sort((a, b) => b.path.length - a.path.length)[0] ?? null
    return { group, item }
  }
  return { group: null, item: null }
}

/** Whether a specific sidebar item is active. */
export function isItemActive(item: SidebarItem, pathname: string): boolean {
  const paths = [item.path, ...(item.match ?? [])]
  return paths.some(
    (p) => pathname === p || (p !== '/' && pathname.startsWith(p + '/')),
  )
}

// ─── Legacy workspace types (kept for backward compat) ───────────────────────

export interface NavItem {
  label: string
  path: string
  icon: LucideIcon
  match?: string[]
}

export interface NavGroup {
  title?: string
  items: NavItem[]
}

/** @deprecated Use buildSidebarGroups instead. */
export function buildNavigation(): NavGroup[] {
  return [{ items: [] }]
}

/** @deprecated */
export const navigation: NavGroup[] = []
