import { Package, Printer, Truck, Users } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useWarehouseDistribution } from '../../hooks/queries/useDeliveries'
import { useLoads } from '../../hooks/queries/useLoads'
import { useDrivers } from '../../hooks/queries/useMasterData'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { documentsApi } from '../../api/documents'
import { Button } from '../../components/ui/Button'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { StatCard } from '../../components/ui/StatCard'
import { WorkflowStrip } from '../../components/ui/WorkflowStrip'
import { useCanOpen } from '../../config/useCanOpen'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { EmptyState } from '../../components/ui/EmptyState'
import { useState } from 'react'
import { formatMoney, formatWeightKg } from '../../lib/formatters'
import { apiDeliveryStatusMap, mapApiStatus } from '../../lib/apiStatusMaps'

export function WarehouseDistributionPage() {
  const navigate = useNavigate()
  const [driverId, setDriverId] = useState('')
  const [loadId, setLoadId] = useState('')
  const { run: runDoc, loading: docLoading } = useAsyncAction()

  const { data: groups = [], isLoading } = useWarehouseDistribution({
    driverId: driverId || undefined,
    loadId: loadId || undefined,
  })
  const canOpen = useCanOpen()
  const driversQuery = useDrivers({ page: 1, pageSize: 100 })
  const loadsQuery = useLoads({ page: 1, pageSize: 100 })

  const drivers = driversQuery.data?.data ?? []
  const loads = (loadsQuery.data?.data ?? []).filter((l) =>
    ['ARRIVED', 'UNLOADING', 'READY_FOR_DELIVERY'].includes(l.status),
  )

  const totalDeliveries = groups.reduce((sum, g) => sum + g.deliveries.length, 0)
  const totalParcels = groups.reduce(
    (sum, g) => sum + g.deliveries.reduce((s, d) => s + (d.shipment?.parcels ?? 0), 0),
    0,
  )
  const totalWeight = groups.reduce(
    (sum, g) =>
      sum + g.deliveries.reduce((s, d) => s + Number(d.shipment?.weightKg ?? 0), 0),
    0,
  )

  const printDriverSheet = (dId: string, dName: string) => {
    void runDoc(
      () => documentsApi.driverDeliverySheetPdf(dId, {}, true),
      `Delivery sheet for ${dName} opened for print.`,
    )
  }

  const hasFilters = Boolean(driverId || loadId)

  if (isLoading) {
    return (
      <div className="page-container flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="ui-card h-[88px] animate-pulse bg-[var(--color-surface-muted)]" />
          ))}
        </div>
        <TableSkeleton rows={6} />
      </div>
    )
  }

  return (
    <div className="page-container flex flex-col gap-5">
      <WorkflowStrip
        steps={[
          { key: 'arrive', label: 'Loads arrive', hint: 'Checked in and unloaded', to: canOpen('/lebanon-arrival') ? '/lebanon-arrival' : null },
          { key: 'dist', label: 'Hand to drivers', hint: 'Parcels grouped by driver', count: totalDeliveries, current: true },
          { key: 'deliver', label: 'Deliver and collect', hint: 'Driver takes the payment', to: canOpen('/deliveries') ? '/deliveries' : null },
        ]}
      />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Driver Groups" value={groups.length} icon={Users} accent="delivery" />
        <StatCard label="Total Deliveries" value={totalDeliveries} icon={Truck} accent="delivery" />
        <StatCard label="Total Parcels" value={totalParcels} icon={Package} accent="ops" />
        <StatCard
          label="Total Weight"
          value={`${formatWeightKg(totalWeight.toString())} KG`}
          icon={Package}
          accent="system"
        />
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <FilterSelect
          label="Driver"
          value={driverId || 'all'}
          onChange={(v) => setDriverId(v === 'all' ? '' : v)}
          options={[
            { value: 'all', label: 'All drivers' },
            ...drivers.map((d) => ({ value: d.id, label: d.name })),
          ]}
        />
        <FilterSelect
          label="Load"
          value={loadId || 'all'}
          onChange={(v) => setLoadId(v === 'all' ? '' : v)}
          options={[
            { value: 'all', label: 'All loads' },
            ...loads.map((l) => ({ value: l.id, label: `${l.loadNumber} (${l.method})` })),
          ]}
        />
        {hasFilters && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => { setDriverId(''); setLoadId('') }}
          >
            Clear
          </Button>
        )}
      </div>

      {groups.length === 0 ? (
        <EmptyState
          icon={Truck}
          accent="delivery"
          title="No deliveries ready for distribution"
          message={
            hasFilters
              ? 'No deliveries match the selected filters.'
              : 'Deliveries appear here after their load has arrived and been checked in.'
          }
          action={
            hasFilters ? (
              <Button variant="secondary" size="sm" onClick={() => { setDriverId(''); setLoadId('') }}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map((group) => {
            const groupParcels = group.deliveries.reduce(
              (s, d) => s + (d.shipment?.parcels ?? 0),
              0,
            )
            const groupWeight = group.deliveries.reduce(
              (s, d) => s + Number(d.shipment?.weightKg ?? 0),
              0,
            )

            return (
              <div
                key={group.driverId ?? '__unassigned__'}
                className="ui-card overflow-hidden"
              >
                <div className="flex items-center justify-between gap-4 border-b border-[var(--color-border)] bg-[var(--color-surface-inset)] px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent-bg)] text-[var(--color-accent-text)]">
                      <Truck className="size-4" />
                    </div>
                    <div>
                      <span className="text-[14px] font-bold text-[var(--color-text-primary)]">
                        {group.driverName}
                      </span>
                      {!group.driverId && (
                        <span className="ml-2 rounded-full bg-[var(--color-warning-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-warning-text)]">
                          Unassigned
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="hidden gap-3 text-[12px] text-[var(--color-text-muted)] sm:flex">
                      <span>
                        <strong className="text-[var(--color-text-primary)]">
                          {group.deliveries.length}
                        </strong>{' '}
                        deliveries
                      </span>
                      <span>
                        <strong className="text-[var(--color-text-primary)]">{groupParcels}</strong>{' '}
                        parcels
                      </span>
                      <span>
                        <strong className="text-[var(--color-text-primary)]">
                          {formatWeightKg(groupWeight.toString())}
                        </strong>{' '}
                        KG
                      </span>
                    </div>
                    {group.driverId ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<Printer className="size-3.5" />}
                        disabled={docLoading}
                        onClick={() => printDriverSheet(group.driverId!, group.driverName)}
                      >
                        Print Sheet
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="ui-table w-full min-w-[700px] text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--color-border)]">
                        <th className="px-4 py-2.5">Customer</th>
                        <th className="px-4 py-2.5">Area</th>
                        <th className="px-4 py-2.5">Shipment</th>
                        <th className="col-numeric px-4 py-2.5">Parcels</th>
                        <th className="col-numeric px-4 py-2.5">Weight</th>
                        <th className="col-numeric px-4 py-2.5">Amount Due</th>
                        {!group.driverId && <th className="px-4 py-2.5">Planned Driver</th>}
                        <th className="px-4 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.deliveries.map((d) => {
                        const shipmentId = d.shipment?.id
                        const st = mapApiStatus(apiDeliveryStatusMap, d.deliveryStatus)
                        return (
                          <tr
                            key={d.id}
                            className={shipmentId ? 'is-clickable border-b border-[var(--color-border)] last:border-b-0' : 'border-b border-[var(--color-border)] last:border-b-0'}
                            onClick={() => { if (shipmentId) navigate(`/shipments/${shipmentId}`) }}
                          >
                            <td className="px-4 py-2.5">
                              <span className="font-semibold">{d.customer.code}</span>
                              <span className="ml-1.5 text-[var(--color-text-secondary)]">
                                {d.customer.name}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-[var(--color-text-muted)]">
                              {d.area?.name ?? '—'}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-[12px]">
                              {d.shipment?.shipmentNumber ?? '—'}
                            </td>
                            <td className="col-numeric px-4 py-2.5 tabular-nums">
                              {d.shipment?.parcels ?? '—'}
                            </td>
                            <td className="col-numeric px-4 py-2.5 tabular-nums text-[var(--color-text-muted)]">
                              {d.shipment ? `${formatWeightKg(d.shipment.weightKg)} KG` : '—'}
                            </td>
                            <td className="col-numeric px-4 py-2.5 tabular-nums font-semibold">
                              {formatMoney(d.amountDue, d.currency.code)}
                            </td>
                            {!group.driverId && (
                              <td className="px-4 py-2.5">
                                {d.plannedDriver ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-warning-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-warning-text)]">
                                    {d.plannedDriver.name}
                                  </span>
                                ) : '—'}
                              </td>
                            )}
                            <td className="px-4 py-2.5">
                              <StatusBadge label={st.label} variant={st.variant} />
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
