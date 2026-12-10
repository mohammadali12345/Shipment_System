import { customerLabel } from '../../lib/customerLabel'
import { useQuery } from '@tanstack/react-query'
import { Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { opsApi } from '../../api/operationsFlow'
import { EmptyState } from '../../components/ui/EmptyState'
import { SearchInput } from '../../components/ui/SearchInput'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { apiDeliveryStatusMap, apiLoadStatusMap, mapApiStatus } from '../../lib/apiStatusMaps'
import { rangeLabel } from '../../lib/cartons'
import { CHECK_LABEL, CollectAmount, CustomerContact } from './depotShared'

/** Each customer with goods on the way or at the depot: contact details, cartons, goods, shipments and where they are. */
export function CustomersTab() {
  const [q, setQ] = useState('')
  const search = useDebouncedValue(q.trim(), 250)
  const { data, isLoading, error } = useQuery({ queryKey: ['depot', 'customers', search], queryFn: ({ signal }) => opsApi.depotCustomers(search, signal), placeholderData: (p) => p })
  return (
    <div className="flex flex-col gap-4">
      <SearchInput value={q} onChange={setQ} placeholder="Customer name, code, phone, shipment or bag number…" />
      {isLoading ? <TableSkeleton rows={5} /> : !data ? <p role="alert" className="text-sm text-[var(--color-danger-text)]">{apiErrorMessage(error, 'The customers could not be loaded.')}</p>
        : data.data.length === 0 ? <EmptyState icon={Users} title={search ? 'No matches' : 'No customer goods'} message={search ? `Nothing matches “${search}”.` : 'Customers with goods on the way or at the depot appear here.'} />
          : data.data.map((r) => (
            <section key={r.customer.id} className="ui-card p-4" aria-label={`Customer ${customerLabel(r.customer)}`}>
              <header className="mb-2 flex flex-wrap items-start justify-between gap-2">
                <CustomerContact customer={r.customer} />
                <span className="text-sm">{r.parcels} carton(s) in {r.shipments.length} shipment(s)</span>
              </header>
              <div className="overflow-x-auto">
                <table className="ui-table w-full min-w-[820px] text-left text-[13px]">
                  <thead><tr><th>Shipment</th><th>Cartons</th><th>Goods</th><th>Load</th><th>At the depot</th><th>Driver</th><th>Delivery</th><th>To collect</th></tr></thead>
                  <tbody>
                    {r.shipments.map((s) => {
                      const load = s.load ? mapApiStatus(apiLoadStatusMap, s.load.status) : null
                      const del = s.delivery ? mapApiStatus(apiDeliveryStatusMap, s.delivery.deliveryStatus) : null
                      const driver = s.delivery?.driver ?? null
                      const planned = s.delivery?.plannedDriver ?? s.plannedDriver
                      return (
                        <tr key={s.id}>
                          <td><Link className="font-medium hover:underline" to={`/shipments/${s.id}`}>{s.shipmentNumber}</Link></td>
                          <td className="whitespace-nowrap tabular-nums">{s.parcels} · {rangeLabel(s.cartons)}</td>
                          <td>{s.goodsType?.name ?? '—'}{s.description ? <span className="block text-xs text-[var(--color-text-muted)]">{s.description}</span> : null}</td>
                          <td>{s.load ? <Link className="hover:underline" to={`/loads/${s.load.id}`}>{s.load.loadNumber}</Link> : '—'}{load ? <span className="block text-xs text-[var(--color-text-muted)]">{load.label}</span> : null}</td>
                          <td>{s.depotCheck ? <StatusBadge label={`${s.depotCheck.receivedParcels}/${s.parcels} · ${CHECK_LABEL[s.depotCheck.status].label}`} variant={CHECK_LABEL[s.depotCheck.status].variant} /> : 'Not counted'}</td>
                          <td>{driver ? <Link className="hover:underline" to={`/drivers/${driver.id}`}>{driver.name}</Link> : planned ? `${planned.name} (planned)` : '—'}{s.delivery?.goodsHandedOverAt ? <span className="block text-xs text-[var(--color-text-muted)]">Goods handed over</span> : null}</td>
                          <td>{del ? <StatusBadge label={del.label} variant={del.variant} /> : '—'}</td>
                          <td>{s.delivery && s.delivery.deliveryStatus !== 'CANCELLED' ? <CollectAmount collection={s.delivery.collection} /> : '—'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
      {data?.truncated ? <p className="text-xs text-[var(--color-text-muted)]">Only the latest 200 shipments are shown. Search to find the others.</p> : null}
    </div>
  )
}
