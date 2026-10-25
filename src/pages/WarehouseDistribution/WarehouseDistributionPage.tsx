import { useState } from 'react'
import { useWarehouseDistribution } from '../../hooks/queries/useDeliveries'
import { useLoads } from '../../hooks/queries/useLoads'
import { useDrivers } from '../../hooks/queries/useMasterData'
import { formatMoney, formatWeightKg } from '../../lib/formatters'
import { inputClassName } from '../../components/ui/FormField'

export function WarehouseDistributionPage() {
  const [driverId, setDriverId] = useState('')
  const [loadId, setLoadId] = useState('')

  const { data: groups = [], isLoading } = useWarehouseDistribution({ driverId: driverId || undefined, loadId: loadId || undefined })
  const driversQuery = useDrivers({ page: 1, pageSize: 100 })
  const loadsQuery = useLoads({ page: 1, pageSize: 100 })

  const drivers = driversQuery.data?.data ?? []
  const loads = (loadsQuery.data?.data ?? []).filter((l) => ['ARRIVED', 'UNLOADING', 'READY_FOR_DELIVERY'].includes(l.status))

  const totalDeliveries = groups.reduce((sum, g) => sum + g.deliveries.length, 0)
  const totalParcels = groups.reduce(
    (sum, g) => sum + g.deliveries.reduce((s, d) => s + (d.shipment?.parcels ?? 0), 0),
    0,
  )

  return (
    <div className="page-container flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-[20px] font-bold text-[var(--color-text-primary)]">Warehouse Distribution</h1>
        <p className="text-[13px] text-[var(--color-text-secondary)]">
          Parcels grouped by driver — use this to hand over packages at the depot.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Driver</label>
          <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className={`${inputClassName} min-w-[180px]`}>
            <option value="">All drivers</option>
            {drivers.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Load</label>
          <select value={loadId} onChange={(e) => setLoadId(e.target.value)} className={`${inputClassName} min-w-[180px]`}>
            <option value="">All loads</option>
            {loads.map((l) => (
              <option key={l.id} value={l.id}>{l.loadNumber} ({l.method})</option>
            ))}
          </select>
        </div>
      </div>

      {/* Summary */}
      <div className="flex gap-4 text-[13px] text-[var(--color-text-secondary)]">
        <span><strong className="text-[var(--color-text-primary)]">{groups.length}</strong> drivers</span>
        <span><strong className="text-[var(--color-text-primary)]">{totalDeliveries}</strong> deliveries</span>
        <span><strong className="text-[var(--color-text-primary)]">{totalParcels}</strong> parcels</span>
      </div>

      {isLoading ? (
        <p className="text-[13px] text-[var(--color-text-muted)]">Loading…</p>
      ) : groups.length === 0 ? (
        <p className="text-[13px] text-[var(--color-text-muted)]">No deliveries ready for distribution.</p>
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map((group) => {
            const groupParcels = group.deliveries.reduce((s, d) => s + (d.shipment?.parcels ?? 0), 0)
            const groupWeight = group.deliveries.reduce((s, d) => s + Number(d.shipment?.weightKg ?? 0), 0)
            return (
              <div
                key={group.driverId ?? '__unassigned__'}
                className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)] overflow-hidden"
              >
                <div className="flex items-center justify-between gap-4 border-b border-[var(--color-border)] bg-[var(--color-surface-muted)] px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="text-[15px] font-bold text-[var(--color-text-primary)]">{group.driverName}</span>
                    {!group.driverId && (
                      <span className="rounded-full bg-[var(--color-warning-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-warning-text)]">
                        Unassigned
                      </span>
                    )}
                  </div>
                  <div className="flex gap-3 text-[12px] text-[var(--color-text-muted)]">
                    <span>{group.deliveries.length} deliveries</span>
                    <span>{groupParcels} parcels</span>
                    <span>{formatWeightKg(groupWeight.toString())} KG</span>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--color-border)]">
                        <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Customer</th>
                        <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Area</th>
                        <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Shipment</th>
                        <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Parcels</th>
                        <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Weight</th>
                        <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Amount due</th>
                        <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.deliveries.map((d) => (
                        <tr key={d.id} className="border-b border-[var(--color-border)] last:border-b-0 hover:bg-[var(--color-surface-muted)]">
                          <td className="px-3 py-2">
                            <span className="font-semibold">{d.customer.code}</span>
                            <span className="ml-1.5 text-[var(--color-text-secondary)]">{d.customer.name}</span>
                          </td>
                          <td className="px-3 py-2 text-[var(--color-text-muted)]">{d.area?.name ?? '—'}</td>
                          <td className="px-3 py-2 font-mono text-[12px]">{d.shipment?.shipmentNumber ?? '—'}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{d.shipment?.parcels ?? '—'}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-[var(--color-text-muted)]">
                            {d.shipment ? `${formatWeightKg(d.shipment.weightKg)} KG` : '—'}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums font-semibold">
                            {formatMoney(d.amountDue, d.currency.code)}
                          </td>
                          <td className="px-3 py-2">
                            <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              d.deliveryStatus === 'ASSIGNED'
                                ? 'bg-[var(--color-info-bg)] text-[var(--color-info-text)]'
                                : 'bg-[var(--color-surface-muted)] text-[var(--color-text-muted)]'
                            }`}>
                              {d.deliveryStatus.replace(/_/g, ' ')}
                            </span>
                          </td>
                        </tr>
                      ))}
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
