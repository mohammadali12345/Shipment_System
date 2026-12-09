import { Boxes, Clock, Download, MoreHorizontal, PackageOpen, Plus, Printer, Scale, Upload } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useUrlState } from '../../hooks/useUrlState'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { exportsApi } from '../../api/exports'
import { documentsApi } from '../../api/documents'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { Button } from '../../components/ui/Button'
import { DataTable, DataTableShell } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar, useActiveFilterCount } from '../../components/ui/FilterToolbar'
import { Pagination } from '../../components/ui/Pagination'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatCard } from '../../components/ui/StatCard'
import { ModuleInsight } from '../../components/ui/ModuleInsight'
import { WorkflowStrip } from '../../components/ui/WorkflowStrip'
import { useDashboardAnalytics } from '../../hooks/queries/useDashboard'
import { useCanOpen } from '../../config/useCanOpen'
import { apiStatus, receivingSegments, sumRows, uiStatus } from '../../lib/moduleStats'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useReceivings } from '../../hooks/queries/useReceivings'
import { useGoodsTypes } from '../../hooks/queries/useMasterData'
import { RemotePicker } from '../../components/forms/RemotePicker'
import { useMerchantPicker } from '../../hooks/queries/usePickerOptions'
import { ReceivingDetailDrawer } from './ReceivingDetailDrawer'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { apiReceivingStatusMap, mapApiStatus, mapReceivingStatusToApi } from '../../lib/apiStatusMaps'
import { formatDate, formatWeight, formatWeightKg } from '../../lib/formatters'
import { receivingStatusMap } from '../../lib/statusMaps'
import { ReceiveGoodsDrawer } from './ReceiveGoodsDrawer'
import { BulkActionBar } from '../../components/ui/BulkActionBar'
import { BulkConfirmModal, needsGoodsConfirmation, needsWeight, type BulkConfirmMode } from './BulkConfirmModal'
import { useQuickIntent } from '../../lib/useQuickIntent'

const PAGE_SIZE = 25 // large volumes: fewer page turns

export function TurkeyReceivingPage() {
  const { showToast } = useApp()
  const { can } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const prefill = location.state as { customerId?: string; merchantId?: string; merchantName?: string; merchantOrderId?: string; customerOrderId?: string } | null
  const prefillCustomerId = prefill?.customerId

  // Filters, page and the open goods entry live in the URL: Back keeps them, and /turkey-receiving?receiving=<id>
  // opens one entry directly (from an order, a customer, a queue or a dashboard alert).
  const [url, setUrl] = useUrlState({ q: '', status: 'all', merchant: 'all', goods: 'all', page: '1', receiving: '' }, { detailKeys: ['receiving'] })
  const search = url.q
  const setSearch = (v: string) => setUrl({ q: v })
  const statusFilter = url.status
  const setStatusFilter = (v: string) => setUrl({ status: v })
  const merchantFilter = url.merchant
  const setMerchantFilter = (v: string) => setUrl({ merchant: v })
  const goodsFilter = url.goods
  const setGoodsFilter = (v: string) => setUrl({ goods: v })
  const page = Math.max(1, Number(url.page) || 1)
  const setPage = (p: number) => setUrl({ page: String(p) })
  const [drawerOpen, setDrawerOpen] = useState(Boolean(prefillCustomerId))
  useEffect(() => {
    if (prefillCustomerId) setDrawerOpen(true)
  }, [prefillCustomerId])
  useQuickIntent('new', () => setDrawerOpen(true))
  const [menuId, setMenuId] = useState<string | null>(null)
  const viewReceivingId = url.receiving || null
  const setViewReceivingId = (id: string | null) => setUrl({ receiving: id ?? '' }, { push: Boolean(id) })

  const debouncedSearch = useDebouncedValue(search, 300)

  const canOpen = useCanOpen()
  const statsQuery = useDashboardAnalytics(30)
  const recRows = statsQuery.data?.receivings?.byStatus

  const receivingsQuery = useReceivings({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    status: mapReceivingStatusToApi(statusFilter),
    merchantId: merchantFilter === 'all' ? undefined : merchantFilter,
    goodsTypeId: goodsFilter === 'all' ? undefined : goodsFilter,
  })

  const { data: goodsTypes = [] } = useGoodsTypes()
  const { run: runDoc, loading: docLoading } = useAsyncAction()

  const rows = receivingsQuery.data?.data ?? []
  const pagination = receivingsQuery.data?.pagination
  const summary = receivingsQuery.data?.summary
  const totalPages = pagination?.totalPages ?? 1

  const activeFilterCount = useActiveFilterCount({ status: statusFilter, merchant: merchantFilter, goods: goodsFilter }) + (search ? 1 : 0)
  const tableKey = `${debouncedSearch}-${statusFilter}-${merchantFilter}-${goodsFilter}-${page}`

  // Bulk confirmation: only entries that still need a confirmation can be selected, on the page being shown.
  const canConfirm = can('receiving:write')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkMode, setBulkMode] = useState<BulkConfirmMode | null>(null)
  useEffect(() => { setSelectedIds(new Set()) }, [tableKey])
  const isSelectable = (r: (typeof rows)[number]) => needsWeight(r) || needsGoodsConfirmation(r)
  const selectableRows = rows.filter(isSelectable)
  // When the list refreshes, entries that no longer need confirming (confirmed here or elsewhere) leave the selection.
  const selectableKey = selectableRows.map((r) => r.id).join(',')
  useEffect(() => {
    const still = new Set(selectableKey.split(','))
    setSelectedIds((s) => ([...s].every((id) => still.has(id)) ? s : new Set([...s].filter((id) => still.has(id)))))
  }, [selectableKey])
  const selectedRows = rows.filter((r) => selectedIds.has(r.id))
  const allSelected = selectableRows.length > 0 && selectableRows.every((r) => selectedIds.has(r.id))
  const toggleOne = (id: string) => setSelectedIds((s) => {
    const next = new Set(s)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const toggleAll = () => setSelectedIds(allSelected ? new Set() : new Set(selectableRows.map((r) => r.id)))
  const weightCount = selectedRows.filter(needsWeight).length
  const goodsCount = selectedRows.filter(needsGoodsConfirmation).length

  const clearFilters = () => {
    setSearch('')
    setStatusFilter('all')
    setMerchantFilter('all')
    setGoodsFilter('all')
    setPage(1)
  }

  const handleCreateShipment = (row: (typeof rows)[number]) => {
    if (row.shipment) {
      showToast('A shipment already exists for this receiving.', 'info')
      return
    }
    if (row.status === 'INCOMPLETE') {
      showToast('This receiving is incomplete — confirm the weight before creating a shipment.', 'info')
      setViewReceivingId(row.id)
      return
    }
    navigate('/shipments/new', {
      state: { receivingId: row.id, customerId: row.customerId },
    })
  }

  const filterControls = (
    <>
      <FilterSelect label="Status" value={statusFilter} onChange={(v) => { setStatusFilter(v); setPage(1) }} options={[
        { value: 'all', label: 'All' },
        ...Object.entries(receivingStatusMap).map(([value, { label }]) => ({ value, label })),
      ]} />
      <div className="min-w-[200px]">
        <RemotePicker label="Merchant" value={merchantFilter === 'all' ? '' : merchantFilter} onChange={(id) => { setMerchantFilter(id || 'all'); setPage(1) }} useOptions={useMerchantPicker} clearLabel="All merchants" />
      </div>
      <FilterSelect label="Goods Type" value={goodsFilter} onChange={(v) => { setGoodsFilter(v); setPage(1) }} options={[{ value: 'all', label: 'All' }, ...goodsTypes.filter((g) => g.active).map((g) => ({ value: g.id, label: g.name }))]} />
    </>
  )

  if (receivingsQuery.isLoading && !receivingsQuery.data) {
    return (
      <div className="page-container">
        <TableSkeleton rows={8} />
      </div>
    )
  }

  if (receivingsQuery.isError && !receivingsQuery.data) {
    return (
      <div className="page-container">
        <p className="text-sm text-[var(--color-danger-text)]">
          {apiErrorMessage(receivingsQuery.error, 'Failed to load receiving records.')}
        </p>
      </div>
    )
  }

  return (
    <div className="page-container flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={<Upload className="size-4" />}
            disabled
            title="Requires configured client import template. Use Customers → Import for customer CSV."
          >
            Import CSV
          </Button>
          <Button variant="secondary" size="sm" icon={<Download className="size-4" />} disabled={docLoading} onClick={() => runDoc(() => exportsApi.receivings({
            search: debouncedSearch || undefined,
            status: mapReceivingStatusToApi(statusFilter),
            merchantId: merchantFilter === 'all' ? undefined : merchantFilter,
            goodsTypeId: goodsFilter === 'all' ? undefined : goodsFilter,
          }), 'Goods received export downloaded.')}>Export</Button>
          <Button variant="secondary" size="sm" icon={<Printer className="size-4" />} onClick={() => window.print()}>Print</Button>
        </div>
        <Button icon={<Plus className="size-4" />} onClick={() => setDrawerOpen(true)}>Receive Goods</Button>
      </div>

      <WorkflowStrip
        steps={[
          { key: 'receive', label: 'Receive goods', hint: 'Weigh, count and photograph', count: summary?.incompleteCount ?? null, current: true },
          { key: 'create', label: 'Create shipment', hint: 'From each receiving', count: summary?.waitingForShipment ?? null, to: canOpen('/shipments') ? '/shipments' : null },
          { key: 'load', label: 'Put on a load', hint: 'Air or sea', to: canOpen('/loads') ? '/loads' : null },
        ]}
        note="A receiving without a weight is incomplete and cannot become a shipment yet."
      />
      {recRows ? (
        <ModuleInsight
          title="Turkey warehouse"
          subtitle="Every receiving by state · click to filter"
          icon={PackageOpen}
          accent="ops"
          total={sumRows(recRows)}
          totalLabel="receivings on record"
          segments={receivingSegments(recRows, {
            active: apiStatus(statusFilter),
            hideEmpty: true,
            onPick: (st) => {
              setStatusFilter(uiStatus(st))
              setPage(1)
            },
          })}
          metrics={[
            { label: 'Still in the warehouse', value: sumRows(recRows, 'INCOMPLETE', 'RECEIVED', 'WAITING_FOR_SHIPMENT'), tone: 'warning' },
            { label: 'Shipped or on a load', value: sumRows(recRows, 'SHIPMENT_CREATED', 'ASSIGNED_TO_LOAD'), tone: 'success' },
          ]}
        />
      ) : null}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Received Today" value={summary?.receivedToday ?? 0} icon={PackageOpen} accent="ops" />
        <StatCard label="Incomplete (No Weight)" value={summary?.incompleteCount ?? 0} icon={Scale} accent="warning" />
        <StatCard label="Waiting for Shipment" value={summary?.waitingForShipment ?? 0} icon={Clock} accent="warning" />
        <StatCard label="Total Parcels" value={summary?.totalParcels ?? 0} icon={Boxes} accent="ops" />
        <StatCard label="Total Weight" value={`${formatWeightKg(summary?.totalWeightKg)} KG`} icon={Scale} accent="system" />
      </div>

      <DataTableShell>
        <div className="border-b border-[var(--color-border)] p-4">
          <FilterToolbar
            embedded
            search={search}
            onSearchChange={(v) => { setSearch(v); setPage(1) }}
            searchPlaceholder="Search customer, code, merchant, reference…"
            filters={filterControls}
            activeFilterCount={activeFilterCount}
            onClear={clearFilters}
          />
        </div>

        {canConfirm ? (
          <BulkActionBar count={selectedIds.size} label="selected" onClear={() => setSelectedIds(new Set())} className="m-4 mb-0">
            <Button size="sm" variant="secondary" disabled={weightCount === 0} onClick={() => setBulkMode('weight')}
              title={weightCount === 0 ? 'None of the selected entries is waiting for its weight.' : undefined}>
              Confirm weight ({weightCount})
            </Button>
            <Button size="sm" disabled={goodsCount === 0} onClick={() => setBulkMode('goods')}
              title={goodsCount === 0 ? 'Who pays the merchant is already confirmed for the selected entries.' : undefined}>
              Confirm who pays ({goodsCount})
            </Button>
          </BulkActionBar>
        ) : null}

        {rows.length === 0 ? (
          <EmptyState title="No receiving records" message="No records match your filters." action={
            <Button icon={<Plus className="size-4" />} onClick={() => setDrawerOpen(true)}>Receive Goods</Button>
          } />
        ) : (
          <>
            <DataTable animateKey={tableKey}>
              <table className="ui-table w-full min-w-[1100px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--color-border)]">
                    {canConfirm ? (
                      <th className="w-9 px-3 py-3">
                        <input
                          type="checkbox"
                          aria-label="Select all entries on this page that need confirming"
                          title="Select all entries on this page that need confirming"
                          disabled={selectableRows.length === 0}
                          checked={allSelected}
                          onChange={toggleAll}
                        />
                      </th>
                    ) : null}
                    {['Receiving #', 'Parcel #', 'Customer', 'Code', 'Merchant', 'Goods Type', 'Parcels', 'Weight', 'Goods value', 'Goods pay', 'Received', 'Created', 'Shipment', 'Status', ''].map((h) => (
                      <th key={h} className="px-3 py-3">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const st = mapApiStatus(apiReceivingStatusMap, r.status)
                    return (
                      <tr key={r.id} className="is-clickable border-b border-[var(--color-border)]" onClick={() => setViewReceivingId(r.id)}>
                        {canConfirm ? (
                          <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                            {isSelectable(r) ? (
                              <input type="checkbox" aria-label={`Select ${r.receivingNumber}`} checked={selectedIds.has(r.id)} onChange={() => toggleOne(r.id)} />
                            ) : null}
                          </td>
                        ) : null}
                        <td className="px-3 py-3 font-medium">{r.receivingNumber}</td>
                        <td className="px-3 py-3 tabular-nums text-[var(--color-text-secondary)]">#{r.customerParcelSeq}</td>
                        <td className="px-3 py-3">{r.customer.name}</td>
                        <td className="px-3 py-3">{r.customer.code}</td>
                        <td className="px-3 py-3">{r.merchant.name}</td>
                        <td className="px-3 py-3">{r.goodsType.name}</td>
                        <td className="px-3 py-3 tabular-nums">{r.parcels}</td>
                        <td className="px-3 py-3 tabular-nums">{formatWeight(r.weightKg)}</td>
                        <td className="px-3 py-3 tabular-nums">{r.goodsInvoiceValue} {r.goodsCurrency?.code ?? ''}</td>
                        <td className="px-3 py-3">{r.goodsPaymentStatus.replace(/_/g, ' ')}</td>
                        <td className="px-3 py-3">{formatDate(r.receivedAt)}</td>
                        <td className="px-3 py-3 text-[var(--color-text-secondary)]">{formatDate(r.createdAt)}</td>
                        <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                          {r.shipment ? (
                            <Link to={`/shipments/${r.shipment.id}`} className="text-[var(--color-brand-link)]">{r.shipment.shipmentNumber}</Link>
                          ) : r.status === 'INCOMPLETE' ? (
                            can('receiving:write') ? <Button size="sm" variant="secondary" onClick={() => { setViewReceivingId(r.id) }}>Confirm Weight</Button> : '—'
                          ) : can('shipments:write') ? (
                            <Button size="sm" onClick={() => handleCreateShipment(r)}>Create Shipment</Button>
                          ) : '—'}
                        </td>
                        <td className="px-3 py-3"><StatusBadge label={st.label} variant={st.variant} /></td>
                        <td className="px-3 py-3">
                          <ActionMenu open={menuId === r.id} onClose={() => setMenuId(null)} trigger={
                            <button type="button" aria-label="Receiving actions" onClick={(e) => { e.stopPropagation(); setMenuId(menuId === r.id ? null : r.id) }} className="rounded-[var(--radius-md)] p-1.5 hover:bg-[var(--color-surface-muted)]">
                              <MoreHorizontal className="size-4 text-[var(--color-text-muted)]" />
                            </button>
                          } items={[
                            { label: 'View', onClick: () => setViewReceivingId(r.id) },
                            ...(!r.shipment && r.status !== 'INCOMPLETE' ? [{ label: 'Create Shipment', onClick: () => handleCreateShipment(r) }] : []),
                            ...(r.status === 'INCOMPLETE' && can('receiving:write') ? [{ label: 'Confirm Weight', onClick: () => setViewReceivingId(r.id) }] : []),
                            { label: 'Print Packing List', onClick: () => runDoc(() => documentsApi.packingListPdf(r.id, true), 'Packing list opened for print.') },
                          ]} />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </DataTable>
            <Pagination page={page} totalPages={totalPages} onPageChange={setPage} totalItems={pagination?.total ?? rows.length} pageSize={PAGE_SIZE} />
          </>
        )}
      </DataTableShell>

      <ReceiveGoodsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        initialCustomerId={prefillCustomerId}
        initialMerchantId={prefill?.merchantId}
        initialMerchantName={prefill?.merchantName}
        initialMerchantOrderId={prefill?.merchantOrderId}
        initialCustomerOrderId={prefill?.customerOrderId}
        onSaved={() => showToast('Receiving record saved.', 'success')}
      />
      <BulkConfirmModal
        mode={bulkMode}
        rows={selectedRows}
        onClose={() => setBulkMode(null)}
        onDone={(ids) => setSelectedIds((s) => {
          const next = new Set(s)
          for (const id of ids) next.delete(id)
          return next
        })}
      />
      <ReceivingDetailDrawer
        receivingId={viewReceivingId}
        onClose={() => setViewReceivingId(null)}
      />
    </div>
  )
}
