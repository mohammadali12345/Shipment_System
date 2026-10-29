import type { LucideIcon } from 'lucide-react'
import { BarChart3, Banknote, LayoutDashboard, Package, Settings, Truck, Users } from 'lucide-react'

export interface NavItem {
  label: string
  /** Where the menu entry opens: the first tab the user is allowed to see. */
  path: string
  icon: LucideIcon
  /** The entry stays highlighted on any page of its workspace, including detail pages. */
  match?: string[]
}

export interface NavGroup {
  title?: string
  items: NavItem[]
}

export interface WorkspaceTab {
  label: string
  path: string
  /** Other pages that belong to this tab. They show as small buttons under the tab bar. */
  also?: Array<{ label: string; path: string }>
}

export interface Workspace {
  id: WorkspaceId
  label: string
  /** Used when the user cannot open the first tab, so the name still fits (e.g. "Tools"). */
  altLabel?: string
  icon: LucideIcon
  tabs: WorkspaceTab[]
}

export type WorkspaceId = 'home' | 'shipping' | 'deliveries' | 'people' | 'money' | 'reports' | 'settings'

/**
 * The whole app in seven sections. Each section is one menu entry with one row of tabs.
 * Every page keeps its own address, so old links, bookmarks and permissions keep working.
 */
export const WORKSPACES: Record<WorkspaceId, Workspace> = {
  home: {
    id: 'home',
    label: 'Home',
    icon: LayoutDashboard,
    tabs: [{ label: 'Home', path: '/' }],
  },
  shipping: {
    id: 'shipping',
    label: 'Shipping',
    icon: Package,
    tabs: [
      { label: 'Receiving', path: '/turkey-receiving' },
      { label: 'Shipments', path: '/shipments' },
      { label: 'Loads', path: '/loads' },
      { label: 'Arrival', path: '/lebanon-arrival' },
    ],
  },
  deliveries: {
    id: 'deliveries',
    label: 'Deliveries',
    icon: Truck,
    tabs: [
      { label: 'Deliveries', path: '/deliveries' },
      { label: 'Distribution', path: '/warehouse-distribution' },
      { label: 'Drivers', path: '/drivers' },
    ],
  },
  people: {
    id: 'people',
    label: 'People',
    icon: Users,
    tabs: [
      { label: 'Customers', path: '/customers' },
      { label: 'Merchants', path: '/merchants' },
      { label: 'Employees', path: '/employees' },
    ],
  },
  money: {
    id: 'money',
    label: 'Money',
    icon: Banknote,
    tabs: [
      { label: 'Overview', path: '/money' },
      { label: 'Who Owes Money', path: '/debts' },
      { label: 'Hand Over', path: '/hand-over' },
      { label: 'Expenses', path: '/expenses' },
      { label: 'Merchant Payables', path: '/merchant-payables' },
      {
        label: 'History',
        path: '/accounts',
        also: [
          { label: 'Payment History', path: '/accounts' },
          { label: 'Cash', path: '/cashboxes' },
          { label: 'Daily Cashbox', path: '/cashboxes/daily' },
          { label: 'Data checks', path: '/data-checks' },
          { label: 'Check Balances', path: '/settlements' },
        ],
      },
    ],
  },
  reports: {
    id: 'reports',
    label: 'Reports',
    icon: BarChart3,
    tabs: [{ label: 'Reports', path: '/reports' }],
  },
  settings: {
    id: 'settings',
    label: 'Settings',
    altLabel: 'Tools',
    icon: Settings,
    tabs: [
      { label: 'Settings', path: '/settings' },
      { label: 'Import Data', path: '/import-center' },
      { label: 'Audit log', path: '/audit' },
      { label: 'How It Works', path: '/system-flow' },
    ],
  },
}

/** The menu order for each role. Sections the role cannot open are left out automatically. */
const ORDER: Record<string, WorkspaceId[]> = {
  OWNER: ['home', 'shipping', 'deliveries', 'people', 'money', 'reports', 'settings'],
  FINANCE: ['home', 'money', 'people', 'reports', 'settings'],
  TURKEY_OPERATIONS: ['home', 'shipping', 'people', 'money', 'settings'],
  LEBANON_OPERATIONS: ['home', 'shipping', 'deliveries', 'money', 'people', 'settings'],
  DRIVER: ['deliveries'],
}
ORDER.ADMIN = ORDER.OWNER

/** Every page address that belongs to a workspace, including its detail pages (e.g. /shipments/123). */
function workspacePaths(ws: Workspace): string[] {
  return ws.tabs.flatMap((t) => [t.path, ...(t.also?.map((a) => a.path) ?? [])])
}

/** Which workspace a page belongs to. Detail pages belong to their list page's workspace. */
export function workspaceForPath(pathname: string): Workspace | undefined {
  const all = Object.values(WORKSPACES)
  const exact = all.find((ws) => workspacePaths(ws).includes(pathname))
  if (exact) return exact
  return all.find((ws) => workspacePaths(ws).some((p) => p !== '/' && pathname.startsWith(`${p}/`)))
}

/**
 * Builds the menu for a role. `allowed(path)` says whether the user may open a page.
 * A section with one allowed tab is named after that tab, so nobody sees "Money" for a page of expenses only.
 */
export function buildNavigation(role: string | undefined, allowed: (path: string) => boolean): NavGroup[] {
  const order = ORDER[role ?? ''] ?? ORDER.OWNER
  const items: NavItem[] = []

  for (const id of order) {
    const ws = WORKSPACES[id]
    const open = ws.tabs.filter((t) => allowed(t.path))
    if (open.length === 0) continue
    const single = open.length === 1
    const label = single && ws.id !== 'home' ? open[0].label : open[0].path === ws.tabs[0].path ? ws.label : (ws.altLabel ?? ws.label)
    items.push({ label, path: open[0].path, icon: ws.icon, match: workspacePaths(ws) })
  }

  // Anything the user may open that no section lists (for example an extra permission) stays reachable.
  const listed = new Set(items.flatMap((i) => i.match ?? []))
  const missing = Object.values(WORKSPACES)
    .flatMap((ws) => ws.tabs.map((t) => ({ ws, t })))
    .filter(({ t }) => !listed.has(t.path) && allowed(t.path))
  for (const { ws, t } of missing) items.push({ label: t.label, path: t.path, icon: ws.icon, match: [t.path] })

  const settingsIndex = items.findIndex((i) => i.match?.includes('/settings') || i.match?.includes('/import-center'))
  if (settingsIndex > 0) {
    return [{ items: items.slice(0, settingsIndex) }, { items: items.slice(settingsIndex) }]
  }
  return [{ items }]
}

/** Kept for any code that still reads the full, unfiltered list. */
export const navigation: NavGroup[] = buildNavigation('OWNER', () => true)
