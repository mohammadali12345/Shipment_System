import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { opsApi } from '../../api/operationsFlow'
import { useAuth } from '../../app/providers/AuthProvider'
import { inputClassName } from '../ui/FormField'
import { apiErrorMessage } from '../../api/client'
import { useApp } from '../../app/providers/AppProvider'
import { Modal } from '../../components/ui/Modal'
import { useAssignDriver, usePlanDriver, usePlanShipmentDriver } from '../../hooks/queries/useDeliveries'
import { isRuleCancelled, useCustomerRuleGuard } from '../customers/useCustomerRuleGuard'
import { useAllDrivers } from '../../hooks/queries/usePickerOptions'
import { useAreas } from '../../hooks/queries/useMasterData'
import { cn } from '../../lib/cn'

interface AssignDriverModalProps {
  open: boolean
  onClose: () => void
  deliveryIds: string[]
  /** Plan mode only: shipments whose load has not arrived yet (no delivery exists). Used instead of deliveryIds. */
  shipmentIds?: string[]
  suggestedAreaId?: string
  onAssigned?: (driverId: string) => void
  /** 'plan' = pre-assign driver without status change (load not yet ready). Default: 'assign'. */
  mode?: 'assign' | 'plan'
  /** Scenario 8: the driver planned before arrival is preselected (and marked) when the delivery is assigned. */
  plannedDriverId?: string | null
}

export function AssignDriverModal({
  open,
  onClose,
  deliveryIds,
  shipmentIds,
  suggestedAreaId,
  onAssigned,
  mode = 'assign',
  plannedDriverId,
}: AssignDriverModalProps) {
  const { showToast } = useApp()
  const assignDriver = useAssignDriver()
  const planDeliveryDriver = usePlanDriver()
  const planShipmentDriver = usePlanShipmentDriver()
  const forShipments = mode === 'plan' && (shipmentIds?.length ?? 0) > 0
  const planDriver = forShipments ? planShipmentDriver : planDeliveryDriver
  const isPlan = mode === 'plan'
  const count = forShipments ? shipmentIds!.length : deliveryIds.length
  const { run: runGuarded, dialog: ruleDialog } = useCustomerRuleGuard()
  const { data: areas = [] } = useAreas()
  const { data: allDrivers = [], isLoading } = useAllDrivers({ status: 'ACTIVE' })
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null)
  const [driverSearch, setDriverSearch] = useState('')
  const [reason, setReason] = useState('')
  const [plannedDate, setPlannedDate] = useState('')
  const { can } = useAuth()
  // Suggestions (assist only): service area, deliveries already in the same area, workload. Staff always choose.
  const recs = useQuery({
    queryKey: ['driver-recommendations', forShipments, [...(forShipments ? shipmentIds! : deliveryIds)].sort()],
    queryFn: () => (forShipments ? opsApi.recommendDrivers([], shipmentIds) : opsApi.recommendDrivers(deliveryIds)),
    enabled: open && count > 0 && can('deliveries:assign'),
    staleTime: 30_000,
  })
  const recFor = useMemo(() => new Map((recs.data?.drivers ?? []).map((r, i) => [r.driver.id, { ...r, rank: i }])), [recs.data])

  useEffect(() => {
    if (!open) { setSelectedDriverId(null); setDriverSearch(''); setReason(''); setPlannedDate('') }
    else if (plannedDriverId) setSelectedDriverId(plannedDriverId)
  }, [open, plannedDriverId])

  const areaName = suggestedAreaId
    ? areas.find((a) => a.id === suggestedAreaId)?.name
    : undefined

  const suggested = useMemo(() => {
    const q = driverSearch.trim().toLowerCase()
    const active = q
      ? allDrivers.filter((d) => [d.name, d.code, d.phone, ...(d.areas ?? []).map(({ area }) => area.name)].some((v) => v?.toLowerCase().includes(q)))
      : allDrivers
    if (plannedDriverId) {
      const planned = active.find((d) => d.id === plannedDriverId)
      if (planned) return [planned, ...active.filter((d) => d.id !== plannedDriverId)]
    }
    if (recFor.size) return [...active].sort((a, b) => (recFor.get(a.id)?.rank ?? 9999) - (recFor.get(b.id)?.rank ?? 9999))
    if (!suggestedAreaId) return active
    const servesArea = (driver: (typeof active)[number]) =>
      driver.areas?.some(({ area }) => area.id === suggestedAreaId) ?? false
    return [
      ...active.filter(servesArea),
      ...active.filter((d) => !servesArea(d)),
    ]
  }, [allDrivers, suggestedAreaId, driverSearch, plannedDriverId, recFor])

  const handleAssign = async () => {
    if (!selectedDriverId || count === 0) return
    try {
      if (forShipments) {
        await planShipmentDriver.mutateAsync({ shipmentIds: shipmentIds!, driverId: selectedDriverId, ...(plannedDate ? { plannedDeliveryDate: plannedDate } : {}), reason: reason.trim() || undefined })
      } else if (isPlan) {
        await planDeliveryDriver.mutateAsync({ deliveryIds, driverId: selectedDriverId, ...(plannedDate ? { plannedDeliveryDate: plannedDate } : {}), reason: reason.trim() || undefined })
      } else {
        await runGuarded((overrideReason) =>
          assignDriver.mutateAsync({ deliveryIds, driverId: selectedDriverId, overrideReason, reason: reason.trim() || undefined }),
        )
      }
      onAssigned?.(selectedDriverId)
      onClose()
      setSelectedDriverId(null)
    } catch (error) {
      if (isRuleCancelled(error)) return
      showToast(apiErrorMessage(error, isPlan ? 'Failed to plan driver.' : 'Failed to assign driver.'), 'error')
    }
  }

  return (
    <>
    {ruleDialog}
    <Modal
      open={open}
      onClose={onClose}
      title={isPlan ? 'Plan Driver (Pre-assign)' : 'Assign Driver'}
      description={
        isPlan
          ? forShipments
            ? `Plan a driver for ${count} shipment(s) before the load arrives. Nothing is assigned or started: the driver can be given the delivery only once the load is Ready for Delivery.`
            : `Pre-assign a driver to ${count} delivery(s). The load is not yet ready — status stays Ready until dispatch.`
          : areaName
            ? `Assign ${deliveryIds.length} shipment(s). Suggested for area: ${areaName}`
            : `Assign ${deliveryIds.length} shipment(s) to a driver.`
      }
      className="max-w-lg"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={assignDriver.isPending || planDriver.isPending}
            className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!selectedDriverId || assignDriver.isPending || planDriver.isPending}
            onClick={handleAssign}
            className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-50"
          >
            {(assignDriver.isPending || planDriver.isPending) ? (isPlan ? 'Planning…' : 'Assigning…') : (isPlan ? 'Plan Driver' : 'Assign Driver')}
          </button>
        </>
      }
    >
      <input
        type="search"
        autoFocus
        value={driverSearch}
        onChange={(e) => setDriverSearch(e.target.value)}
        placeholder="Search driver name, phone or area…"
        aria-label="Search drivers"
        className="mb-2 h-[var(--control-height)] w-full rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-[13px] focus:border-[var(--color-brand-primary)] focus:shadow-[var(--shadow-focus)] focus:outline-none"
      />
      <div className="flex max-h-64 flex-col gap-2 overflow-y-auto" role="radiogroup" aria-label="Drivers">
        {isLoading ? (
          <p className="text-[13px] text-[var(--color-text-muted)]">Loading drivers…</p>
        ) : suggested.length === 0 ? (
          <p className="text-[13px] text-[var(--color-text-muted)]">{driverSearch ? `No active driver matches “${driverSearch}”.` : 'No active drivers available.'}</p>
        ) : (
          suggested.map((driver, i) => {
            const areaLabels = driver.areas?.map(({ area }) => area.name).join(', ') ?? '—'
            return (
              <button
                key={driver.id}
                type="button"
                role="radio"
                aria-checked={selectedDriverId === driver.id}
                onClick={() => setSelectedDriverId(driver.id)}
                disabled={assignDriver.isPending}
                className={cn(
                  'flex flex-col gap-0.5 rounded-[var(--radius-md)] border p-3 text-left disabled:opacity-50',
                  selectedDriverId === driver.id
                    ? 'border-[var(--color-brand-link)] bg-[var(--color-info-bg)]'
                    : 'border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]',
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-[var(--color-text-primary)]">
                    {driver.name}
                  </span>
                  {driver.id === plannedDriverId ? (
                    <span className="rounded-[var(--radius-sm)] bg-[var(--color-info-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--color-info-text)]">
                      Planned
                    </span>
                  ) : i === 0 && (suggestedAreaId || (recFor.get(driver.id)?.score ?? 0) > 0) && !plannedDriverId && (
                    <span className="rounded-[var(--radius-sm)] bg-[var(--color-success-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--color-success-text)]">
                      Suggested
                    </span>
                  )}
                </div>
                <span className="text-[12px] text-[var(--color-text-muted)]">
                  {driver.phone} · {areaLabels}
                </span>
                {recFor.get(driver.id) ? (
                  <span className="text-[11px] text-[var(--color-text-muted)]">{recFor.get(driver.id)!.reasons.join(' · ')}</span>
                ) : null}
              </button>
            )
          })
        )}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {isPlan ? (
          <label className="flex flex-col gap-1 text-[13px]">Planned delivery day
            <input type="date" className={inputClassName} value={plannedDate} onChange={(e) => setPlannedDate(e.target.value)} />
          </label>
        ) : null}
        <label className={cn('flex flex-col gap-1 text-[13px]', isPlan ? '' : 'sm:col-span-2')}>Reason {isPlan ? '(optional)' : '(needed when changing a driver)'}
          <input className={inputClassName} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="e.g. driver sick, closer route" />
        </label>
      </div>
      <p className="mt-2 text-[11px] text-[var(--color-text-muted)]">Suggestions only help: they use the driver's service areas, deliveries already in the same area and open workload.</p>
    </Modal>
    </>
  )
}
