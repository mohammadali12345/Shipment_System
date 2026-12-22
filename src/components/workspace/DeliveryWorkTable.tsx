import { CustomerText } from '../shared/CustomerText'
import { customerLabel } from '../../lib/customerLabel'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import type { ApiDeliveryListItem } from '../../api/types'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { useRecordCollection } from '../../hooks/queries/useCollections'
import { useDeliveries, useUpdateDeliveryStatus } from '../../hooks/queries/useDeliveries'
import { DeliverySteps } from '../../pages/Depot/DeliverySteps'
import { DeliveryExceptionModal, type DeliveryExceptionStatus } from '../../pages/Deliveries/DeliveryExceptionModal'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { apiDeliveryStatusMap, mapApiStatus } from '../../lib/apiStatusMaps'
import { cn } from '../../lib/cn'
import { collectionAmounts } from '../../lib/collectionAmounts'
import { formatMoney, formatWeight } from '../../lib/formatters'
import { AssignDriverModal } from '../shared/AssignDriverModal'
import { RecordCollectionModal } from '../shared/RecordCollectionModal'
import { BulkActionBar } from '../ui/BulkActionBar'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { Pagination } from '../ui/Pagination'
import { TableSkeleton } from '../ui/Skeleton'
import { StatusBadge } from '../ui/StatusBadge'

const PAGE_SIZE = 20
const LOAD_READY = new Set(['READY_FOR_DELIVERY', 'CLOSED'])
const ASSIGNABLE = new Set(['READY', 'ASSIGNED', 'FAILED', 'DELAYED', 'RESCHEDULED'])

/**
 * Deliveries to work on, in place: select several and give them to a driver (the planned driver is preselected), or
 * collect at the door. Used by the Lebanon workspace queues and by the Load workspace. Every action goes through the
 * existing endpoints and modals (release rule, office payments, overpayment confirmation, driver scoping).
 */
export function DeliveryWorkTable({ queue, loadId, search = '', emptyText, onChanged }: {
  queue?: string
  loadId?: string
  search?: string
  emptyText?: string
  onChanged?: () => void
}) {
  const { can } = useAuth()
  const { showToast } = useApp()
  const [page, setPage] = useState(1)
  // Lebanon exceptions handled in place (same actions and server rules as the deliveries board).
  const updateStatus = useUpdateDeliveryStatus()
  const [exception, setException] = useState<{ delivery: ApiDeliveryListItem; status: DeliveryExceptionStatus } | null>(null)
  const [exceptionError, setExceptionError] = useState<string | null>(null)
  const setStatus = async (d: ApiDeliveryListItem, status: 'READY' | DeliveryExceptionStatus, input: { reason?: string; rescheduledFor?: string } = {}) => {
    try {
      await updateStatus.mutateAsync({ deliveryId: d.id, input: { status, ...(status === 'READY' ? {} : { reason: input.reason, rescheduledFor: input.rescheduledFor }) } })
      showToast(status === 'READY' ? 'Back to ready: assign a driver again.' : status === 'RESCHEDULED' ? 'Delivery moved to the new day.' : status === 'CANCELLED' ? 'Delivery cancelled. No money was changed.' : status === 'RETURNED' ? 'Delivery marked as returned. No money was changed.' : 'Delivery updated.', 'success')
      setException(null)
      onChanged?.()
      void query.refetch()
    } catch (error) {
      const message = apiErrorMessage(error, 'The delivery could not be updated.')
      if (status === 'READY') showToast(message, 'error')
      else setExceptionError(message)
    }
  }
  useEffect(() => { setPage(1) }, [queue, loadId, search])
  const debounced = useDebouncedValue(search, 250)
  const query = useDeliveries({ queue, loadId, search: debounced || undefined, page, pageSize: PAGE_SIZE })
  const rows = useMemo(() => query.data?.data ?? [], [query.data])
  const canAssign = can('deliveries:assign')
  const canCollect = can('collections:write')

  // A driver can be given a delivery only once its load is Ready for Delivery (same rule as the server).
  const assignable = (d: ApiDeliveryListItem) => ASSIGNABLE.has(d.deliveryStatus) && (!d.load || LOAD_READY.has(d.load.status))
  const whyNot = (d: ApiDeliveryListItem) =>
    !ASSIGNABLE.has(d.deliveryStatus) ? `A ${d.deliveryStatus.toLowerCase().replace(/_/g, ' ')} delivery cannot be given to a driver.` : 'The load is not Ready for Delivery yet.'
  const [ids, setIds] = useState<Set<string>>(new Set())
  useEffect(() => { setIds((prev) => new Set([...prev].filter((id) => rows.some((r) => r.id === id && assignable(r))))) }, [rows]) // eslint-disable-line react-hooks/exhaustive-deps
  const selected = rows.filter((r) => ids.has(r.id))
  const eligible = rows.filter(assignable)
  const allChecked = eligible.length > 0 && eligible.every((r) => ids.has(r.id))
  const [assignFor, setAssignFor] = useState<ApiDeliveryListItem[] | null>(null)
  const plannedFor = (list: ApiDeliveryListItem[]) => {
    const planned = [...new Set(list.map((d) => d.plannedDriverId ?? d.plannedDriver?.id ?? ''))]
    return planned.length === 1 && planned[0] ? planned[0] : undefined
  }
  const areaFor = (list: ApiDeliveryListItem[]) => {
    const areas = [...new Set(list.map((d) => d.areaId).filter(Boolean))]
    return areas.length === 1 ? (areas[0] as string) : undefined
  }

  const recordCollection = useRecordCollection()
  const [collectFor, setCollectFor] = useState<ApiDeliveryListItem | null>(null)

  if (query.isLoading) return <div className="p-4"><TableSkeleton rows={6} cols={7} /></div>
  if (query.isError) return <p role="alert" className="p-6 text-[13px] text-[var(--color-danger-text)]">{apiErrorMessage(query.error, 'This list could not be loaded.')}</p>
  if (rows.length === 0) return <div className="p-6"><EmptyState title={search ? 'No matches' : 'All done here'} message={search ? `Nothing matches “${search}”.` : emptyText ?? 'Nothing waiting here.'} /></div>

  return (
    <div>
      {canAssign ? (
        <div className="px-4 pt-3">
          <BulkActionBar count={ids.size} label={ids.size === 1 ? 'delivery selected' : 'deliveries selected'} onClear={() => setIds(new Set())}>
            <Button size="sm" onClick={() => setAssignFor(selected)}>Assign driver</Button>
          </BulkActionBar>
        </div>
      ) : null}
      <div className="overflow-x-auto">
        <table className="ui-table min-w-[820px]">
          <thead>
            <tr>
              {canAssign ? <th className="w-10"><input type="checkbox" aria-label="Select all deliveries that can be assigned" checked={allChecked} disabled={eligible.length === 0} onChange={() => setIds(allChecked ? new Set() : new Set(eligible.map((r) => r.id)))} /></th> : null}
              <th>Customer</th><th>Shipment</th><th>Cartons</th><th>Area</th><th>Driver</th><th>Status</th><th className="text-right">To collect</th><th className="text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const st = mapApiStatus(apiDeliveryStatusMap, d.deliveryStatus)
              const ok = assignable(d)
              // What the office wants collected now (goods money included when it asked for it).
              const { toCollect: atDoor, limit } = collectionAmounts(d)
              const owes = Number(atDoor) > 0
              const code = d.currency.code
              return (
                <tr key={d.id} className={cn(ids.has(d.id) && 'bg-[var(--color-info-bg)]')}>
                  {canAssign ? (
                    <td><input type="checkbox" aria-label={`Select ${d.shipment?.shipmentNumber ?? d.deliveryNumber}`} checked={ids.has(d.id)} disabled={!ok} title={ok ? undefined : whyNot(d)} onChange={() => setIds((p) => { const n = new Set(p); if (n.has(d.id)) n.delete(d.id); else n.add(d.id); return n })} /></td>
                  ) : null}
                  <td>{d.customer ? <Link to={`/customers/${d.customer.id}?tab=deliveries`} className="hover:underline"><CustomerText customer={d.customer} /></Link> : '—'}</td>
                  <td className="cell-primary whitespace-nowrap">
                    {d.shipment ? <Link to={`/shipments/${d.shipment.id}`} className="font-semibold text-[var(--color-brand-link)] hover:underline">{d.shipment.shipmentNumber}</Link> : d.deliveryNumber}
                    {d.load ? <span className="block text-[11.5px] text-[var(--color-text-muted)]">{d.load.loadNumber}</span> : null}
                  </td>
                  <td className="whitespace-nowrap tabular-nums">{d.shipment?.parcels ?? '—'}<span className="block text-[11.5px] text-[var(--color-text-muted)]">{formatWeight(d.shipment?.weightKg)}</span></td>
                  <td>{d.area?.name ?? '—'}</td>
                  <td>
                    {d.driver?.name ?? (d.plannedDriver ? <span>{d.plannedDriver.name} <span className="text-[var(--color-text-muted)]">(planned)</span></span> : <span className="text-[var(--color-text-muted)]">None</span>)}
                  </td>
                  <td>
                    <StatusBadge label={st.label} variant={st.variant} />
                    {d.exceptionReason || d.failureReason ? <span className="mt-0.5 block max-w-[200px] truncate text-[11.5px] text-[var(--color-text-muted)]" title={d.exceptionReason ?? d.failureReason ?? ''}>{d.exceptionReason ?? d.failureReason}</span> : null}
                  </td>
                  <td className="text-right tabular-nums">
                    {formatMoney(atDoor, code)}
                    {Number(d.officeCredit ?? 0) > 0 ? <span className="block text-[11px] text-[var(--color-text-muted)]">{formatMoney(d.officeCredit, code)} paid at office</span> : null}
                    {Number(d.depositCredit ?? 0) > 0 ? <span className="block text-[11px] text-[var(--color-text-muted)]">{formatMoney(d.depositCredit, code)} from deposit</span> : null}
                  </td>
                  <td className="text-right">
                    <div className="ml-auto flex max-w-[330px] flex-wrap justify-end gap-1.5">
                      <DeliverySteps delivery={d} customer={customerLabel(d.customer, 'Customer')} toCollect={owes ? formatMoney(atDoor, code) : null} onChanged={() => { void query.refetch(); onChanged?.() }} />
                      {canAssign && ok && !d.driver ? <Button size="sm" variant="secondary" onClick={() => setAssignFor([d])}>{d.plannedDriver ? `Assign ${d.plannedDriver.name.split(' ')[0]}` : 'Assign'}</Button> : null}
                      {canCollect && Number(limit) > 0 && !['CANCELLED', 'RETURNED'].includes(d.deliveryStatus) ? <Button size="sm" variant="secondary" onClick={() => setCollectFor(d)}>Collect</Button> : null}
                      {canAssign && ['FAILED', 'DELAYED', 'RESCHEDULED', 'RETURNED'].includes(d.deliveryStatus) ? (
                        <Button size="sm" variant="secondary" disabled={updateStatus.isPending} onClick={() => void setStatus(d, 'READY')}>Back to ready</Button>
                      ) : null}
                      {canAssign && ['FAILED', 'DELAYED'].includes(d.deliveryStatus) ? (
                        <Button size="sm" variant="secondary" onClick={() => { setExceptionError(null); setException({ delivery: d, status: 'RESCHEDULED' }) }}>Reschedule</Button>
                      ) : null}
                      {canAssign && ['FAILED', 'DELAYED'].includes(d.deliveryStatus) ? (
                        <Button size="sm" variant="ghost" onClick={() => { setExceptionError(null); setException({ delivery: d, status: 'RETURNED' }) }}>Returned</Button>
                      ) : null}
                      {canAssign && ['FAILED', 'DELAYED', 'RESCHEDULED', 'RETURNED'].includes(d.deliveryStatus) ? (
                        <Button size="sm" variant="ghost" onClick={() => { setExceptionError(null); setException({ delivery: d, status: 'CANCELLED' }) }}>Cancel</Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-3">
        <Pagination page={page} totalPages={query.data?.pagination.totalPages ?? 1} totalItems={query.data?.pagination.total ?? 0} pageSize={PAGE_SIZE} onPageChange={setPage} />
      </div>

      <DeliveryExceptionModal
        status={exception?.status ?? null}
        subject={exception ? `${customerLabel(exception.delivery.customer, 'Customer')} · ${exception.delivery.shipment?.shipmentNumber ?? ''}` : undefined}
        busy={updateStatus.isPending}
        error={exceptionError}
        onClose={() => setException(null)}
        onSubmit={({ reason, rescheduledFor }) => { if (exception) void setStatus(exception.delivery, exception.status, { reason, rescheduledFor }) }}
      />

      <AssignDriverModal
        open={assignFor !== null}
        onClose={() => setAssignFor(null)}
        deliveryIds={(assignFor ?? []).map((d) => d.id)}
        suggestedAreaId={areaFor(assignFor ?? [])}
        plannedDriverId={plannedFor(assignFor ?? [])}
        onAssigned={() => { showToast('Driver assigned.', 'success'); setIds(new Set()); void query.refetch(); onChanged?.() }}
      />
      <RecordCollectionModal
        open={collectFor !== null}
        onClose={() => setCollectFor(null)}
        delivery={collectFor}
        customerName={customerLabel(collectFor?.customer, '')}
        shipmentNumber={collectFor?.shipment?.shipmentNumber}
        submitting={recordCollection.isPending}
        onSubmit={async (amount, paymentMethod, notes, cashboxAccountId, confirmAdvance) => {
          if (!collectFor) return
          try {
            await recordCollection.mutateAsync({ deliveryId: collectFor.id, amount, paymentMethod: paymentMethod ?? 'Cash', notes: notes || undefined, cashboxAccountId, confirmAdvance })
            showToast(`Payment of ${formatMoney(amount, collectFor.currency.code)} recorded.`, 'success')
            setCollectFor(null)
            void query.refetch()
            onChanged?.()
          } catch (error) {
            showToast(apiErrorMessage(error, 'Could not save the payment.'), 'error')
            throw error
          }
        }}
      />
    </div>
  )
}
