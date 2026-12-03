import { Truck } from 'lucide-react'
import { Activity, Download, MoreHorizontal, Package, PlaneTakeoff, Plus, Ship } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useUrlState } from '../../hooks/useUrlState'
import { useNavigate } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import type { CreateLoadInput } from '../../api/loads'
import { useApp } from '../../app/providers/AppProvider'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { Button, IconButton } from '../../components/ui/Button'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FilterToolbar, useActiveFilterCount } from '../../components/ui/FilterToolbar'
import { Pagination } from '../../components/ui/Pagination'
import { Segmented } from '../../components/ui/Segmented'
import { StatCard } from '../../components/ui/StatCard'
import { ModuleInsight } from '../../components/ui/ModuleInsight'
import { useDashboardAnalytics } from '../../hooks/queries/useDashboard'
import { apiStatus, countFor, loadSegments, sumRows, uiStatus } from '../../lib/moduleStats'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { LifecycleRail, LOAD_LIFECYCLE, MethodChip } from '../../components/ui/ShipmentVisuals'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { TabPanel, Tabs } from '../../components/ui/Tabs'
import { cardAccentVars } from '../../lib/accents'
import { cn } from '../../lib/cn'
import type { LoadStatus } from '../../data/types/entities'
import { exportsApi } from '../../api/exports'
import { useCreateLoad, useLoads } from '../../hooks/queries/useLoads'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import {
  apiLoadStatusMap,
  mapLoadStatusToApi,
  mapMethodLabel,
  mapMethodToApi,
} from '../../lib/apiStatusMaps'
import { formatDate } from '../../lib/formatters'
import { CreateLoadDrawer } from './CreateLoadDrawer'

const PAGE_SIZE = 25

type MethodTab = 'all' | 'Air' | 'Sea' | 'Land'

const METHOD_ICONS = { all: Package, Air: PlaneTakeoff, Sea: Ship, Land: Truck } as const

const STATUS_TABS: { value: LoadStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'All Statuses' },
  { value: 'preparing', label: 'Preparing' },
  { value: 'loading', label: 'Loading' },
  { value: 'on-the-way', label: 'On the Way' },
  { value: 'arrived', label: 'Arrived' },
]

export function LoadsPage() {
  const navigate = useNavigate()
  const { showToast } = useApp()

  const [url, setUrl] = useUrlState({ method: 'all', status: 'all', q: '', page: '1' })
  const methodTab = url.method as MethodTab
  const setMethodTab = (v: MethodTab) => setUrl({ method: v })
  const statusPill = url.status as LoadStatus | 'all'
  const setStatusPill = (v: LoadStatus | 'all') => setUrl({ status: v })
  const search = url.q
  const setSearch = (v: string) => setUrl({ q: v })
  const page = Math.max(1, Number(url.page) || 1)
  const setPage = (p: number) => setUrl({ page: String(p) })
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [menuId, setMenuId] = useState<string | null>(null)

  const debouncedSearch = useDebouncedValue(search, 300)

  const statsQuery = useDashboardAnalytics(30)
  const loadRows = statsQuery.data?.loads?.byStatus

  const loadsQuery = useLoads({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    method: mapMethodToApi(methodTab),
    status: mapLoadStatusToApi(statusPill),
  })

  const createLoad = useCreateLoad()
  const { run: runExport, loading: exportLoading } = useAsyncAction()

  const loads = loadsQuery.data?.data ?? []
  const summary = loadsQuery.data?.summary
  const pagination = loadsQuery.data?.pagination
  const totalPages = pagination?.totalPages ?? 1

  const activeFilters = useActiveFilterCount({ method: methodTab, status: statusPill, search })

  const kpis = useMemo(
    () => ({
      total: summary?.total ?? 0,
      air: summary?.air ?? 0,
      sea: summary?.sea ?? 0,
      land: (summary as { land?: number } | undefined)?.land ?? 0,
      active: summary?.active ?? 0,
    }),
    [summary],
  )

  const tableKey = `${methodTab}-${statusPill}-${debouncedSearch}-${page}`

  const handleCreateLoad = (input: CreateLoadInput) => {
    createLoad.mutate(input, {
      onSuccess: (load) => {
        showToast(`Load ${load.loadNumber} created successfully.`, 'success')
        setDrawerOpen(false)
      },
      onError: (error) => {
        showToast(apiErrorMessage(error, 'Failed to create load.'), 'error')
      },
    })
  }

  const clearFilters = () => {
    setSearch('')
    setMethodTab('all')
    setStatusPill('all')
    setPage(1)
  }

  return (
    <div className="page-container flex flex-col gap-5">
      {loadRows ? (
        <ModuleInsight
          title="Load pipeline"
          subtitle="Every load by stage · click a stage to filter"
          icon={PlaneTakeoff}
          accent="transport"
          total={sumRows(loadRows)}
          totalLabel="loads on record"
          segments={loadSegments(loadRows, {
            active: apiStatus(statusPill),
            hideEmpty: true,
            onPick: (st) => {
              setStatusPill(uiStatus(st) as LoadStatus | 'all')
              setPage(1)
            },
          })}
          metrics={[
            { label: 'Being prepared or loaded', value: sumRows(loadRows, 'PREPARING', 'LOADING'), tone: 'warning' },
            { label: 'In transit', value: sumRows(loadRows, 'ON_THE_WAY') },
            { label: 'In Lebanon, not closed', value: sumRows(loadRows, 'ARRIVED', 'UNLOADING', 'READY_FOR_DELIVERY') },
          ]}
        />
      ) : null}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total Loads" value={kpis.total} icon={Package} accent="transport" />
        <StatCard label="Air Loads" value={kpis.air} icon={PlaneTakeoff} accent="transport" />
        <StatCard label="Sea Loads" value={kpis.sea} icon={Ship} accent="ops" />
        <StatCard label="Active Loads" value={kpis.active} icon={Activity} accent="delivery" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Filter by shipping method"
          value={methodTab}
          onChange={(value) => {
            setMethodTab(value)
            setPage(1)
          }}
          options={[
            { value: 'all', label: 'All', icon: METHOD_ICONS.all, count: kpis.total },
            { value: 'Air', label: 'Air', icon: METHOD_ICONS.Air, count: kpis.air },
            { value: 'Sea', label: 'Sea', icon: METHOD_ICONS.Sea, count: kpis.sea },
            { value: 'Land', label: 'Land', icon: METHOD_ICONS.Land, count: kpis.land },
          ]}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={<Download className="size-4" />}
            disabled={exportLoading}
            onClick={() =>
              runExport(
                () =>
                  exportsApi.loads({
                    search: debouncedSearch || undefined,
                    method: mapMethodToApi(methodTab),
                    status: mapLoadStatusToApi(statusPill),
                  }),
                'Loads export downloaded.',
              )
            }
          >
            Export
          </Button>
          <Button icon={<Plus className="size-4" />} onClick={() => setDrawerOpen(true)}>
            Create Load
          </Button>
        </div>
      </div>

      <Tabs
        items={STATUS_TABS.map((t) => ({ ...t, count: countFor(loadRows, t.value) }))}
        value={statusPill}
        onChange={(value) => {
          setStatusPill(value)
          setPage(1)
        }}
      />

      <TabPanel tabKey={`${methodTab}-${statusPill}`}>
        <div className="ui-card overflow-hidden" style={cardAccentVars('transport')}>
          <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-inset)] p-4">
            <FilterToolbar
              embedded
              search={search}
              onSearchChange={(value) => {
                setSearch(value)
                setPage(1)
              }}
              searchPlaceholder="Search loads…"
              activeFilterCount={activeFilters + (search ? 1 : 0)}
              onClear={clearFilters}
            />
          </div>

          {loadsQuery.isLoading && !loadsQuery.data ? (
            <TableSkeleton rows={8} cols={11} />
          ) : loads.length === 0 ? (
            <EmptyState
              title="No loads found"
              message="Try adjusting your search or filters."
              icon={PlaneTakeoff}
              accent="transport"
              action={
                activeFilters + (search ? 1 : 0) > 0 ? (
                  <Button variant="secondary" size="sm" onClick={clearFilters}>
                    Clear all
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <DataTable animateKey={tableKey}>
                <table className="ui-table w-full min-w-[1000px] text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--color-border)]">
                      <th className="px-4 py-3">Load</th>
                      <th className="px-4 py-3">Method</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Customers</th>
                      <th className="px-4 py-3">Shipments</th>
                      <th className="px-4 py-3">Weight</th>
                      <th className="px-4 py-3">Departure</th>
                      <th className="px-4 py-3">Arrival</th>
                      <th className="px-4 py-3">Created</th>
                      <th className="col-numeric px-4 py-3">Shipping Income</th>
                      <th className="col-numeric px-4 py-3">Profit</th>
                      <th className="col-actions w-10 px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {loads.map((load) => {
                      const st = apiLoadStatusMap[load.status] ?? {
                        label: load.status.replace(/_/g, ' '),
                        variant: 'partial' as const,
                      }
                      return (
                        <tr
                          key={load.id}
                          className="is-clickable border-b border-[var(--color-border)]"
                          onClick={() => navigate(`/loads/${load.id}`)}
                        >
                          <td className="px-4 py-3">
                            <div className="flex flex-col gap-1">
                              <span className="cell-primary">{load.loadNumber}</span>
                              <LifecycleRail
                                steps={LOAD_LIFECYCLE}
                                current={st.label.toLowerCase().replace(/\s+/g, '-')}
                                accent="transport"
                                label={`Load stage: ${st.label}`}
                              />
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <MethodChip method={mapMethodLabel(load.method)} />
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge label={st.label} variant={st.variant} animateChange />
                          </td>
                          <td className="px-4 py-3 text-[var(--color-text-faint)]">—</td>
                          <td className="px-4 py-3 text-[var(--color-text-secondary)]">
                            {load._count?.shipments ?? 0}
                          </td>
                          <td className="px-4 py-3 text-[var(--color-text-faint)]">—</td>
                          <td className="px-4 py-3 text-[var(--color-text-secondary)]">
                            {formatDate(load.departureDate)}
                          </td>
                          <td className="px-4 py-3 text-[var(--color-text-secondary)]">
                            {formatDate(load.estimatedArrivalDate)}
                          </td>
                          <td className="px-4 py-3 text-[var(--color-text-secondary)]">{formatDate(load.createdAt)}</td>
                          <td className="amount col-numeric px-4 py-3 tabular-nums text-[var(--color-text-faint)]">
                            —
                          </td>
                          <td className="amount col-numeric px-4 py-3 tabular-nums text-[var(--color-text-faint)]">
                            —
                          </td>
                          <td className="col-actions px-4 py-3" onClick={(e) => e.stopPropagation()}>
                            <ActionMenu
                              open={menuId === load.id}
                              onClose={() => setMenuId(null)}
                              className={cn('row-actions', menuId === load.id && 'is-open')}
                              trigger={
                                <IconButton
                                  label="Load actions"
                                  tooltip={false}
                                  onClick={() => setMenuId(menuId === load.id ? null : load.id)}
                                >
                                  <MoreHorizontal className="size-4" />
                                </IconButton>
                              }
                              items={[
                                { label: 'View Details', onClick: () => navigate(`/loads/${load.id}`) },
                                { label: 'Edit Load', onClick: () => navigate(`/loads/${load.id}`, { state: { editLoad: true } }) },
                              ]}
                            />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </DataTable>
              {totalPages > 1 && (
                <Pagination
                  page={page}
                  totalPages={totalPages}
                  onPageChange={setPage}
                  totalItems={pagination?.total ?? 0}
                  pageSize={PAGE_SIZE}
                />
              )}
            </>
          )}
        </div>
      </TabPanel>

      <CreateLoadDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onSubmit={handleCreateLoad}
        submitting={createLoad.isPending}
      />
    </div>
  )
}
