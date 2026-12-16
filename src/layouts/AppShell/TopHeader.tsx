import { useEffect, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Bell, Calendar, ChevronDown, ChevronRight, Info, Menu, Search } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { searchApi } from '../../api/search'
import { useCommandPalette } from '../../components/search/CommandPalette'
import { useOffline } from '../../app/providers/OfflineProvider'
import { ChangePasswordModal } from '../../components/auth/ChangePasswordModal'
import { useAuth } from '../../app/providers/AuthProvider'
import { SyncCenterDrawer } from '../../components/offline/SyncCenterDrawer'
import { DropdownMenu } from '../../components/ui/ActionMenu'
import { IconButton } from '../../components/ui/Button'
import { IconChip } from '../../components/ui/IconChip'
import { SyncStatus } from '../../components/ui/SyncStatus'
import { ThemeSwitcher } from '../../components/theme/ThemeSwitcher'
import type { AccentFamily } from '../../lib/accents'
import { cn } from '../../lib/cn'

interface TopHeaderProps {
  title: string
  subtitle: string
  displayDate: string
  /** Module (sidebar group) name shown above the title. */
  section?: string
  /** Sibling pages of the current module, shown as tabs under the title. */
  tabs?: ReactNode
  /** Module icon + accent family for the current route. */
  icon?: LucideIcon
  accent?: AccentFamily
  onMenuClick?: () => void
  className?: string
}

export function TopHeader({
  title,
  subtitle,
  displayDate,
  icon,
  accent = 'ops',
  section,
  tabs,
  onMenuClick,
  className,
}: TopHeaderProps) {
  const { browserOnline, apiReachable, syncing, pendingCount, usingCachedData } = useOffline()
  const [syncOpen, setSyncOpen] = useState(false)
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const { openPalette } = useCommandPalette()
  const alertsQuery = useQuery({
    queryKey: ['alerts'],
    queryFn: ({ signal }) => searchApi.alerts(signal),
    enabled: Boolean(user),
    refetchInterval: 60_000,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  })
  const alerts = alertsQuery.data?.data ?? []
  // Never say "nothing needs attention" when the alerts simply could not be loaded.
  const alertsFailed = alertsQuery.isError && !alertsQuery.data
  const queryClient = useQueryClient()
  // Any saved change (a payment checked, a driver given work, cash handed over…) can clear or add an alert: ask again
  // shortly after it, instead of showing the old count for up to a minute. Several saves in a row ask only once.
  useEffect(() => {
    let timer: number | undefined
    const unsubscribe = queryClient.getMutationCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'success') return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: ['alerts'] }), 1200)
    })
    return () => {
      unsubscribe()
      window.clearTimeout(timer)
    }
  }, [queryClient])
  const urgent = alerts.filter((a) => a.level !== 'info').length

  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [passwordOpen, setPasswordOpen] = useState(false)

  return (
    <header
      className={cn(
        'sticky top-0 z-30 min-w-0 shrink-0 px-[var(--page-padding)] pt-3 lg:pt-4',
        className,
      )}
    >
      <div className="sc-commandbar flex min-w-0 flex-col gap-3 rounded-[var(--radius-xl)] px-3 py-3 sm:px-4 lg:px-5">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      {/* Page identity */}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {onMenuClick && (
          <IconButton
            label="Open menu"
            tone="bordered"
            onClick={onMenuClick}
            className="md:hidden"
          >
            <Menu className="size-4" />
          </IconButton>
        )}
        {icon && <IconChip icon={icon} family={accent} size="lg" motion="none" className="icon-chip-solid hidden sm:inline-flex" />}
        <div className="min-w-0 flex-1">
          {section ? (
            <p className="sc-crumb whitespace-nowrap">
              <span className="hidden md:inline">SKY CARGO</span>
              <ChevronRight className="hidden size-3 md:inline" aria-hidden />
              <span className="truncate text-[var(--color-brand-link)]">{section}</span>
            </p>
          ) : null}
          <h1 className="page-title truncate text-[1.2rem] sm:text-[1.4rem] lg:text-[length:var(--type-page-title)]">
            {title}
          </h1>
          <p className="page-subtitle mt-0.5 hidden truncate text-[12px] sm:block">{subtitle}</p>
        </div>
      </div>

      {/* Control cluster */}
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
        {/* Grouped utility actions */}
        <div className="flex items-center gap-0.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-[var(--shadow-xs)]">
          <button
            type="button"
            onClick={openPalette}
            aria-label="Search and quick actions (Ctrl+K)"
            className="inline-flex h-[var(--control-height-sm)] items-center gap-2 rounded-[var(--radius-sm)] px-2.5 text-[12px] font-semibold text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text-primary)] 2xl:min-w-[220px]"
          >
            <Search className="size-4" aria-hidden />
            <span className="hidden flex-1 text-left font-medium text-[var(--color-text-faint)] 2xl:inline">Search shipments, people…</span>
            <kbd className="hidden rounded border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-1 text-[10px] font-semibold text-[var(--color-text-faint)] 2xl:inline">Ctrl K</kbd>
          </button>

          <span className="h-4 w-px bg-[var(--color-border)]" aria-hidden />

          <ThemeSwitcher />

          <div className="relative">
            <IconButton
              label={urgent > 0 ? `Notifications, ${urgent} need attention` : 'Notifications'}
              motion="rotate"
              onClick={() => {
                setNotificationsOpen((v) => !v)
                setProfileOpen(false)
              }}
            >
              <Bell className="size-4" />
            </IconButton>
            {urgent > 0 ? (
              <span
                aria-hidden
                className="pointer-events-none absolute -top-1 -right-1 flex min-w-4 items-center justify-center rounded-full bg-[var(--color-danger)] px-1 text-[10px] leading-4 font-bold text-[var(--color-on-danger)]"
              >
                {urgent}
              </span>
            ) : null}

            {notificationsOpen && (
              <>
                <button
                  type="button"
                  className="fixed inset-0 z-20"
                  aria-label="Close notifications"
                  onClick={() => setNotificationsOpen(false)}
                />
                <div className="modal-enter absolute top-full right-0 z-30 mt-2 w-[min(20rem,calc(100vw-2rem))] overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-dropdown)]">
                  <p className="border-b border-[var(--color-border-soft)] bg-[var(--color-surface-header)] px-3 py-2 text-[10px] font-bold tracking-[var(--type-tracking-meta)] text-[var(--color-text-muted)] uppercase">
                    Notifications
                  </p>
                  {alertsFailed ? (
                    <div role="alert" className="flex flex-col items-center gap-2 px-3 py-5 text-center text-[12px] text-[var(--color-danger-text)]">
                      <p>Alerts could not be loaded. They are tried again every minute.</p>
                      <button
                        type="button"
                        onClick={() => void alertsQuery.refetch()}
                        className="rounded-md border border-[var(--color-border)] px-2.5 py-1 font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-surface-muted)]"
                      >
                        {alertsQuery.isFetching ? 'Trying…' : 'Try again'}
                      </button>
                    </div>
                  ) : alerts.length === 0 ? (
                    <p className="px-3 py-5 text-center text-[12px] text-[var(--color-text-muted)]">
                      {alertsQuery.isLoading ? 'Loading…' : 'Nothing needs attention right now.'}
                    </p>
                  ) : (
                    <ul className="max-h-80 divide-y divide-[var(--color-border-soft)] overflow-y-auto">
                      {alerts.map((a) => (
                        <li key={a.id}>
                          <Link
                            to={a.to}
                            onClick={() => setNotificationsOpen(false)}
                            className="flex items-start gap-2.5 px-3 py-2.5 text-[12.5px] hover:bg-[var(--color-surface-muted)]"
                          >
                            {a.level === 'info' ? (
                              <Info className="mt-0.5 size-4 shrink-0 text-[var(--color-info-text)]" aria-hidden />
                            ) : (
                              <AlertTriangle
                                className={cn('mt-0.5 size-4 shrink-0', a.level === 'danger' ? 'text-[var(--color-danger-text)]' : 'text-[var(--color-warning-text)]')}
                                aria-hidden
                              />
                            )}
                            <span className="min-w-0 font-medium text-[var(--color-text-primary)]">{a.text}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Date context */}
        <div className="hidden items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 shadow-[var(--shadow-xs)] xl:flex">
          <Calendar className="size-3.5 text-[var(--color-text-faint)]" strokeWidth={2.25} />
          <span className="text-[12px] font-semibold whitespace-nowrap text-[var(--color-text-secondary)] tabular-nums">
            {displayDate}
          </span>
        </div>

        <SyncStatus
          browserOnline={browserOnline}
          apiReachable={apiReachable}
          syncing={syncing}
          pendingCount={pendingCount}
          cached={usingCachedData}
          onClick={() => setSyncOpen(true)}
        />
        <SyncCenterDrawer open={syncOpen} onClose={() => setSyncOpen(false)} />
        <ChangePasswordModal open={passwordOpen} onClose={() => setPasswordOpen(false)} />

        {/* Profile */}
        <DropdownMenu
          open={profileOpen}
          onClose={() => setProfileOpen(false)}
          items={[
            { label: 'Settings', onClick: () => navigate('/settings') },
            { label: 'Change Password', onClick: () => setPasswordOpen(true) },
            {
              label: 'Sign Out',
              onClick: () => {
                void logout().then(() => navigate('/login'))
              },
              destructive: true,
            },
          ]}
          align="right"
        >
          <button
            type="button"
            onClick={() => {
              setProfileOpen((v) => !v)
              setNotificationsOpen(false)
            }}
            className={cn(
              'group flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] py-1 pr-1.5 pl-1 shadow-[var(--shadow-xs)]',
              'transition-[background-color,border-color,box-shadow] duration-[var(--motion-fast)] ease-[var(--ease-hover)]',
              'hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-hover)] hover:shadow-[var(--shadow-sm)]',
            )}
            aria-expanded={profileOpen}
            aria-label="User menu"
          >
            <span className="flex size-[28px] items-center justify-center rounded-[var(--radius-sm)] bg-[image:var(--brand-gradient)] text-[10.5px] font-extrabold text-white">
              {(user?.name ?? 'U')
                .split(/\s+/)
                .slice(0, 2)
                .map((p) => p[0]?.toUpperCase() ?? '')
                .join('')}
            </span>
            <span className="hidden min-w-0 flex-col items-start leading-tight xl:flex">
              <span className="max-w-[120px] truncate text-[11.5px] font-bold text-[var(--color-text-primary)]">
                {user?.name ?? 'User'}
              </span>
              <span className="text-[10px] font-semibold tracking-[0.04em] text-[var(--color-text-faint)] uppercase">
                {user?.role ?? ''}
              </span>
            </span>
            <ChevronDown className="size-3.5 shrink-0 text-[var(--color-text-faint)] transition-transform duration-[var(--motion-base)] ease-[var(--ease-out)] group-hover:translate-y-px motion-reduce:transform-none" />
          </button>
        </DropdownMenu>
      </div>
      </div>
      {tabs}
      </div>
    </header>
  )
}
