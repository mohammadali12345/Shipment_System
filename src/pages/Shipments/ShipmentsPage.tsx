import { CustomerText } from '../../components/shared/CustomerText'
import { Download, Eye, MoreHorizontal, Package, PackageOpen, Pencil, PlaneTakeoff, Plus, Scale } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useUrlState } from '../../hooks/useUrlState'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { apiErrorMessage } from '../../api/client'
import { exportsApi } from '../../api/exports'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { BulkActionBar } from '../../components/ui/BulkActionBar'
import { Button } from '../../components/ui/Button'
import { DataTable, DataTableShell } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar, useActiveFilterCount } from '../../components/ui/FilterToolbar'
import { Pagination } from '../../components/ui/Pagination'
import { StatCard } from '../../components/ui/StatCard'
import { ModuleInsight } from '../../components/ui/ModuleInsight'
import { WorkflowStrip } from '../../components/ui/WorkflowStrip'
import { useDashboardAnalytics } from '../../hooks/queries/useDashboard'
import { useCanOpen } from '../../config/useCanOpen'
import { shipmentSegments, sumRows } from '../../lib/moduleStats'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useAssignShipmentsToLoad, useShipments } from '../../hooks/queries/useShipments'
import { useReceivings } from '../../hooks/queries/useReceivings'
import {
  apiShipmentStatusMap,
  mapApiStatus,
  mapMethodLabel,
  mapMethodToApi,
  mapShipmentStatusToApi,
} from '../../lib/apiStatusMaps'
import { formatWeightKg, formatDate } from '../../lib/formatters'
import { sumWeightsKg } from '../../lib/decimalMath'
import { cn } from '../../lib/cn'
import type { ApiShipmentListItem } from '../../api/types'
import { AddToLoadModal } from './AddToLoadModal'

const PAGE_SIZE = 25 // large volumes: fewer page turns

type SelectedMeta = { parcels: number; weightKg: string; method: 'AIR' | 'SEA' | 'LAND' }

export function ShipmentsPage() {
  const navigate = useNavigate()
  const { showToast } = useApp()
  const { can } = useAuth()
  const canCreate = can('shipments:write')
  const waitingGoodsQuery = useReceivings({ page: 1, pageSize: 1 }, { enabled: can('receiving:read') })
  const goodsWaiting = waitingGoodsQuery.data?.summary?.waitingForShipment ?? 0
  const assignToLoad = useAssignShipmentsToLoad()
  const { run: runExport, loading: exportLoading } = useAsyncAction()

  // Filters live in the URL: Back keeps them and links can open the list filtered (e.g. ?load=unassigned).
  const [url, setUrl] = useUrlState({ q: '', method: 'all', status: 'all', load: 'all', page: '1' })
  const search = url.q
  const setSearch = (v: string) => setUrl({ q: v })
  const methodFilter = url.method
  const setMethodFilter = (v: string) => setUrl({ method: v })
  const statusFilter = url.status
  const setStatusFilter = (v: string) => setUrl({ status: v })
  const loadFilter = url.load
  const setLoadFilter = (v: string) => setUrl({ load: v })
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [selectedMeta, setSelectedMeta] = useState<Map<string, SelectedMeta>>(new Map())
  const page = Math.max(1, Number(url.page) || 1)
  const setPage = (p: number) => setUrl({ page: String(p) })
  const [addToLoadOpen, setAddToLoadOpen] = useState(false)
  const [menuId, setMenuId] = useState<string | null>(null)

  const debouncedSearch = useDebouncedValue(search, 300)

  const canOpen = useCanOpen()
  const statsQuery = useDashboardAnalytics(30)
  const byStatus = statsQuery.data?.shipments?.byStatus

  const shipmentsQuery = useShipments({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    method: mapMethodToApi(methodFilter),
    status: mapShipmentStatusToApi(statusFilter),
    loadAssignment:
      loadFilter === 'all' ? undefined : (loadFilter as 'assigned' | 'unassigned'),
  })

  const shipments = shipmentsQuery.data?.data ?? []
  const pagination = shipmentsQuery.data?.pagination
  const summary = shipmentsQuery.data?.summary
  const totalPages = pagination?.totalPages ?? 1

  const kpis = useMemo(
    () => ({
      total: summary?.total ?? 0,
      unassigned: summary?.unassigned ?? 0,
      onTheWay: summary?.onTheWay ?? 0,
      totalWeight: summary?.totalWeightKg ?? '0',
    }),
    [summary],
  )

  const tableKey = `${debouncedSearch}-${methodFilter}-${statusFilter}-${loadFilter}-${page}`
  const activeFilterCount =
    useActiveFilterCount({ method: methodFilter, status: statusFilter, load: loadFilter }) +
    (search ? 1 : 0)

  const clearFilters = () => {
    setSearch('')
    setMethodFilter('all')
    setStatusFilter('all')
    setLoadFilter('all')
    setPage(1)
  }

  const filterControls = (
    <>
      <FilterSelect
        label="Method"
        value={methodFilter}
        onChange={(v) => {
          setMethodFilter(v)
          setPage(1)
        }}
        options={[
          { value: 'all', label: 'All' },
          { value: 'Air', label: 'Air' },
          { value: 'Sea', label: 'Sea' },
          { value: 'Land', label: 'Land' },
        ]}
      />
      <FilterSelect
        label="Status"
        value={statusFilter}
        onChange={(v) => {
          setStatusFilter(v)
          setPage(1)
        }}
        options={[
          { value: 'all', label: 'All Statuses' },
          ...Object.entries(apiShipmentStatusMap).map(([value, { label }]) => ({ value, label })),
        ]}
      />
      <FilterSelect
        label="Load"
        value={loadFilter}
        onChange={(v) => {
          setLoadFilter(v)
          setPage(1)
        }}
        options={[
          { value: 'all', label: 'All' },
          { value: 'assigned', label: 'Assigned' },
          { value: 'unassigned', label: 'Not Assigned' },
        ]}
      />
    </>
  )

  const selectedEntries = [...selectedMeta.values()]
  const selectedWeight = sumWeightsKg(selectedEntries.map((s) => s.weightKg))
  const selectedParcels = selectedEntries.reduce((sum, s) => sum + s.parcels, 0)
  const primaryMethod = selectedEntries[0]?.method ?? 'AIR'

  const upsertSelection = (shipment: ApiShipmentListItem, selected: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (selected) next.add(shipment.id)
      else next.delete(shipment.id)
      return next
    })
    setSelectedMeta((prev) => {
      const next = new Map(prev)
      if (selected) {
        next.set(shipment.id, {
          parcels: shipment.parcels,
          weightKg: shipment.weightKg,
          method: shipment.method,
        })
      } else {
        next.delete(shipment.id)
      }
      return next
    })
  }

  const toggleSelection = (shipment: ApiShipmentListItem) => {
    upsertSelection(shipment, !selectedIds.has(shipment.id))
  }

  const handleAssign = async (loadId: string, loadNumber: string) => {
    try {
      await assignToLoad.mutateAsync({ shipmentIds: [...selectedIds], loadId })
      showToast(`${selectedIds.size} shipment(s) assigned to ${loadNumber}.`, 'success')
      setSelectedIds(new Set())
      setSelectedMeta(new Map())
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to assign shipments.'), 'error')
    }
  }

  if (shipmentsQuery.isLoading && !shipmentsQuery.data) {
    return (
      <div className="page-container">
        <TableSkeleton rows={8} cols={10} />
      </div>
    )
  }

  if (shipmentsQuery.isError) {
    return (
      <div className="page-container">
        <p className="text-sm text-[var(--color-danger-text)]">
          {apiErrorMessage(shipmentsQuery.error, 'Failed to load shipments.')}
        </p>
      </div>
    )
  }

  return (
    <div className="page-container flex flex-col gap-5">
      {byStatus ? (
        <ModuleInsight
          title="Shipment journey"
          subtitle="Every shipment by stage · click a stage to filter"
          icon={Package}
          accent="ops"
          total={sumRows(byStatus)}
          totalLabel="shipments on record"
          segments={shipmentSegments(byStatus, {
            active: statusFilter,
            hideEmpty: true,
            onPick: (st) => {
              setStatusFilter(st)
              setPage(1)
            },
          })}
          metrics={[
            { label: 'Open by air', value: statsQuery.data?.shipments?.byMethod.find((m) => m.method === 'AIR')?.count ?? 0 },
            { label: 'Open by sea', value: statsQuery.data?.shipments?.byMethod.find((m) => m.method === 'SEA')?.count ?? 0 },
            { label: 'Delivered', value: sumRows(byStatus, 'DELIVERED'), tone: 'success' },
          ]}
        />
      ) : null}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total Shipments" value={kpis.total} icon={Package} accent="ops" />
        <StatCard label="Unassigned" value={kpis.unassigned} icon={PackageOpen} accent="warning" />
        <StatCard label="On the Way" value={kpis.onTheWay} icon={PlaneTakeoff} accent="transport" />
        <StatCard
          label="Total Weight"
          value={`${formatWeightKg(kpis.totalWeight)} KG`}
          icon={Scale}
          accent="system"
        />
      </div>

      <WorkflowStrip
        steps={[
          { key: 'receive', label: 'Receive goods', hint: 'Weigh and record in Turkey', to: canOpen('/turkey-receiving') ? '/turkey-receiving' : null },
          { key: 'create', label: 'Create shipment', hint: 'From a receiving', count: can('receiving:read') ? goodsWaiting : null, current: true },
          { key: 'load', label: 'Put on a load', hint: 'Air or sea', count: byStatus ? sumRows(byStatus, 'RECEIVED', 'WAITING_FOR_LOAD') : null, to: canOpen('/loads') ? '/loads' : null },
          { key: 'arrive', label: 'Arrive in Lebanon', hint: 'Check in and unload', to: canOpen('/lebanon-arrival') ? '/lebanon-arrival' : null },
        ]}
        note={
          goodsWaiting > 0
            ? `${goodsWaiting} ${goodsWaiting === 1 ? 'receiving is' : 'receivings are'} waiting for a shipment. Open the receiving and choose Create Shipment. Use New Shipment only for goods that were not received first.`
            : 'Shipments start from goods received in Turkey. Use New Shipment only for goods that were not received first.'
        }
        data-testid="shipment-howto"
      />

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="secondary"
          size="sm"
          icon={<Download className="size-4" />}
          disabled={exportLoading}
          onClick={() =>
            runExport(
              () =>
                exportsApi.shipments({
                  search: debouncedSearch || undefined,
                  method: mapMethodToApi(methodFilter),
                  status: mapShipmentStatusToApi(statusFilter),
                  loadAssignment:
                    loadFilter === 'all' ? undefined : (loadFilter as 'assigned' | 'unassigned'),
                }),
              'Shipments export downloaded.',
            )
          }
        >
          Export
        </Button>
        {canCreate ? (
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => navigate('/shipments/new')}>
            New Shipment
          </Button>
        ) : null}
      </div>

      <DataTableShell>
        <div className="flex flex-col gap-3 border-b border-[var(--color-border)] p-4">
          <BulkActionBar
            count={selectedIds.size}
            label="shipments selected"
            onClear={() => {
              setSelectedIds(new Set())
              setSelectedMeta(new Map())
            }}
          >
            <span className="text-[12px] text-[var(--color-info-text)]">
              {selectedParcels} parcels · {formatWeightKg(String(selectedWeight))} KG
            </span>
            <Button size="sm" onClick={() => setAddToLoadOpen(true)} disabled={selectedIds.size === 0}>
              Add to Load
            </Button>
          </BulkActionBar>

          <FilterToolbar
            embedded
            search={search}
            onSearchChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
            searchPlaceholder="Search shipments…"
            filters={filterControls}
            activeFilterCount={activeFilterCount}
            onClear={clearFilters}
          />
        </div>

        {shipments.length === 0 ? (
          activeFilterCount === 0 && !search ? (
            <EmptyState
              accent="ops"
              icon={Package}
              title="No shipments yet"
              message="Receive goods in Turkey first, then create a shipment from the receiving. Or create one directly if the goods were not received first."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  {can('receiving:read') ? (
                    <Button variant="secondary" onClick={() => navigate('/turkey-receiving')}>Go to Receiving</Button>
                  ) : null}
                  {canCreate ? <Button icon={<Plus className="size-4" />} onClick={() => navigate('/shipments/new')}>New Shipment</Button> : null}
                </div>
              }
            />
          ) : (
            <EmptyState title="No shipments found" message="Try adjusting your search or filters." />
          )
        ) : (
          <DataTable animateKey={tableKey}>
            <table className="ui-table w-full min-w-[900px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-muted)]">
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      checked={shipments.length > 0 && shipments.every((s) => selectedIds.has(s.id))}
                      onChange={() => {
                        const allSelected = shipments.every((s) => selectedIds.has(s.id))
                        shipments.forEach((s) => upsertSelection(s, !allSelected))
                      }}
                      aria-label="Select all"
                    />
                  </th>
                  <th className="px-4 py-3 font-semibold text-[var(--color-text-muted)]">Shipment</th>
                  <th className="px-4 py-3 font-semibold text-[var(--color-text-muted)]">Customer</th>
                  <th className="px-4 py-3 font-semibold text-[var(--color-text-muted)]">Goods</th>
                  <th className="px-4 py-3 font-semibold text-[var(--color-text-muted)]">Merchant</th>
                  <th className="px-4 py-3 font-semibold text-[var(--color-text-muted)]">Parcels</th>
                  <th className="px-4 py-3 font-semibold text-[var(--color-text-muted)]">Weight</th>
                  <th className="px-4 py-3 font-semibold text-[var(--color-text-muted)]">Method</th>
                  <th className="px-4 py-3 font-semibold text-[var(--color-text-muted)]">Load</th>
                  <th className="px-4 py-3 font-semibold text-[var(--color-text-muted)]">Created</th>
                  <th className="px-4 py-3 font-semibold text-[var(--color-text-muted)]">Status</th>
                  <th className="w-10 px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {shipments.map((s) => {
                  const st = mapApiStatus(apiShipmentStatusMap, s.status)
                  return (
                    <tr
                      key={s.id}
                      className={cn(
                        'is-clickable border-b border-[var(--color-border)]',
                        selectedIds.has(s.id) && 'bg-[var(--color-info-bg)]/30',
                      )}
                      onClick={() => navigate(`/shipments/${s.id}`)}
                    >
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select shipment ${s.shipmentNumber ?? ''}`.trim()}
                          checked={selectedIds.has(s.id)}
                          onChange={() => toggleSelection(s)}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <Link to={`/shipments/${s.id}`} className="font-medium text-[var(--color-brand-link)] hover:underline">
                          {s.shipmentNumber}
                        </Link>
                      </td>
                      <td className="px-4 py-3"><CustomerText customer={s.customer} /></td>
                      <td className="px-4 py-3">{s.goodsType?.name ?? '—'}</td>
                      <td className="px-4 py-3">{s.merchant?.name ?? '—'}</td>
                      <td className="px-4 py-3">{s.parcels}</td>
                      <td className="px-4 py-3">{formatWeightKg(s.weightKg)} KG</td>
                      <td className="px-4 py-3">{mapMethodLabel(s.method)}</td>
                      <td className="px-4 py-3">{s.load?.loadNumber ?? 'Not Assigned'}</td>
                      <td className="px-4 py-3 text-[var(--color-text-secondary)]">{formatDate(s.createdAt)}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge label={st.label} variant={st.variant} />
                          {s.archivedAt ? <StatusBadge label="Archived" variant="neutral" /> : null}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <ActionMenu
                          open={menuId === s.id}
                          onClose={() => setMenuId(null)}
                          trigger={
                            <button
                              type="button"
                              aria-label="Shipment actions"
                              onClick={(e) => {
                                e.stopPropagation()
                                setMenuId(prev => prev === s.id ? null : s.id)
                              }}
                              className="rounded-[var(--radius-md)] p-1 hover:bg-[var(--color-surface-muted)]"
                            >
                              <MoreHorizontal className="size-4 text-[var(--color-text-muted)]" />
                            </button>
                          }
                          items={[
                            {
                              label: 'View',
                              icon: Eye,
                              onClick: () => {
                                setMenuId(null)
                                navigate(`/shipments/${s.id}`)
                              },
                            },
                            {
                              label: 'Edit',
                              icon: Pencil,
                              onClick: () => {
                                setMenuId(null)
                                navigate(`/shipments/${s.id}`, { state: { openEdit: true } })
                              },
                            },
                            ...(!s.archivedAt
                              ? [
                                  {
                                    label: 'Add to Load',
                                    onClick: () => {
                                      upsertSelection(s, true)
                                      setAddToLoadOpen(true)
                                    },
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </DataTable>
        )}

        <Pagination
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
          totalItems={pagination?.total ?? 0}
          pageSize={PAGE_SIZE}
        />
      </DataTableShell>

      <AddToLoadModal
        open={addToLoadOpen}
        onClose={() => setAddToLoadOpen(false)}
        shipmentIds={[...selectedIds]}
        primaryMethod={primaryMethod}
        totalWeightKg={String(selectedWeight)}
        onAssign={handleAssign}
        assigning={assignToLoad.isPending}
      />
    </div>
  )
}
