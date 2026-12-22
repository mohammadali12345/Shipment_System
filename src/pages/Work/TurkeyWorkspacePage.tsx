import { OrderFactsCells, OrderFactsHead } from '../../components/customers/MoneyCells'
import { ScanBox } from '../../components/shared/ScanBox'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Boxes, PackagePlus, Plus } from 'lucide-react'
import { apiErrorMessage } from '../../api/client'
import type { ApiReceivingListItem, ApiShipmentListItem } from '../../api/types'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { QueueRail } from '../../components/workspace/QueueRail'
import { BulkActionBar } from '../../components/ui/BulkActionBar'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Pagination } from '../../components/ui/Pagination'
import { SearchInput } from '../../components/ui/SearchInput'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useCustomerOrdersList } from '../../hooks/queries/useCustomerOrders'
import { useLoads } from '../../hooks/queries/useLoads'
import { useReceivings } from '../../hooks/queries/useReceivings'
import { useAssignShipmentsToLoad, useShipments } from '../../hooks/queries/useShipments'
import { useWorkSummary } from '../../hooks/queries/useWork'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useUrlState } from '../../hooks/useUrlState'
import { apiLoadStatusMap, apiReceivingStatusMap, mapApiStatus, mapMethodLabel } from '../../lib/apiStatusMaps'
import { cn } from '../../lib/cn'
import { formatDate, formatMoney, formatWeightKg } from '../../lib/formatters'
import { NewCustomerOrderDrawer } from '../CustomerOrders/NewCustomerOrderDrawer'
import { CustomerOrderStatusBadge } from '../CustomerOrders/CustomerOrderStatusBadge'
import { AddToLoadModal } from '../Shipments/AddToLoadModal'
import { BulkConfirmModal, needsGoodsConfirmation, needsWeight, type BulkConfirmMode } from '../TurkeyReceiving/BulkConfirmModal'
import { ReceivingDetailDrawer } from '../TurkeyReceiving/ReceivingDetailDrawer'

const PAGE_SIZE = 20

/**
 * Turkey Operations Workspace. One page for the Turkey office's day: every queue of waiting work on the left, the
 * records of the chosen queue next to it, and the work done in place with the system's existing drawers and modals
 * (same permissions, same rules, same audit). Nothing here decides a business rule.
 *
 * Flow it supports without searching again: order → receive goods → confirm weight / who pays (one or many) →
 * create shipment → add to load (one or many) → dispatch the load.
 */
export function TurkeyWorkspacePage() {
  const { can } = useAuth()
  const navigate = useNavigate()
  const summary = useWorkSummary('turkey')
  const queues = summary.data?.queues ?? []
  const [url, setUrl] = useUrlState({ queue: '', q: '', page: '1', receiving: '' }, { detailKeys: ['receiving'] })
  const [newOrderOpen, setNewOrderOpen] = useState(false)

  // Default: the first queue that has work in it.
  const selected = url.queue || queues.find((q) => q.count > 0)?.key || queues[0]?.key || ''
  const current = queues.find((q) => q.key === selected)
  const kind = current?.to.split(':')[0]
  const queueKey = current?.to.split(':')[1] ?? ''
  const total = queues.reduce((n, q) => n + (q.tone === 'waiting' ? 0 : q.count), 0)

  return (
    <div className="page-container flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {/* The top bar already shows the workspace name; this heading is for screen readers. */}
          <h1 className="sr-only">Turkey operations</h1>
          <p className="text-[13.5px] font-medium text-[var(--color-text-secondary)]">
            {summary.isLoading ? 'Loading your queues…' : total > 0 ? `${total} item${total === 1 ? '' : 's'} waiting for action.` : 'Nothing waiting for action right now.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ScanBox className="w-full sm:w-80" />
          {can('orders:write') ? <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setNewOrderOpen(true)}>New order</Button> : null}
          {can('receiving:write') ? (
            <Button size="sm" variant="secondary" icon={<PackagePlus className="size-4" />} onClick={() => navigate('/turkey-receiving', { state: { quick: 'new' } })}>
              Receive goods
            </Button>
          ) : null}
          {can('shipments:write') ? (
            <Button size="sm" variant="secondary" icon={<Boxes className="size-4" />} onClick={() => navigate('/shipments/new', { state: { returnTo: '/work/turkey' } })}>
              New shipment
            </Button>
          ) : null}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <QueueRail queues={queues} selected={selected} onSelect={(key) => setUrl({ queue: key, q: '', receiving: '' })} loading={summary.isLoading} />

        <section className="ui-card min-w-0 overflow-hidden" aria-label={current?.label ?? 'Queue'}>
          {!current ? (
            <div className="p-6"><EmptyState title="No queues available" message="Your role has no Turkey work queues." /></div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
                <div className="min-w-0">
                  <h2 className="text-[15px] font-semibold text-[var(--color-text-primary)]">{current.label}</h2>
                  <p className="text-[12px] text-[var(--color-text-muted)]">{current.hint}</p>
                </div>
                <SearchInput className="w-full sm:w-64" value={url.q} onChange={(v) => setUrl({ q: v })} placeholder="Search in this queue…" />
              </div>
              {kind === 'receivings' ? (
                <ReceivingQueue
                  queue={queueKey}
                  search={url.q}
                  page={Number(url.page) || 1}
                  setPage={(p) => setUrl({ page: String(p) })}
                  openReceiving={(id) => setUrl({ receiving: id }, { push: true })}
                  onChanged={() => void summary.refetch()}
                />
              ) : kind === 'shipments' ? (
                <ShipmentQueue queue={queueKey} search={url.q} page={Number(url.page) || 1} setPage={(p) => setUrl({ page: String(p) })} onChanged={() => void summary.refetch()} />
              ) : kind === 'orders' ? (
                <OrderQueue queue={queueKey} search={url.q} page={Number(url.page) || 1} setPage={(p) => setUrl({ page: String(p) })} />
              ) : kind === 'loads' ? (
                <LoadQueue queue={queueKey} search={url.q} page={Number(url.page) || 1} setPage={(p) => setUrl({ page: String(p) })} />
              ) : null}
            </>
          )}
        </section>
      </div>

      <ReceivingDetailDrawer receivingId={url.receiving || null} onClose={() => { setUrl({ receiving: '' }); void summary.refetch() }} />
      <NewCustomerOrderDrawer open={newOrderOpen} onClose={() => setNewOrderOpen(false)} onSuccess={(id) => { setNewOrderOpen(false); navigate(`/customer-orders/${id}/workspace`) }} />
    </div>
  )
}

function useSelection<T extends { id: string }>(rows: T[], eligible: (r: T) => boolean) {
  const [ids, setIds] = useState<Set<string>>(new Set())
  // Forget rows that left the list (confirmed, shipped, page changed).
  useEffect(() => {
    setIds((prev) => new Set([...prev].filter((id) => rows.some((r) => r.id === id && eligible(r)))))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows])
  const eligibleRows = rows.filter(eligible)
  return {
    ids,
    selectedRows: rows.filter((r) => ids.has(r.id)),
    toggle: (id: string) => setIds((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n }),
    allChecked: eligibleRows.length > 0 && eligibleRows.every((r) => ids.has(r.id)),
    toggleAll: () => setIds((prev) => (eligibleRows.every((r) => prev.has(r.id)) ? new Set() : new Set(eligibleRows.map((r) => r.id)))),
    clear: () => setIds(new Set()),
    remove: (gone: string[]) => setIds((prev) => { const n = new Set(prev); for (const id of gone) n.delete(id); return n }),
  }
}

function ReceivingQueue({ queue, search, page, setPage, openReceiving, onChanged }: {
  queue: string; search: string; page: number; setPage: (p: number) => void; openReceiving: (id: string) => void; onChanged: () => void
}) {
  const { can } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const debounced = useDebouncedValue(search, 250)
  const query = useReceivings({ queue, search: debounced || undefined, page, pageSize: PAGE_SIZE })
  const rows = useMemo(() => query.data?.data ?? [], [query.data])
  const [bulk, setBulk] = useState<BulkConfirmMode | null>(null)
  const mode: BulkConfirmMode | null = queue === 'to-weigh' ? 'weight' : queue === 'goods-unconfirmed' ? 'goods' : null
  const eligible = (r: ApiReceivingListItem) => (mode === 'weight' ? needsWeight(r) : mode === 'goods' ? needsGoodsConfirmation(r) : false)
  const sel = useSelection(rows, eligible)
  const bulkAllowed = mode != null && can('receiving:write')

  if (query.isLoading) return <div className="p-4"><TableSkeleton rows={6} cols={6} /></div>
  if (rows.length === 0) return <div className="p-6"><EmptyState title={search ? 'No matches' : 'All done here'} message={search ? `Nothing in this queue matches “${search}”.` : 'There is nothing waiting in this queue.'} /></div>

  const rowAction = (r: ApiReceivingListItem) => {
    if (queue === 'no-shipment') {
      if ((r.lines?.length ?? 0) > 1) return { label: 'Ship lines', run: () => openReceiving(r.id) }
      return can('shipments:write')
        ? { label: 'Create shipment', run: () => navigate('/shipments/new', { state: { receivingId: r.id, customerId: r.customerId, returnTo: location.pathname + location.search } }) }
        : null
    }
    if (!can('receiving:write')) return { label: 'View', run: () => openReceiving(r.id) }
    return { label: queue === 'to-weigh' ? 'Weigh' : 'Confirm', run: () => openReceiving(r.id) }
  }

  return (
    <div>
      {bulkAllowed ? (
        <div className="px-4 pt-3">
          <BulkActionBar count={sel.ids.size} label={sel.ids.size === 1 ? 'entry selected' : 'entries selected'} onClear={sel.clear}>
            <Button size="sm" onClick={() => setBulk(mode)}>{mode === 'weight' ? 'Confirm weights' : 'Confirm who pays'}</Button>
          </BulkActionBar>
        </div>
      ) : null}
      <div className="overflow-x-auto">
        <table className="ui-table min-w-[760px]">
          <thead>
            <tr>
              {bulkAllowed ? <th className="w-10"><input type="checkbox" aria-label="Select all eligible entries" checked={sel.allChecked} onChange={sel.toggleAll} /></th> : null}
              <th>Goods entry</th><th>Customer</th><th>Merchant</th><th className="text-right">Weight</th><th className="text-right">Goods value</th><th>Status</th><th className="text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const st = mapApiStatus(apiReceivingStatusMap, r.status)
              const action = rowAction(r)
              const ok = eligible(r)
              return (
                <tr key={r.id} className={cn('is-clickable', sel.ids.has(r.id) && 'bg-[var(--color-info-bg)]')} onClick={() => openReceiving(r.id)}>
                  {bulkAllowed ? (
                    <td onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.receivingNumber}`}
                        checked={sel.ids.has(r.id)}
                        disabled={!ok}
                        title={ok ? undefined : mode === 'weight' ? 'Already weighed' : 'No goods value to confirm'}
                        onChange={() => sel.toggle(r.id)}
                      />
                    </td>
                  ) : null}
                  <td className="cell-primary whitespace-nowrap">
                    <span className="font-semibold text-[var(--color-brand-link)]">{r.receivingNumber}</span>
                    {(r.lines?.length ?? 0) > 1 ? <span className="ml-1.5 rounded bg-[var(--color-surface-muted)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--color-text-muted)]">shared</span> : null}
                    <span className="block text-[11.5px] text-[var(--color-text-muted)]">{formatDate(r.receivedAt)}</span>
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <Link to={`/customers/${r.customerId}`} className="hover:underline">{r.customer?.code} · {r.customer?.name}</Link>
                  </td>
                  <td className="max-w-[180px] truncate">{r.merchant?.name ?? '—'}</td>
                  <td className="text-right tabular-nums">{r.status === 'INCOMPLETE' ? '—' : `${formatWeightKg(r.weightKg)} kg`}</td>
                  <td className="text-right tabular-nums">{r.noGoodsValue ? 'None' : formatMoney(r.goodsInvoiceValue, r.goodsCurrency?.code)}</td>
                  <td><StatusBadge label={st.label} variant={st.variant} /></td>
                  <td className="text-right" onClick={(e) => e.stopPropagation()}>
                    {action ? <Button size="sm" variant="secondary" onClick={action.run}>{action.label}</Button> : null}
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
      <BulkConfirmModal
        mode={bulk}
        rows={sel.selectedRows}
        onClose={() => setBulk(null)}
        onDone={(done) => { sel.remove(done); void query.refetch(); onChanged() }}
      />
    </div>
  )
}

function ShipmentQueue({ queue, search, page, setPage, onChanged }: { queue: string; search: string; page: number; setPage: (p: number) => void; onChanged: () => void }) {
  const { can } = useAuth()
  const { showToast } = useApp()
  const debounced = useDebouncedValue(search, 250)
  const query = useShipments({ queue, search: debounced || undefined, page, pageSize: PAGE_SIZE })
  const rows = useMemo(() => query.data?.data ?? [], [query.data])
  const sel = useSelection(rows, () => true)
  const assign = useAssignShipmentsToLoad()
  const [open, setOpen] = useState(false)
  const methods = [...new Set(sel.selectedRows.map((s) => s.method))]
  const mixed = methods.length > 1
  const weight = sel.selectedRows.reduce((n, s) => n + Number(s.weightKg || 0), 0)
  const canAssign = can('shipments:write')

  if (query.isLoading) return <div className="p-4"><TableSkeleton rows={6} cols={6} /></div>
  if (rows.length === 0) return <div className="p-6"><EmptyState title={search ? 'No matches' : 'All done here'} message={search ? `Nothing matches “${search}”.` : 'Every shipment is on a load.'} /></div>

  return (
    <div>
      {canAssign ? (
        <div className="px-4 pt-3">
          <BulkActionBar count={sel.ids.size} label={sel.ids.size === 1 ? 'shipment selected' : 'shipments selected'} onClear={sel.clear}>
            <span className="text-[12.5px] text-[var(--color-info-text)]">{formatWeightKg(String(weight))} kg</span>
            <Button size="sm" disabled={mixed} title={mixed ? 'Choose Air or Sea shipments only: a load carries one method.' : undefined} onClick={() => setOpen(true)}>
              Add to load
            </Button>
            {mixed ? <span className="text-[12px] text-[var(--color-warning-text)]">Air and Sea mixed: a load carries one method.</span> : null}
          </BulkActionBar>
        </div>
      ) : null}
      <div className="overflow-x-auto">
        <table className="ui-table min-w-[720px]">
          <thead>
            <tr>
              {canAssign ? <th className="w-10"><input type="checkbox" aria-label="Select all shipments" checked={sel.allChecked} onChange={sel.toggleAll} /></th> : null}
              <th>Shipment</th><th>Customer</th><th>Method</th><th className="text-right">Weight</th><th className="text-right">Shipping</th><th>Created</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s: ApiShipmentListItem) => (
              <tr key={s.id} className={cn(sel.ids.has(s.id) && 'bg-[var(--color-info-bg)]')}>
                {canAssign ? <td><input type="checkbox" aria-label={`Select ${s.shipmentNumber}`} checked={sel.ids.has(s.id)} onChange={() => sel.toggle(s.id)} /></td> : null}
                <td className="cell-primary whitespace-nowrap"><Link to={`/shipments/${s.id}`} className="font-semibold text-[var(--color-brand-link)] hover:underline">{s.shipmentNumber}</Link></td>
                <td>{s.customer ? <Link to={`/customers/${s.customerId}`} className="hover:underline">{s.customer.code} · {s.customer.name}</Link> : '—'}</td>
                <td>{mapMethodLabel(s.method)}</td>
                <td className="text-right tabular-nums">{formatWeightKg(s.weightKg)} kg</td>
                <td className="text-right tabular-nums">{formatMoney(s.finalShippingCharge, (s as { shippingCurrency?: { code: string } }).shippingCurrency?.code)}</td>
                <td>{formatDate((s as { createdAt?: string }).createdAt ?? null)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-3">
        <Pagination page={page} totalPages={query.data?.pagination.totalPages ?? 1} totalItems={query.data?.pagination.total ?? 0} pageSize={PAGE_SIZE} onPageChange={setPage} />
      </div>
      {open ? (
        <AddToLoadModal
          open
          onClose={() => setOpen(false)}
          shipmentIds={[...sel.ids]}
          primaryMethod={methods[0] === 'SEA' ? 'SEA' : 'AIR'}
          totalWeightKg={weight.toFixed(3)}
          assigning={assign.isPending}
          onAssign={async (loadId, loadNumber) => {
            try {
              await assign.mutateAsync({ shipmentIds: [...sel.ids], loadId })
              showToast(`${sel.ids.size} shipment(s) put on ${loadNumber}.`, 'success')
              sel.clear()
              setOpen(false)
              onChanged()
            } catch (error) {
              showToast(apiErrorMessage(error, 'Could not put the shipments on the load.'), 'error')
            }
          }}
        />
      ) : null}
    </div>
  )
}

function OrderQueue({ queue, search, page, setPage }: { queue: string; search: string; page: number; setPage: (p: number) => void }) {
  const navigate = useNavigate()
  const debounced = useDebouncedValue(search, 250)
  const query = useCustomerOrdersList({ queue, search: debounced || undefined, page, pageSize: PAGE_SIZE })
  const rows = query.data?.data ?? []
  if (query.isLoading) return <div className="p-4"><TableSkeleton rows={6} cols={5} /></div>
  if (rows.length === 0) return <div className="p-6"><EmptyState title={search ? 'No matches' : 'All done here'} message="Every open order has goods received." /></div>
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="ui-table min-w-[1100px]">
          <thead><tr><th>Order</th><th>Customer</th><th>Merchants</th><OrderFactsHead /><th>Status</th><th>Opened</th><th className="text-right">Next</th></tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id} className="is-clickable" onClick={() => navigate(`/customer-orders/${o.id}/workspace`)}>
                <td className="cell-primary whitespace-nowrap font-semibold text-[var(--color-brand-link)]">{o.orderNumber}</td>
                <td>{o.customer.code} · {o.customer.name}</td>
                <td>{o.merchantOrders.length === 0 ? <span className="text-[var(--color-warning-text)]">None yet</span> : o.merchantOrders.map((m) => m.merchant?.name).filter(Boolean).join(', ')}</td>
                <OrderFactsCells order={o} />
                <td><CustomerOrderStatusBadge status={o.status} /></td>
                <td>{formatDate(o.createdAt)}</td>
                <td className="text-right"><Button size="sm" variant="secondary" onClick={(e) => { e.stopPropagation(); navigate(`/customer-orders/${o.id}/workspace`) }}>{o.merchantOrders.length === 0 ? 'Add merchant' : 'Receive goods'}</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-3"><Pagination page={page} totalPages={query.data?.pagination.totalPages ?? 1} totalItems={query.data?.pagination.total ?? 0} pageSize={PAGE_SIZE} onPageChange={setPage} /></div>
    </div>
  )
}

function LoadQueue({ queue, search, page, setPage }: { queue: string; search: string; page: number; setPage: (p: number) => void }) {
  const navigate = useNavigate()
  const debounced = useDebouncedValue(search, 250)
  const query = useLoads({ queue, search: debounced || undefined, page, pageSize: PAGE_SIZE })
  const rows = query.data?.data ?? []
  if (query.isLoading) return <div className="p-4"><TableSkeleton rows={5} cols={5} /></div>
  if (rows.length === 0) return <div className="p-6"><EmptyState title={search ? 'No matches' : 'Nothing here'} message="No loads in this queue." /></div>
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="ui-table min-w-[600px]">
          <thead><tr><th>Load</th><th>Method</th><th>Status</th><th className="text-right">Shipments</th><th className="text-right">Next</th></tr></thead>
          <tbody>
            {rows.map((l) => {
              const st = mapApiStatus(apiLoadStatusMap, l.status)
              return (
                <tr key={l.id} className="is-clickable" onClick={() => navigate(`/loads/${l.id}`)}>
                  <td className="cell-primary whitespace-nowrap font-semibold text-[var(--color-brand-link)]">{l.loadNumber}</td>
                  <td>{mapMethodLabel(l.method)}</td>
                  <td><StatusBadge label={st.label} variant={st.variant} /></td>
                  <td className="text-right tabular-nums">{l._count?.shipments ?? '—'}</td>
                  <td className="text-right"><Button size="sm" variant="secondary" onClick={(e) => { e.stopPropagation(); navigate(`/loads/${l.id}`) }}>Open load</Button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-3"><Pagination page={page} totalPages={query.data?.pagination.totalPages ?? 1} totalItems={query.data?.pagination.total ?? 0} pageSize={PAGE_SIZE} onPageChange={setPage} /></div>
    </div>
  )
}
