import { customerLabel } from '../../lib/customerLabel'
import { useQuery } from '@tanstack/react-query'
import { ListChecks, Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { opsApi, type DepotCustomerRow } from '../../api/operationsFlow'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { SearchInput } from '../../components/ui/SearchInput'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { apiDeliveryStatusMap, apiLoadStatusMap, mapApiStatus } from '../../lib/apiStatusMaps'
import { rangeLabel } from '../../lib/cartons'
import { formatWeight } from '../../lib/formatters'
import { CountBadge, CustomerChecklistModal } from './CustomerChecklistModal'
import { CollectAmount, CustomerContact, CustomerFacts } from './depotShared'

type Goods = DepotCustomerRow['shipments'][number]
const lockedOf = (s: Goods) => (!s.load?.arrivalProcessedAt ? 'Not arrived yet. Cartons are counted after the load is checked in.' : s.load.verifiedAt ? `${s.load.loadNumber} is already verified. A supervisor can reopen it.` : null)

/** Each customer once, with all their goods on the way or at the depot: code, cartons, weight, balance and the checklist. */
export function CustomersTab() {
  const { can } = useAuth()
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const search = useDebouncedValue(q.trim(), 250)
  const { data, isLoading, error } = useQuery({ queryKey: ['depot', 'customers', search], queryFn: ({ signal }) => opsApi.depotCustomers(search, signal), placeholderData: (p) => p })
  const current = data?.data.find((r) => r.customer.id === openId)
  return (
    <div className="flex flex-col gap-4">
      <SearchInput value={q} onChange={setQ} placeholder="Customer name, code, phone, shipment or bag number…" />
      {isLoading ? <TableSkeleton rows={5} /> : !data ? <p role="alert" className="text-sm text-[var(--color-danger-text)]">{apiErrorMessage(error, 'The customers could not be loaded. Check the connection.')}</p>
        : data.data.length === 0 ? <EmptyState icon={Users} title={search ? 'No matches' : 'No customer goods'} message={search ? `Nothing matches “${search}”.` : 'Customers with goods on the way or at the depot appear here.'} />
          : data.data.map((r) => (
            <section key={r.customer.id} className="ui-card p-4" aria-label={`Customer ${customerLabel(r.customer)}`}>
              <header className="flex flex-wrap items-start justify-between gap-3">
                <CustomerContact customer={r.customer} onOpen={() => setOpenId(r.customer.id)} />
                <div className="flex flex-wrap items-center gap-4">
                  <CustomerFacts cartons={r.parcels} weightKg={r.weightKg} balances={r.balances} />
                  <Button size="sm" variant="secondary" icon={<ListChecks className="size-4" />} onClick={() => setOpenId(r.customer.id)}>Check cartons</Button>
                </div>
              </header>
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-medium">{r.shipments.length} shipment(s)</summary>
                <div className="mt-2 overflow-x-auto">
                  <table className="ui-table w-full min-w-[880px] text-left text-[13px]">
                    <thead><tr><th>Shipment</th><th>Cartons</th><th>Weight</th><th>Goods</th><th>Load</th><th>At the depot</th><th>Driver</th><th>Delivery</th><th>To collect</th></tr></thead>
                    <tbody>{r.shipments.map((s) => <ShipmentRow key={s.id} s={s} />)}</tbody>
                  </table>
                </div>
              </details>
            </section>
          ))}
      {data?.truncated ? <p className="text-xs text-[var(--color-text-muted)]">Only the customers of the latest 200 shipments are shown. Search to find the others.</p> : null}
      {current ? (
        <CustomerChecklistModal customer={current.customer} balances={current.balances} canCount={can('arrival:write')} onClose={() => setOpenId(null)}
          shipments={current.shipments.map((s) => ({ ...s, goods: [s.goodsType?.name, s.description].filter(Boolean).join(' · '), locked: lockedOf(s) }))} />
      ) : null}
    </div>
  )
}

function ShipmentRow({ s }: { s: Goods }) {
  const load = s.load ? mapApiStatus(apiLoadStatusMap, s.load.status) : null
  const del = s.delivery ? mapApiStatus(apiDeliveryStatusMap, s.delivery.deliveryStatus) : null
  const driver = s.delivery?.driver ?? null
  const planned = s.delivery?.plannedDriver ?? s.plannedDriver
  return (
    <tr>
      <td><Link className="font-medium hover:underline" to={`/shipments/${s.id}`}>{s.shipmentNumber}</Link></td>
      <td className="whitespace-nowrap tabular-nums">{s.parcels} · {rangeLabel(s.cartons)}</td>
      <td className="whitespace-nowrap tabular-nums">{formatWeight(s.weightKg)}</td>
      <td>{s.goodsType?.name ?? '—'}{s.description ? <span className="block text-xs text-[var(--color-text-muted)]">{s.description}</span> : null}</td>
      <td>{s.load ? <Link className="hover:underline" to={`/loads/${s.load.id}`}>{s.load.loadNumber}</Link> : '—'}{load ? <span className="block text-xs text-[var(--color-text-muted)]">{load.label}</span> : null}</td>
      <td><CountBadge check={s.depotCheck} parcels={s.parcels} /></td>
      <td>{driver ? <Link className="hover:underline" to={`/drivers/${driver.id}`}>{driver.name}</Link> : planned ? `${planned.name} (planned)` : '—'}{s.delivery?.goodsHandedOverAt ? <span className="block text-xs text-[var(--color-text-muted)]">Goods handed over</span> : null}</td>
      <td>{del ? <StatusBadge label={del.label} variant={del.variant} /> : '—'}</td>
      <td>{s.delivery && s.delivery.deliveryStatus !== 'CANCELLED' ? <CollectAmount collection={s.delivery.collection} /> : '—'}</td>
    </tr>
  )
}
