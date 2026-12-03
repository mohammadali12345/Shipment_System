import { Truck } from 'lucide-react'
import { Anchor, PlaneTakeoff } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../../app/providers/AppProvider'
import { apiErrorMessage } from '../../api/client'
import { Modal } from '../../components/ui/Modal'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useCreateLoad, useLoads } from '../../hooks/queries/useLoads'
import { apiLoadStatusMap, mapApiStatus, mapMethodLabel } from '../../lib/apiStatusMaps'
import { formatWeightKg } from '../../lib/formatters'
import { cn } from '../../lib/cn'

interface AddToLoadModalProps {
  open: boolean
  onClose: () => void
  shipmentIds: string[]
  primaryMethod: 'AIR' | 'SEA' | 'LAND'
  totalWeightKg: string
  onAssign: (loadId: string, loadNumber: string) => void | Promise<void>
  assigning?: boolean
}

export function AddToLoadModal({
  open,
  onClose,
  shipmentIds,
  primaryMethod,
  totalWeightKg,
  onAssign,
  assigning = false,
}: AddToLoadModalProps) {
  const { showToast } = useApp()
  const createLoad = useCreateLoad()

  const [tab, setTab] = useState<'existing' | 'new'>('existing')
  const [selectedLoadId, setSelectedLoadId] = useState<string | null>(null)
  const [newMethod, setNewMethod] = useState<'AIR' | 'SEA' | 'LAND'>(primaryMethod)

  useEffect(() => {
    if (open) {
      setTab('existing')
      setSelectedLoadId(null)
      setNewMethod(primaryMethod)
    }
  }, [open, primaryMethod])

  const loadsQuery = useLoads({
    page: 1,
    pageSize: 50,
    method: primaryMethod,
  })

  const matchingLoads = useMemo(
    () =>
      (loadsQuery.data?.data ?? []).filter(
        (l) => !['ARRIVED', 'UNLOADING', 'READY_FOR_DELIVERY', 'CLOSED'].includes(l.status),
      ),
    [loadsQuery.data],
  )

  const selectedLoad = matchingLoads.find((l) => l.id === selectedLoadId)

  const handleAssign = async () => {
    if (tab === 'existing' && selectedLoad) {
      await onAssign(selectedLoad.id, selectedLoad.loadNumber)
      onClose()
      return
    }
    if (tab === 'new') {
      try {
        const load = await createLoad.mutateAsync({ method: newMethod })
        await onAssign(load.id, load.loadNumber)
        onClose()
      } catch (error) {
        showToast(apiErrorMessage(error, 'Failed to create load.'), 'error')
      }
    }
  }

  const submitting = assigning || createLoad.isPending

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add to Load"
      description={`Assign ${shipmentIds.length} shipment(s) — ${formatWeightKg(totalWeightKg)} KG total.`}
      className="max-w-xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleAssign}
            disabled={(tab === 'existing' && !selectedLoadId) || submitting}
            className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-50"
          >
            {submitting ? 'Assigning…' : 'Assign to Load'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex rounded-[var(--radius-md)] border border-[var(--color-border)] p-0.5">
          {(['existing', 'new'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn(
                'flex-1 rounded-[var(--radius-sm)] py-2 text-[13px] font-semibold',
                tab === t
                  ? 'bg-[var(--color-action)] text-[var(--color-text-inverse)]'
                  : 'text-[var(--color-text-secondary)]',
              )}
            >
              {t === 'existing' ? 'Select Existing' : 'Create New'}
            </button>
          ))}
        </div>

        {tab === 'existing' ? (
          <div className="flex max-h-64 flex-col gap-2 overflow-y-auto">
            {loadsQuery.isLoading ? (
              <p className="text-[13px] text-[var(--color-text-muted)]">Loading loads…</p>
            ) : matchingLoads.length === 0 ? (
              <p className="text-[13px] text-[var(--color-text-muted)]">
                No active {mapMethodLabel(primaryMethod).toLowerCase()} loads available.
              </p>
            ) : (
              matchingLoads.map((load) => {
                const st = mapApiStatus(apiLoadStatusMap, load.status)
                const Icon = load.method === 'AIR' ? PlaneTakeoff : Anchor
                const shipmentCount = load._count?.shipments ?? 0
                return (
                  <button
                    key={load.id}
                    type="button"
                    onClick={() => setSelectedLoadId(load.id)}
                    className={cn(
                      'flex flex-col gap-2 rounded-[var(--radius-md)] border p-3 text-left transition-colors',
                      selectedLoadId === load.id
                        ? 'border-[var(--color-brand-link)] bg-[var(--color-info-bg)]'
                        : 'border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]',
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Icon className="size-4" />
                        <span className="font-bold text-[var(--color-text-primary)]">
                          {load.loadNumber}
                        </span>
                      </div>
                      <StatusBadge label={st.label} variant={st.variant} />
                    </div>
                    <div className="flex justify-between text-[12px] text-[var(--color-text-muted)]">
                      <span>{shipmentCount} shipment{shipmentCount === 1 ? '' : 's'}</span>
                      <span>{mapMethodLabel(load.method)}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--color-surface-muted)]">
                      <div
                        className="h-full bg-[var(--color-brand-link)]"
                        style={{ width: `${Math.min(shipmentCount * 10, 100)}%` }}
                      />
                    </div>
                  </button>
                )
              })
            )}
          </div>
        ) : (
          <div className="flex gap-2">
            {(['AIR', 'SEA', 'LAND'] as const).map((m) => {
              const Icon = m === 'AIR' ? PlaneTakeoff : m === 'LAND' ? Truck : Anchor
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setNewMethod(m)}
                  className={cn(
                    'flex flex-1 items-center justify-center gap-2 rounded-[var(--radius-md)] border py-3 text-[13px] font-semibold',
                    newMethod === m
                      ? 'border-[var(--color-action)] bg-[var(--color-action)] text-[var(--color-text-inverse)]'
                      : 'border-[var(--color-border)]',
                  )}
                >
                  <Icon className="size-4" />
                  New {mapMethodLabel(m)} Load
                </button>
              )
            })}
          </div>
        )}
      </div>
    </Modal>
  )
}
