import { useEffect, useMemo, useState } from 'react'
import { Anchor, ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { useCommandPalette } from '../../components/search/CommandPalette'
import { DropdownMenu } from '../../components/ui/ActionMenu'
import {
  buildSidebarGroups,
  isGroupActive,
  isItemActive,
  type BuiltSidebarGroup,
  type SidebarItem,
} from '../../config/navigation'
import { useCanOpen } from '../../config/useCanOpen'
import { accentTokens, accentForPath } from '../../lib/accents'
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

  // Auto-expand the group that contains the current path, preserve manually opened groups
  useEffect(() => {
    const activeGroup = allGroups.find((g) => isGroupActive(g, pathname) && g.items.length > 0)
    if (activeGroup) {
      setExpandedGroups((prev) => {
        if (prev.has(activeGroup.id)) return prev
        return new Set([...prev, activeGroup.id])
      })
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

  const renderItem = (item: SidebarItem) => {
    const accent = accentTokens(accentForPath(item.path))
    const active = isItemActive(item, pathname)
    return (
      <NavLink
        key={item.path}
        to={item.path}
        onClick={onNavigate}
        className={cn(
          'group relative flex items-center gap-2 overflow-hidden rounded-[var(--radius-md)] px-3 py-[7px]',
          'transition-[background-color,color,transform] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
          active
            ? 'bg-white/[0.08] text-[var(--color-text-inverse)]'
            : 'text-[var(--color-sidebar-section)] hover:bg-white/[0.05] hover:text-[var(--color-text-inverse)] hover:translate-x-[2px] motion-reduce:hover:translate-x-0',
        )}
      >
        {/* Accent rail */}
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute top-1/2 left-0 w-[3px] -translate-y-1/2 rounded-r-full',
            'transition-[height,opacity] duration-[var(--motion-base)] ease-[var(--ease-spring)]',
            active ? 'h-3.5 opacity-100' : 'h-0 opacity-0',
          )}
          style={{ background: accent.solid, boxShadow: `0 0 7px ${accent.glow}` }}
        />
        <span
          className={cn(
            'relative z-[1] truncate text-[12.5px]',
            active ? 'font-semibold text-[var(--color-text-inverse)]' : 'font-medium',
          )}
        >
          {item.label}
        </span>
      </NavLink>
    )
  }

  const renderGroup = (group: BuiltSidebarGroup) => {
    const isDirect = Boolean(group.directPath)
    const groupActive = isGroupActive(group, pathname)
    const isExpanded = expandedGroups.has(group.id)

    if (isDirect && group.directPath) {
      const accent = accentTokens(accentForPath(group.directPath))
      return (
        <NavLink
          key={group.id}
          to={group.directPath}
          end={group.directPath === '/'}
          onClick={onNavigate}
          title={collapsed ? group.label : undefined}
          className={({ isActive }) => {
            const active = isActive || groupActive
            return cn(
              'group relative flex items-center gap-3 overflow-hidden rounded-[var(--radius-md)] py-2.5',
              'transition-[background-color,color,transform] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
              collapsed ? 'justify-center px-2' : 'px-2.5',
              active
                ? 'text-[var(--color-text-inverse)]'
                : 'text-[var(--color-text-sidebar)] hover:bg-[var(--color-sidebar-hover)] hover:text-[var(--color-text-inverse)] hover:translate-x-[3px] motion-reduce:hover:translate-x-0',
            )
          }}
        >
          {({ isActive }) => {
            const active = isActive || groupActive
            return (
              <>
                <span
                  aria-hidden
                  className={cn(
                    'pointer-events-none absolute inset-0 rounded-[var(--radius-md)] bg-[image:var(--color-sidebar-active-bg-strong)]',
                    'transition-opacity duration-[var(--motion-base)]',
                    active ? 'opacity-100' : 'opacity-0',
                  )}
                />
                <span
                  aria-hidden
                  className={cn(
                    'pointer-events-none absolute top-1/2 left-0 w-[3px] -translate-y-1/2 rounded-r-full',
                    'transition-[height,opacity] duration-[var(--motion-base)] ease-[var(--ease-spring)]',
                    active ? 'h-5 opacity-100' : 'h-0 opacity-0',
                  )}
                  style={{ background: accent.solid, boxShadow: `0 0 10px ${accent.glow}` }}
                />
                <span
                  className={cn(
                    'relative z-[1] inline-flex size-[30px] shrink-0 items-center justify-center rounded-[var(--radius-sm)]',
                    'transition-[background-color,box-shadow,transform] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
                    active
                      ? 'bg-white/[0.09] text-[var(--color-sidebar-icon-active)] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]'
                      : 'text-[var(--color-sidebar-icon)] group-hover:bg-white/[0.06] group-hover:text-[var(--color-text-inverse)]',
                  )}
                >
                  <group.icon
                    className="size-[18px] transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:scale-110 motion-reduce:transform-none"
                    strokeWidth={active ? 2.35 : 2}
                  />
                </span>
                {!collapsed && (
                  <span
                    className={cn(
                      'relative z-[1] truncate text-[13.5px]',
                      active ? 'font-bold' : 'font-medium',
                    )}
                  >
                    {group.label}
                  </span>
                )}
              </>
            )
          }}
        </NavLink>
      )
    }

    // Expandable group
    return (
      <div key={group.id} className="flex flex-col gap-0">
        <button
          type="button"
          title={collapsed ? group.label : undefined}
          onClick={() => {
            if (collapsed) return
            toggleGroup(group.id)
          }}
          className={cn(
            'group relative flex w-full items-center gap-3 overflow-hidden rounded-[var(--radius-md)] py-2.5',
            'transition-[background-color,color] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
            collapsed ? 'justify-center px-2' : 'px-2.5',
            'text-[var(--color-text-sidebar)] hover:bg-[var(--color-sidebar-hover)] hover:text-[var(--color-text-inverse)]',
          )}
        >
          {/* Soft background when active but collapsed */}
          {groupActive && collapsed && (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-[var(--radius-md)] opacity-50 bg-[image:var(--color-sidebar-active-bg-strong)]"
            />
          )}
          <span
            className={cn(
              'relative z-[1] inline-flex size-[30px] shrink-0 items-center justify-center rounded-[var(--radius-sm)]',
              'transition-[background-color,box-shadow,transform] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
              groupActive
                ? 'bg-white/[0.09] text-[var(--color-sidebar-icon-active)] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]'
                : 'text-[var(--color-sidebar-icon)] group-hover:bg-white/[0.06] group-hover:text-[var(--color-text-inverse)]',
            )}
          >
            <group.icon
              className="size-[18px] transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:scale-110 motion-reduce:transform-none"
              strokeWidth={groupActive ? 2.35 : 2}
            />
          </span>
          {!collapsed && (
            <>
              <span
                className={cn(
                  'relative z-[1] flex-1 truncate text-left text-[13.5px]',
                  groupActive ? 'font-bold text-[var(--color-text-inverse)]' : 'font-medium',
                )}
              >
                {group.label}
              </span>
              <ChevronDown
                className={cn(
                  'relative z-[1] size-3.5 shrink-0 text-[var(--color-sidebar-icon)]',
                  'transition-transform duration-200 ease-out motion-reduce:transform-none',
                  isExpanded ? '-rotate-180' : 'rotate-0',
                )}
                strokeWidth={2.5}
              />
            </>
          )}
        </button>

        {/* Animated expandable children */}
        {!collapsed && (
          <div
            style={{
              display: 'grid',
              gridTemplateRows: isExpanded ? '1fr' : '0fr',
              transition: 'grid-template-rows 0.18s ease-out',
            }}
          >
            <div style={{ overflow: 'hidden', minHeight: 0 }}>
              <div className="relative flex flex-col gap-0.5 pl-[15px] pr-0 pb-1.5 pt-0.5">
                {/* Vertical track line */}
                <span
                  aria-hidden
                  className="pointer-events-none absolute top-0 bottom-2 left-[14px] w-px bg-white/[0.08]"
                />
                {group.items.map(renderItem)}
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
        'relative flex h-full shrink-0 flex-col gap-0.5 p-3 sm:p-3.5',
        'bg-[var(--color-sidebar-bg)] bg-[image:var(--color-sidebar-bg-gradient)]',
        'transition-[width] duration-[var(--motion-slow)] ease-[var(--ease-drawer)]',
        collapsed ? 'w-[var(--sidebar-collapsed-width)]' : 'w-[var(--sidebar-width)]',
        onNavigate && 'w-[var(--sidebar-width)]',
        className,
      )}
    >
      {/* Brand */}
      <div
        className={cn(
          'flex items-center py-2.5',
          collapsed ? 'justify-center px-0' : 'justify-between px-2',
        )}
      >
        <div className={cn('group flex min-w-0 items-center gap-2.5', collapsed && 'justify-center')}>
          <div className="relative flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[linear-gradient(145deg,#38bdf8_0%,#0ea5e9_55%,#0284c7_100%)] shadow-[0_6px_16px_-6px_rgba(56,189,248,0.7),inset_0_1px_0_rgba(255,255,255,0.35)]">
            <Anchor
              className="size-[19px] text-[var(--navy-900)] transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:-rotate-6 motion-reduce:transform-none"
              strokeWidth={2.5}
            />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="text-[13px] leading-tight font-extrabold tracking-[-0.01em] text-[var(--color-text-inverse)]">
                SKY CARGO SERVICES
              </p>
              <p className="text-[9.5px] font-semibold tracking-[0.09em] text-[var(--color-sidebar-section)] uppercase">
                AIR · SEA · LOGISTICS
              </p>
            </div>
          )}
        </div>

        {!onNavigate && (
          <button
            type="button"
            onClick={toggleSidebar}
            className={cn(
              'hidden shrink-0 rounded-[var(--radius-sm)] p-1 text-[var(--color-sidebar-icon)] lg:flex',
              'transition-[background-color,color,transform] duration-[var(--motion-fast)] ease-[var(--ease-hover)]',
              'hover:bg-[var(--color-sidebar-hover)] hover:text-[var(--color-text-inverse)] active:scale-95',
            )}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="size-4" /> : <ChevronLeft className="size-4" />}
          </button>
        )}
      </div>

      <div className="mx-1 h-px bg-[linear-gradient(90deg,transparent,var(--color-sidebar-divider)_18%,var(--color-sidebar-divider)_82%,transparent)]" />

      {/* Search bar */}
      {!collapsed && (
        <button
          type="button"
          onClick={openPalette}
          className={cn(
            'group flex w-full items-center gap-2 rounded-[var(--radius-md)] px-3 py-2',
            'border border-white/[0.07] bg-white/[0.04]',
            'text-[var(--color-sidebar-section)] text-[12.5px]',
            'transition-[background-color,border-color,color] duration-[var(--motion-fast)] ease-[var(--ease-hover)]',
            'hover:border-white/[0.12] hover:bg-white/[0.07] hover:text-[var(--color-text-inverse)]',
          )}
          aria-label="Search (Ctrl K)"
        >
          <Search className="size-3.5 shrink-0" strokeWidth={2} />
          <span className="flex-1 text-left">Search...</span>
          <kbd className="rounded border border-white/[0.1] bg-white/[0.06] px-1.5 py-0.5 text-[9.5px] font-semibold text-[var(--color-sidebar-section)]">⌘K</kbd>
        </button>
      )}
      {collapsed && (
        <button
          type="button"
          onClick={openPalette}
          title="Search (Ctrl K)"
          className={cn(
            'flex h-8 w-full items-center justify-center rounded-[var(--radius-md)]',
            'text-[var(--color-sidebar-icon)]',
            'transition-[background-color,color] duration-[var(--motion-fast)]',
            'hover:bg-[var(--color-sidebar-hover)] hover:text-[var(--color-text-inverse)]',
          )}
        >
          <Search className="size-4" strokeWidth={2} />
        </button>
      )}

      {/* Navigation */}
      <nav className="scrollbar-thin flex flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden py-1.5">
        {mainGroups.map(renderGroup)}

        {adminGroups.length > 0 && (
          <>
            <div className="mx-1 my-2 h-px bg-[linear-gradient(90deg,transparent,var(--color-sidebar-divider)_18%,var(--color-sidebar-divider)_82%,transparent)]" />
            {!collapsed && (
              <p className="px-3 pb-1 text-[10px] font-bold tracking-[0.12em] text-[var(--color-sidebar-section)] uppercase">
                Admin
              </p>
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
            'group w-full rounded-[var(--radius-lg)] p-2 text-left',
            'border border-white/[0.07] bg-[var(--color-sidebar-footer-bg)]',
            'transition-[background-color,border-color,transform] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
            'hover:border-white/[0.13] hover:bg-white/[0.07] active:scale-[0.99]',
          )}
          aria-expanded={userMenuOpen}
        >
          <div className={cn('flex items-center gap-2.5', collapsed && 'justify-center')}>
            <div className="relative shrink-0">
              <div className="flex size-9 items-center justify-center rounded-[var(--radius-md)] bg-[linear-gradient(145deg,rgba(56,189,248,0.22),rgba(56,189,248,0.08))] text-[11.5px] font-extrabold text-[var(--color-sidebar-icon-active)] shadow-[inset_0_0_0_1px_rgba(56,189,248,0.22)]">
                {initials(user?.name ?? 'U')}
              </div>
              <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-[var(--navy-800)] bg-[var(--color-success-dot)]" />
            </div>

            {!collapsed && (
              <>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] font-bold text-[var(--color-text-inverse)]">
                    {user?.name ?? 'User'}
                  </p>
                  <p className="truncate text-[10.5px] text-[var(--color-sidebar-section)]">
                    {user?.email ?? ''}
                  </p>
                </div>
                <ChevronDown className="size-3.5 shrink-0 text-[var(--color-sidebar-icon)] transition-transform duration-[var(--motion-base)] ease-[var(--ease-out)] group-hover:translate-y-px motion-reduce:transform-none" />
              </>
            )}
          </div>
        </button>
      </DropdownMenu>
    </aside>
  )
}
