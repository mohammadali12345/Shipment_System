import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { opsApi } from '../../api/operationsFlow'
import { DeliveryWorkTable } from '../../components/workspace/DeliveryWorkTable'
import { SearchInput } from '../../components/ui/SearchInput'
import { Segmented } from '../../components/ui/Segmented'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { Tabs } from '../../components/ui/Tabs'
import { apiErrorMessage } from '../../api/client'
import { useEffect, useState } from 'react'
import { CustomersTab } from './CustomersTab'
import { DriversTab } from './DriversTab'
import { LoadsTab } from './LoadsTab'
import { ReturnsTab } from './ReturnsTab'
import { CustomerNames, useDepotRefresh } from './depotShared'

const TABS = [
  { value: 'today', label: 'Today' },
  { value: 'loads', label: 'Loads' },
  { value: 'customers', label: 'Customers' },
  { value: 'drivers', label: 'Drivers & handover' },
  { value: 'deliveries', label: 'Deliveries' },
  { value: 'returns', label: 'Returns & history' },
] as const
type Tab = (typeof TABS)[number]['value']

/**
 * Depot workspace (Lebanon warehouse). Everything the depot does, in one place: today's work, incoming loads and their
 * counts, customers, drivers and handovers, delivery monitoring and returned goods. Nothing here moves money.
 */
export function DepotPage() {
  const [params, setParams] = useSearchParams()
  // Have the depot's main lists on the device before the connection is lost, whichever tab was opened.
  const qc = useQueryClient()
  useEffect(() => {
    const staleTime = 5 * 60_000
    void qc.prefetchQuery({ queryKey: ['depot', 'customers', ''], queryFn: ({ signal }) => opsApi.depotCustomers('', signal), staleTime })
    void qc.prefetchQuery({ queryKey: ['depot', 'loads'], queryFn: ({ signal }) => opsApi.depotLoads(signal), staleTime })
    void qc.prefetchQuery({ queryKey: ['depot', 'driver-board'], queryFn: ({ signal }) => opsApi.driverBoard(signal), staleTime })
  }, [qc])
  const tab: Tab = TABS.find((t) => t.value === params.get('tab'))?.value ?? 'today'
  return (
    <div className="page-container flex flex-col gap-5">
      <Tabs items={[...TABS]} value={tab} onChange={(t) => setParams({ tab: t })} />
      {tab === 'today' ? <TodayTab /> : tab === 'loads' ? <LoadsTab /> : tab === 'customers' ? <CustomersTab /> : tab === 'drivers' ? <DriversTab /> : tab === 'deliveries' ? <DeliveriesTab /> : <ReturnsTab />}
    </div>
  )
}

function TodayTab() {
  const { data, isLoading, error } = useQuery({ queryKey: ['depot', 'tasks'], queryFn: ({ signal }) => opsApi.depotTasks(signal), refetchInterval: 60_000 })
  if (isLoading) return <TableSkeleton rows={4} />
  if (!data) return <p role="alert" className="text-sm text-[var(--color-danger-text)]">{apiErrorMessage(error, 'The depot work could not be loaded.')}</p>
  const open = data.data.filter((t) => t.count > 0)
  const done = data.data.filter((t) => t.count === 0)
  return (
    <section aria-label="Work for today" className="flex flex-col gap-4">
      {open.length === 0 ? <p className="ui-card p-6 text-center text-sm">Nothing is waiting at the depot.</p> : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {open.map((t) => (
            <li key={t.key}>
              <Link to={t.to} className="ui-card flex h-full items-center gap-4 p-4 transition hover:bg-[var(--color-surface-muted)]">
                <span className={`min-w-10 text-center text-2xl font-bold tabular-nums ${t.tone === 'problem' ? 'text-[var(--color-danger-text)]' : ''}`}>{t.count}</span>
                <span className="min-w-0"><span className="block font-semibold">{t.label}</span><span className="block text-xs text-[var(--color-text-muted)]">{t.hint}</span>{t.customers.length ? <span className="mt-1 block text-xs font-medium"><CustomerNames customers={t.customers.slice(0, 3)} />{t.customers.length > 3 ? ' …' : null}</span> : null}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {open.length && done.length ? <p className="text-xs text-[var(--color-text-muted)]">Nothing waiting: {done.map((t) => t.label.toLowerCase()).join(', ')}.</p> : null}
    </section>
  )
}

const STATUSES = [
  { value: 'pending', label: 'Pending' },
  { value: 'no-driver', label: 'No driver' },
  { value: 'dispatched', label: 'Dispatched' },
  { value: 'late', label: 'Late' },
  { value: 'failed', label: 'Failed' },
  { value: 'returned', label: 'Returned' },
  { value: 'delivered', label: 'Delivered' },
] as const

function DeliveriesTab() {
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const refresh = useDepotRefresh()
  const status = STATUSES.find((s) => s.value === params.get('status'))?.value ?? 'pending'
  return (
    <section className="ui-card" aria-label="Delivery monitoring">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <div className="max-w-full overflow-x-auto"><Segmented label="Delivery status" value={status} onChange={(s) => setParams({ tab: 'deliveries', status: s })} options={[...STATUSES]} /></div>
        <SearchInput className="min-w-[220px] flex-1" value={search} onChange={setSearch} placeholder="Customer, code, shipment or driver…" />
      </div>
      <DeliveryWorkTable key={status} queue={status} search={search} emptyText="No delivery has this status." onChanged={refresh} />
    </section>
  )
}
