import { CloudOff, CloudUpload, RefreshCw, TriangleAlert, Wifi } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'

interface SyncStatusProps {
  browserOnline: boolean
  apiReachable: boolean
  syncing?: boolean
  pendingCount?: number
  cached?: boolean
  className?: string
  onClick?: () => void
}

type SyncTone = 'online' | 'syncing' | 'pending' | 'offline'

const toneStyles: Record<SyncTone, string> = {
  online:
    'border-[var(--color-success-border)] bg-[var(--color-success-bg)] text-[var(--color-success-text)]',
  syncing:
    'border-[var(--accent-transport-border)] bg-[var(--accent-transport-bg)] text-[var(--accent-transport-fg)]',
  pending:
    'border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]',
  offline:
    'border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]',
}

const toneIcon: Record<SyncTone, LucideIcon> = {
  online: Wifi,
  syncing: RefreshCw,
  pending: CloudUpload,
  offline: CloudOff,
}

/**
 * Connectivity pill. Calm when online, animated while syncing, and immediately
 * legible when offline or when work is queued.
 */
export function SyncStatus({
  browserOnline,
  apiReachable,
  syncing,
  pendingCount = 0,
  cached,
  className,
  onClick,
}: SyncStatusProps) {
  let tone: SyncTone = 'online'
  let label = 'Online'

  // Queued work is the actionable signal — keep "Pending Sync" in the accessible
  // name even while connectivity is degraded or a sync pass is in flight.
  if (pendingCount > 0) {
    tone = syncing ? 'syncing' : 'pending'
    label = `Pending Sync: ${pendingCount}`
  } else if (!browserOnline) {
    tone = 'offline'
    label = 'Offline'
  } else if (!apiReachable) {
    tone = 'offline'
    label = 'Cannot reach server'
  } else if (syncing) {
    tone = 'syncing'
    label = 'Syncing…'
  }

  const Icon = tone === 'offline' && !browserOnline ? CloudOff : toneIcon[tone]
  const AlertIcon = tone === 'offline' && browserOnline ? TriangleAlert : null
  const title = cached ? `${label} — showing cached data; balances may be stale.` : label

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group inline-flex h-[30px] items-center gap-1.5 rounded-[var(--radius-pill)] border px-2.5',
        'transition-[background-color,border-color,box-shadow,transform] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
        toneStyles[tone],
        tone !== 'online' && 'shadow-[var(--shadow-xs)]',
        onClick &&
          'cursor-pointer hover:-translate-y-px hover:shadow-[var(--shadow-sm)] active:translate-y-0 motion-reduce:hover:translate-y-0',
        className,
      )}
      title={title}
    >
      {AlertIcon ? (
        <AlertIcon className="size-3.5 shrink-0" strokeWidth={2.25} aria-hidden />
      ) : (
        <Icon
          className={cn(
            'size-3.5 shrink-0',
            syncing && 'sync-spin',
            tone === 'pending' && 'soft-pulse',
          )}
          strokeWidth={2.25}
          aria-hidden
        />
      )}
      <span className="text-[11px] font-semibold whitespace-nowrap">
        {label}
        {cached && tone === 'online' ? ' · Cached' : ''}
      </span>
      {/* Online stays calm: a static indicator, no continuous animation. */}
      {tone === 'online' && (
        <span className="status-dot bg-[var(--color-success-dot)]" aria-hidden />
      )}
    </button>
  )
}
