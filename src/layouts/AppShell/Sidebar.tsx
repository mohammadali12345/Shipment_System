import { useMemo, useState } from 'react'
import { Anchor, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { DropdownMenu } from '../../components/ui/ActionMenu'
import { buildNavigation } from '../../config/navigation'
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
  const [userMenuOpen, setUserMenuOpen] = useState(false)

  const collapsed = sidebarCollapsed && !onNavigate

  // Each role gets its own short menu. See config/navigation.ts.
  const visibleNavigation = useMemo(() => {
    return buildNavigation(user?.role, canOpen)
  }, [canOpen, user?.role])

  const isItemActive = (item: { path: string; match?: string[] }, routerActive: boolean) =>
    item.match ? item.match.some((p) => pathname === p || pathname.startsWith(`${p}/`)) : routerActive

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
              <p className="text-[14.5px] leading-tight font-extrabold tracking-[-0.01em] text-[var(--color-text-inverse)]">
                SHIP ERP
              </p>
              <p className="text-[10.5px] font-semibold tracking-[0.06em] text-[var(--color-sidebar-section)] uppercase">
                Turkey to Lebanon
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

      {/* Navigation */}
      <nav className="scrollbar-thin flex flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden py-1.5">
        {visibleNavigation.map((group, groupIndex) => (
          <div key={group.title ?? `group-${groupIndex}`} className="flex flex-col gap-0.5">
            {group.title && !collapsed && (
              <p className="px-3 pt-3.5 pb-1.5 text-[10px] font-bold tracking-[0.12em] text-[var(--color-sidebar-section)] uppercase">
                {group.title}
              </p>
            )}
            {group.title && collapsed && (
              <div className="mx-auto my-2 h-px w-6 bg-[var(--color-sidebar-divider)]" />
            )}

            {group.items.map((item) => {
              const accent = accentTokens(accentForPath(item.path))
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === '/'}
                  onClick={onNavigate}
                  title={collapsed ? item.label : undefined}
                  className={({ isActive: routerActive }) => {
                    const isActive = isItemActive(item, routerActive)
                    return cn(
                      'group relative flex items-center gap-3 overflow-hidden rounded-[var(--radius-md)] py-2.5',
                      'transition-[background-color,color,transform] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
                      collapsed ? 'justify-center px-2' : 'px-2.5',
                      isActive
                        ? 'text-[var(--color-text-inverse)]'
                        : cn(
                            'text-[var(--color-text-sidebar)] hover:bg-[var(--color-sidebar-hover)]',
                            'hover:text-[var(--color-text-inverse)]',
                            !collapsed && 'hover:translate-x-[3px]',
                            'motion-reduce:hover:translate-x-0',
                          ),
                    )
                  }}
                >
                  {({ isActive: routerActive }) => {
                    const isActive = isItemActive(item, routerActive)
                    return (
                    <>
                      {/* Animated active background + accent rail */}
                      <span
                        aria-hidden
                        className={cn(
                          'pointer-events-none absolute inset-0 rounded-[var(--radius-md)]',
                          'bg-[image:var(--color-sidebar-active-bg-strong)]',
                          'transition-opacity duration-[var(--motion-base)] ease-[var(--ease-out)]',
                          isActive ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                      <span
                        aria-hidden
                        className={cn(
                          'pointer-events-none absolute top-1/2 left-0 w-[3px] -translate-y-1/2 rounded-r-full',
                          'transition-[height,opacity] duration-[var(--motion-base)] ease-[var(--ease-spring)]',
                          isActive ? 'h-5 opacity-100' : 'h-0 opacity-0',
                        )}
                        style={{ background: accent.solid, boxShadow: `0 0 10px ${accent.glow}` }}
                      />

                      <span
                        aria-hidden
                        className={cn(
                          'relative z-[1] inline-flex size-[30px] shrink-0 items-center justify-center rounded-[var(--radius-sm)]',
                          'transition-[background-color,color,box-shadow,transform] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
                          isActive
                            ? 'bg-white/[0.09] text-[var(--color-sidebar-icon-active)] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]'
                            : 'text-[var(--color-sidebar-icon)] group-hover:bg-white/[0.06] group-hover:text-[var(--color-text-inverse)]',
                        )}
                      >
                        <item.icon
                          className="size-[18px] transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:scale-110 motion-reduce:transform-none"
                          strokeWidth={isActive ? 2.35 : 2}
                        />
                      </span>

                      {!collapsed && (
                        <span
                          className={cn(
                            'relative z-[1] truncate text-[13.5px]',
                            isActive ? 'font-bold' : 'font-medium',
                          )}
                        >
                          {item.label}
                        </span>
                      )}
                    </>
                    )
                  }}
                </NavLink>
              )
            })}
          </div>
        ))}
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
