import { CloudOff, RefreshCw } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { IconChip } from '../ui/IconChip'
import { StatusBadge, type StatusBadgeVariant } from '../ui/StatusBadge'
import { useOffline } from '../../app/providers/OfflineProvider'
import { operationLabel } from '../../offline/actionRegistry'
import { discardQueueItem, retryQueueItem } from '../../offline/syncEngine'
import { useAuth } from '../../app/providers/AuthProvider'
import { cardAccentVars } from '../../lib/accents'
import { formatDateTime } from '../../lib/formatters'

interface SyncCenterDrawerProps {
  open: boolean
  onClose: () => void
}

const QUEUE_STATUS_VARIANT: Record<string, StatusBadgeVariant> = {
  PENDING: 'warning',
  SYNCING: 'info',
  FAILED: 'danger',
  CONFLICT: 'danger',
}

export function SyncCenterDrawer({ open, onClose }: SyncCenterDrawerProps) {
  const { queueItems, refreshQueue, triggerSync, pendingCount } = useOffline()
  const { user } = useAuth()
  const canManage = user?.role === 'OWNER' || user?.role === 'ADMIN'

  if (!canManage) return null

  const active = queueItems.filter((i) => i.status !== 'SYNCED' && i.status !== 'CANCELLED')

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Sync Center"
      description="Offline mutation queue"
      className="max-w-lg"
      footer={
        <Button variant="secondary" onClick={() => void triggerSync()}>
          Sync now
        </Button>
      }
    >
      <div className="flex flex-col gap-4 text-[13px]">
        <div
          className="ui-inset flex items-center justify-between gap-3 p-3"
          style={cardAccentVars('system')}
        >
          <div className="flex items-center gap-2.5">
            <IconChip icon={RefreshCw} family="system" size="md" motion="none" />
            <div>
              <p className="metric-label">Pending sync</p>
              <p className="mt-0.5 text-[18px] font-bold tabular-nums tracking-tight">{pendingCount}</p>
            </div>
          </div>
        </div>

        {active.length === 0 ? (
          <EmptyState
            icon={CloudOff}
            accent="system"
            title="Queue is clear"
            message="No pending or failed offline mutations."
            className="py-8"
          />
        ) : (
          <ul className="max-h-56 space-y-2 overflow-y-auto">
            {active.map((item) => (
              <li
                key={item.id}
                className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-[var(--color-text-primary)]">
                    {operationLabel(item.operation)}
                  </p>
                  <StatusBadge
                    label={item.status}
                    variant={QUEUE_STATUS_VARIANT[item.status] ?? 'neutral'}
                  />
                </div>
                <p className="mt-1 text-[12px] text-[var(--color-text-muted)]">
                  {formatDateTime(item.createdAt)} · retries {item.retryCount}
                </p>
                {item.lastError && (
                  <p className="mt-2 rounded-[var(--radius-sm)] bg-[var(--color-danger-bg)] px-2 py-1.5 text-[12px] text-[var(--color-danger-text)]">
                    {item.lastError}
                  </p>
                )}
                <div className="mt-2.5 flex gap-2">
                  {(item.status === 'FAILED' || item.status === 'CONFLICT') && (
                    <Button
                      variant="secondary"
                      className="!h-7 !px-2.5 !text-[12px]"
                      onClick={() => void retryQueueItem(item.id).then(refreshQueue)}
                    >
                      Retry
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    className="!h-7 !px-2.5 !text-[12px]"
                    onClick={() => void discardQueueItem(item.id).then(refreshQueue)}
                  >
                    Discard
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}
