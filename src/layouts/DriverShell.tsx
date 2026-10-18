import { useState } from 'react'
import { Outlet, useNavigate } from 'react-router-dom'
import { Anchor, KeyRound, LogOut } from 'lucide-react'
import { ChangePasswordModal } from '../components/auth/ChangePasswordModal'
import { useAuth } from '../app/providers/AuthProvider'
import { useOffline } from '../app/providers/OfflineProvider'
import { SyncStatus } from '../components/ui/SyncStatus'
import { ThemeSwitcher } from '../components/theme/ThemeSwitcher'
import { cn } from '../lib/cn'

/**
 * The driver's whole app: one job list. No sidebar, no search, no office page titles.
 * A slim top bar says who is signed in, shows the connection, and signs out.
 */
export function DriverShell() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const { browserOnline, apiReachable, syncing, pendingCount, usingCachedData } = useOffline()
  const [confirmOut, setConfirmOut] = useState(false)
  const [passwordOpen, setPasswordOpen] = useState(false)
  const first = (user?.name ?? '').split(/\s+/)[0] || 'Driver'

  return (
    <div className="app-canvas flex min-h-screen flex-col" data-testid="driver-shell">
      <header
        className={cn(
          'sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-2.5',
          'bg-[var(--color-surface-glass)] shadow-[var(--shadow-header)] backdrop-blur-xl',
        )}
        style={{ paddingTop: 'max(0.625rem, env(safe-area-inset-top))' }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[linear-gradient(145deg,#38bdf8_0%,#0ea5e9_55%,#0284c7_100%)]">
            <Anchor className="size-[19px] text-[var(--navy-900)]" strokeWidth={2.5} aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15px] leading-tight font-bold text-[var(--color-text-primary)]">Hello, {first}</p>
            <p className="text-[11px] font-semibold tracking-wide text-[var(--color-text-faint)] uppercase">My deliveries</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <SyncStatus
            browserOnline={browserOnline}
            apiReachable={apiReachable}
            syncing={syncing}
            pendingCount={pendingCount}
            cached={usingCachedData}
          />
          <ThemeSwitcher />
          <button
            type="button"
            onClick={() => setPasswordOpen(true)}
            aria-label="Change my password"
            className="inline-flex h-10 min-w-10 items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-[var(--color-text-secondary)]"
          >
            <KeyRound className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => (confirmOut ? void logout().then(() => navigate('/login')) : setConfirmOut(true))}
            onBlur={() => setConfirmOut(false)}
            aria-label={confirmOut ? 'Tap again to sign out' : 'Sign out'}
            className={cn(
              'inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-[var(--radius-md)] border px-2.5 text-[12px] font-bold transition-colors',
              confirmOut
                ? 'border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]'
                : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)]',
            )}
          >
            <LogOut className="size-4" aria-hidden />
            {confirmOut ? 'Sign out?' : null}
          </button>
        </div>
      </header>
      <ChangePasswordModal open={passwordOpen} onClose={() => setPasswordOpen(false)} />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-4" style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}>
        <Outlet />
      </main>
    </div>
  )
}
