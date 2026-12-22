import { useState } from 'react'
import { Link } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { CustomerText } from '../../components/shared/CustomerText'
import { DeliveryDetailsDrawer } from '../../components/shared/DeliveryDetailsDrawer'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { Pagination } from '../../components/ui/Pagination'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useDeliveries } from '../../hooks/queries/useDeliveries'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { apiDeliveryStatusMap, apiPaymentStatusMap, mapApiStatus } from '../../lib/apiStatusMaps'
import { collectionAmounts, shownPaymentStatus } from '../../lib/collectionAmounts'
import { formatDate, formatMoney, formatWeight } from '../../lib/formatters'

const PAGE_SIZE = 20
const options = (map: Record<string, { label: string }>) => [{ value: 'all', label: 'All' }, ...Object.entries(map).map(([value, { label }]) => ({ value, label }))]

/** Finance: every delivery with its goods, driver and money. "Details" shows each payment. */
export function AllDeliveriesQueue({ search, page, setPage }: { search: string; page: number; setPage: (p: number) => void }) {
  const [status, setStatus] = useState('all')
  const [payment, setPayment] = useState('all')
  const [open, setOpen] = useState<string | null>(null)
  const debounced = useDebouncedValue(search, 250)
  const query = useDeliveries({ page, pageSize: PAGE_SIZE, search: debounced || undefined, status: status === 'all' ? undefined : status, paymentStatus: payment === 'all' ? undefined : payment })
  const rows = query.data?.data ?? []
  return (
    <div>
      <div className="flex flex-wrap gap-3 border-b border-[var(--color-border)] px-4 py-3">
        <FilterSelect label="Delivery" value={status} onChange={(v) => { setStatus(v); setPage(1) }} options={options(apiDeliveryStatusMap)} />
        <FilterSelect label="Payment" value={payment} onChange={(v) => { setPayment(v); setPage(1) }} options={options(apiPaymentStatusMap)} />
      </div>
      {query.isLoading ? <div className="p-4"><TableSkeleton rows={6} cols={8} /></div>
        : !query.data ? <p role="alert" className="p-6 text-[13px] text-[var(--color-danger-text)]">{apiErrorMessage(query.error, 'This list could not be loaded.')}</p>
          : rows.length === 0 ? <div className="p-6"><EmptyState title="No deliveries" message="No delivery matches these filters." /></div> : (
            <>
              <div className="overflow-x-auto">
                <table className="ui-table min-w-[600px]">
                  <thead><tr><th>Customer and goods</th><th>Delivery</th><th className="text-right">Money</th><th className="text-right">Action</th></tr></thead>
                  <tbody>
                    {rows.map((d) => {
                      const st = mapApiStatus(apiDeliveryStatusMap, d.deliveryStatus)
                      const ps = mapApiStatus(apiPaymentStatusMap, shownPaymentStatus(d))
                      const a = collectionAmounts(d)
                      const code = d.currency.code
                      return (
                        <tr key={d.id}>
                          <td className="whitespace-normal">
                            {d.customer ? <Link to={`/customers/${d.customer.id}?tab=deliveries`} className="font-semibold hover:underline"><CustomerText customer={d.customer} /></Link> : '—'}
                            <span className="block text-[12px]">{d.shipment ? <Link to={`/shipments/${d.shipment.id}`} className="text-[var(--color-brand-link)] hover:underline">{d.shipment.shipmentNumber}</Link> : d.deliveryNumber}{d.load ? ` · ${d.load.loadNumber}` : ''}</span>
                            <span className="block text-[11.5px] tabular-nums text-[var(--color-text-muted)]">{d.shipment?.parcels ?? '—'} carton(s) · {formatWeight(d.shipment?.weightKg)}</span>
                          </td>
                          <td><span className="flex flex-wrap gap-1"><StatusBadge label={st.label} variant={st.variant} /><StatusBadge label={ps.label} variant={ps.variant} /></span><span className="mt-0.5 block text-[12px]">{d.driver ? <Link to={`/drivers/${d.driver.id}`} className="hover:underline">{d.driver.name}</Link> : d.plannedDriver ? `${d.plannedDriver.name} (planned)` : 'No driver'}</span><span className="block text-[11.5px] text-[var(--color-text-muted)]">{formatDate(d.deliveredAt ?? d.createdAt)}</span></td>
                          <td className="whitespace-nowrap text-right text-[12px] tabular-nums">
                            <span className="block">Total {formatMoney(a.total, code)}</span>
                            <span className="block">Paid {formatMoney(a.paid, code)}</span>
                            <b className="block text-[13px]">To collect {formatMoney(a.toCollect, code)}</b>
                            {d.driverEarningAmount ? <span className="block text-[var(--color-text-muted)]">Driver earns {formatMoney(d.driverEarningAmount, code)}</span> : null}
                          </td>
                          <td className="text-right"><Button size="sm" variant="secondary" onClick={() => setOpen(d.id)}>Details</Button></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <div className="px-4 py-3"><Pagination page={page} totalPages={query.data.pagination.totalPages} totalItems={query.data.pagination.total} pageSize={PAGE_SIZE} onPageChange={setPage} /></div>
            </>
          )}
      <DeliveryDetailsDrawer deliveryId={open} onClose={() => setOpen(null)} />
    </div>
  )
}
