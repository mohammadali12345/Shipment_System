import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronsLeft, ChevronsRight, LogOut, Search } from 'lucide-react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { useCommandPalette } from '../../components/search/CommandPalette'
import { DropdownMenu } from '../../components/ui/ActionMenu'
import { SkyCargoMark } from '../../components/brand/SkyCargoMark'
import {
  buildSidebarGroups,
  GROUP_ACCENT,
  isGroupActive,
  isItemActive,
  type BuiltSidebarGroup,
  type SidebarItem,
} from '../../config/navigation'
import { useCanOpen } from '../../config/useCanOpen'
import { chipVars } from '../../lib/accents'
import { cn } from '../../lib/cn'

interface SidebarProps {
  onNavigate?: () => void
  className?: string
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

const ROLE_LABEL: Record<string, string> = {
  OWNER: 'Owner',
  ADMIN: 'Administrator',
  FINANCE: 'Finance',
  TURKEY_OPERATIONS: 'Turkey operations',
  LEBANON_OPERATIONS: 'Lebanon operations',
  DRIVER: 'Driver',
}

/**
 * Floating navigation dock. Each module has its own gradient tile; the active
 * module becomes a lit pill, and its pages hang off a track below it.
 */
export function Sidebar({ onNavigate, className }: SidebarProps) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { sidebarCollapsed, toggleSidebar } = useApp()
  const { user, can, logout } = useAuth()
  const canOpen = useCanOpen()
  const { openPalette } = useCommandPalette()
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set())

  const collapsed = sidebarCollapsed && !onNavigate

  const { main: mainGroups, admin: adminGroups } = useMemo(
    () => buildSidebarGroups(user?.role, canOpen),
    [canOpen, user?.role],
  )
  const allGroups = useMemo(() => [...mainGroups, ...adminGroups], [mainGroups, adminGroups])

  // Auto-expand the group that contains the current path, keep manually opened groups open.
  useEffect(() => {
    const activeGroup = allGroups.find((g) => isGroupActive(g, pathname) && g.items.length > 0)
    if (activeGroup) {
      setExpandedGroups((prev) => (prev.has(activeGroup.id) ? prev : new Set([...prev, activeGroup.id])))
    }
  }, [pathname, allGroups])

  const toggleGroup = (id: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const tile = (group: BuiltSidebarGroup, active: boolean) => {
    const family = GROUP_ACCENT[group.id] ?? 'ops'
    return (
      <span
        className={cn(
          'icon-chip icon-chip-md relative z-[1] shrink-0',
          active ? 'sc-tile-on' : 'icon-chip-solid sc-tile',
        )}
        style={chipVars(family)}
      >
        <group.icon className="size-[17px]" strokeWidth={2.2} />
      </span>
    )
  }

  const renderItem = (item: SidebarItem, group: BuiltSidebarGroup) => {
    const best = group.items
      .filter((i) => isItemActive(i, pathname))
      .sort((a, b) => b.path.length - a.path.length)[0]
    const active = best?.path === item.path
    return (
      <NavLink
        key={item.path}
        to={item.path}
        end
        onClick={onNavigate}
        className={cn(
          'group/item relative flex items-center gap-2.5 rounded-[var(--radius-sm)] py-[7px] pr-2.5 pl-3',
          'transition-[background-color,color] duration-[var(--motion-fast)] ease-[var(--ease-hover)]',
          active
            ? 'bg-[var(--sb-sub-active-bg)] font-semibold text-[var(--sb-sub-active)]'
            : 'text-[var(--sb-text)] hover:bg-[var(--sb-hover)] hover:text-[var(--sb-text-strong)]',
        )}
      >
        <span
          aria-hidden
          className={cn(
            'absolute top-1/2 -left-[13px] size-[7px] -translate-y-1/2 rounded-full border-2 transition-all duration-[var(--motion-base)] ease-[var(--ease-spring)]',
            active
              ? 'scale-100 border-[var(--sb-sub-active)] bg-[var(--sb-sub-active)] shadow-[0_0_10px_var(--sb-sub-active)]'
              : 'scale-75 border-[var(--sb-track)] bg-[var(--sb-bg)] group-hover/item:scale-100 group-hover/item:border-[var(--sb-muted)]',
          )}
        />
        <span className="truncate text-[12.75px]">{item.label}</span>
      </NavLink>
    )
  }

  const rowClass = (active: boolean) =>
    cn(
      'group relative flex w-full items-center gap-3 overflow-hidden rounded-[var(--radius-md)] py-[7px]',
      'transition-[background-color,color,box-shadow,transform] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
      collapsed ? 'justify-center px-0' : 'pr-2.5 pl-[7px]',
      active
        ? 'sc-nav-active text-[var(--sb-active-text)] shadow-[0_12px_26px_-14px_var(--action-glow)]'
        : 'text-[var(--sb-text)] hover:bg-[var(--sb-hover)] hover:text-[var(--sb-text-strong)]',
    )

  const renderGroup = (group: BuiltSidebarGroup) => {
    const groupActive = isGroupActive(group, pathname)
    const isExpanded = expandedGroups.has(group.id)

    if (group.directPath) {
      return (
        <NavLink
          key={group.id}
          to={group.directPath}
          end={group.directPath === '/'}
          onClick={onNavigate}
          title={collapsed ? group.label : undefined}
          aria-label={collapsed ? group.label : undefined}
          className={rowClass(groupActive)}
        >
          {tile(group, groupActive)}
          {!collapsed && (
            <span className={cn('relative z-[1] truncate text-[13.5px]', groupActive ? 'font-bold' : 'font-semibold')}>
              {group.label}
            </span>
          )}
        </NavLink>
      )
    }

    return (
      <div key={group.id} className="flex flex-col">
        <button
          type="button"
          title={collapsed ? group.label : undefined}
          aria-label={collapsed ? group.label : undefined}
          aria-expanded={collapsed ? undefined : isExpanded}
          onClick={() => {
            if (collapsed) {
              const first = group.items[0]
              if (first) navigate(first.path)
              return
            }
            toggleGroup(group.id)
          }}
          className={rowClass(groupActive && (collapsed || !isExpanded))}
        >
          {tile(group, groupActive && (collapsed || !isExpanded))}
          {!collapsed && (
            <>
              <span
                className={cn(
                  'relative z-[1] flex-1 truncate text-left text-[13.5px]',
                  groupActive ? 'font-bold text-[var(--sb-text-strong)]' : 'font-semibold',
                  groupActive && !isExpanded && 'text-[var(--sb-active-text)]',
                )}
              >
                {group.label}
              </span>
              <ChevronDown
                className={cn(
                  'relative z-[1] size-3.5 shrink-0 opacity-70 transition-transform duration-[var(--motion-base)] ease-[var(--ease-out)] motion-reduce:transform-none',
                  isExpanded ? '-rotate-180' : 'rotate-0',
                )}
                strokeWidth={2.5}
              />
            </>
          )}
        </button>

        {!collapsed && (
          <div
            className="grid transition-[grid-template-rows] duration-[var(--motion-base)] ease-[var(--ease-out)]"
            style={{ gridTemplateRows: isExpanded ? '1fr' : '0fr' }}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="relative ml-[24px] flex flex-col gap-0.5 border-l border-[var(--sb-track)] py-1 pl-3">
                {group.items.map((item) => renderItem(item, group))}
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <aside
      className={cn(
        'sc-sidebar relative flex h-full shrink-0 flex-col gap-1.5 overflow-hidden p-3',
        'rounded-[var(--radius-2xl)] border border-[var(--sb-border)] bg-[var(--sb-bg)] shadow-[var(--sb-shadow)] backdrop-blur-2xl',
        'transition-[width] duration-[var(--motion-slow)] ease-[var(--ease-drawer)]',
        collapsed ? 'w-[var(--sidebar-collapsed-width)]' : 'w-[var(--sidebar-width)]',
        onNavigate && 'w-full rounded-none rounded-r-[var(--radius-2xl)]',
        className,
      )}
    >
      {/* Brand */}
      <div className={cn('flex items-center gap-2.5 px-1 pt-1 pb-2', collapsed && 'justify-center px-0')}>
        <SkyCargoMark className="size-10 drop-shadow-[0_10px_18px_rgba(47,99,255,0.45)]" animated />
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="font-display text-[15px] leading-none font-extrabold tracking-[-0.02em] text-[var(--sb-text-strong)]">
              SKY CARGO
            </p>
            <p className="mt-1 text-[10px] font-bold tracking-[0.16em] text-[var(--sb-muted)] uppercase">
              Control Tower
            </p>
          </div>
        )}
      </div>

      {/* Search */}
      <button
        type="button"
        onClick={openPalette}
        title={collapsed ? 'Search (Ctrl K)' : undefined}
        aria-label="Search (Ctrl K)"
        className={cn(
          'group flex h-10 w-full shrink-0 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--sb-border)] bg-[var(--color-surface-inset)]',
          'text-[12.5px] text-[var(--sb-muted)] transition-[border-color,color,box-shadow] duration-[var(--motion-fast)]',
          'hover:border-[var(--color-border-accent)] hover:text-[var(--sb-text-strong)] hover:shadow-[var(--shadow-focus)]',
          collapsed ? 'justify-center px-0' : 'px-3',
        )}
      >
        <Search className="size-4 shrink-0" strokeWidth={2.2} />
        {!collapsed && (
          <>
            <span className="flex-1 text-left">Search or jump to…</span>
            <kbd className="rounded-[5px] border border-[var(--sb-border)] bg-[var(--color-surface)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--sb-muted)]">
              Ctrl K
            </kbd>
          </>
        )}
      </button>

      {/* Navigation */}
      <nav aria-label="Main" className="scrollbar-thin -mx-1 flex min-h-0 flex-1 flex-col gap-1 overflow-x-hidden overflow-y-auto px-1 py-1.5 [&>*]:shrink-0">
        {!collapsed && (
          <p className="px-2 pt-1 pb-1 text-[10px] font-bold tracking-[0.14em] text-[var(--sb-muted)] uppercase">Workspace</p>
        )}
        {mainGroups.map(renderGroup)}

        {adminGroups.length > 0 && (
          <>
            {!collapsed ? (
              <p className="px-2 pt-3 pb-1 text-[10px] font-bold tracking-[0.14em] text-[var(--sb-muted)] uppercase">System</p>
            ) : (
              <span className="mx-auto my-2 h-px w-8 bg-[var(--sb-track)]" aria-hidden />
            )}
            {adminGroups.map(renderGroup)}
          </>
        )}
      </nav>

      {/* Account */}
      <DropdownMenu
        open={userMenuOpen}
        onClose={() => setUserMenuOpen(false)}
        align="left"
        items={[
          ...(can('settings:read') ? [{ label: 'Settings', onClick: () => navigate('/settings') }] : []),
          {
            label: 'Sign Out',
            onClick: () => {
              void logout().then(() => navigate('/login'))
            },
            destructive: true,
          },
        ]}
        className="w-full"
      >
        <button
          type="button"
          onClick={() => setUserMenuOpen((v) => !v)}
          className={cn(
            'group w-full rounded-[var(--radius-lg)] border border-[var(--sb-border)] bg-[var(--color-surface-inset)] p-2 text-left',
            'transition-[border-color,box-shadow] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
            'hover:border-[var(--color-border-strong)] hover:shadow-[var(--shadow-sm)]',
          )}
          aria-expanded={userMenuOpen}
          aria-label="Account menu"
        >
          <div className={cn('flex items-center gap-2.5', collapsed && 'justify-center')}>
            <div className="relative shrink-0">
              <div className="flex size-9 items-center justify-center rounded-[var(--radius-md)] bg-[image:var(--brand-gradient)] text-[12px] font-extrabold text-white shadow-[0_8px_16px_-8px_var(--action-glow)]">
                {initials(user?.name ?? 'U')}
              </div>
              <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-[var(--color-surface)] bg-[var(--color-success-dot)]" />
            </div>
            {!collapsed && (
              <>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] font-bold text-[var(--sb-text-strong)]">{user?.name ?? 'User'}</p>
                  <p className="truncate text-[10.5px] font-medium text-[var(--sb-muted)]">
                    {ROLE_LABEL[user?.role ?? ''] ?? user?.role ?? ''}
                  </p>
                </div>
                <LogOut className="size-3.5 shrink-0 text-[var(--sb-muted)] transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none" aria-hidden />
              </>
            )}
          </div>
        </button>
      </DropdownMenu>

      {!onNavigate && (
        <button
          type="button"
          onClick={toggleSidebar}
          className={cn(
            'hidden h-8 shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] text-[11px] font-semibold text-[var(--sb-muted)] lg:flex',
            'transition-[background-color,color] duration-[var(--motion-fast)] hover:bg-[var(--sb-hover)] hover:text-[var(--sb-text-strong)]',
          )}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronsRight className="size-4" /> : <><ChevronsLeft className="size-4" /> Collapse</>}
        </button>
      )}
    </aside>
  )
}
