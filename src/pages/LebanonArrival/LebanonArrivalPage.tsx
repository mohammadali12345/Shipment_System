import { CustomerText } from '../../components/shared/CustomerText'
import { MapPinned, MoreHorizontal, PackageCheck, PlaneTakeoff, Truck } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { documentsApi } from '../../api/documents'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { AssignDriverModal } from '../../components/shared/AssignDriverModal'
import { BulkActionBar } from '../../components/ui/BulkActionBar'
import { Button } from '../../components/ui/Button'
import { DataTable, DataTableShell } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar, useActiveFilterCount } from '../../components/ui/FilterToolbar'
import { Pagination } from '../../components/ui/Pagination'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { SectionHeading } from '../../components/ui/Card'
import { StatCard } from '../../components/ui/StatCard'
import { WorkflowStrip } from '../../components/ui/WorkflowStrip'
import { useCanOpen } from '../../config/useCanOpen'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { useDeliveries } from '../../hooks/queries/useDeliveries'
import { RemotePicker } from '../../components/forms/RemotePicker'
import { useAllDrivers, useLoadSearch } from '../../hooks/queries/usePickerOptions'
import { useLoads } from '../../hooks/queries/useLoads'
import { ArrivalLoads } from './ArrivalLoads'
import { useAreas } from '../../hooks/queries/useMasterData'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import {
  apiDeliveryStatusMap,
  mapApiStatus,
  mapDeliveryStatusToApi,
} from '../../lib/apiStatusMaps'
import { cn } from '../../lib/cn'
import { deliveryStatusMap } from '../../lib/deliveryMaps'
import { formatMoney, formatWeightKg } from '../../lib/formatters'

const PAGE_SIZE = 25 // large volumes: fewer page turns

export function LebanonArrivalPage() {
  const { showToast } = useApp()
  // P0-7: only people the API lets assign drivers see Assign Driver.
  const canAssign = useAuth().can('deliveries:assign')
  const navigate = useNavigate()

  const [search, setSearch] = useState('')
  const [loadFilter, setLoadFilter] = useState('all')
  const [areaFilter, setAreaFilter] = useState('all')
  const [driverFilter, setDriverFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [page, setPage] = useState(1)
  const [assignOpen, setAssignOpen] = useState(false)
  const [menuId, setMenuId] = useState<string | null>(null)
  const { run: runDoc, loading: docLoading } = useAsyncAction()

  const printDriverSheet = () => {
    if (driverFilter === 'all' || driverFilter === 'unassigned') {
      showToast('Select an assigned driver to print a delivery sheet.', 'info')
      return
    }
    void runDoc(() => documentsApi.driverDeliverySheetPdf(driverFilter, {}, true), 'Delivery sheet opened for print.')
  }

  const debouncedSearch = useDebouncedValue(search, 300)

  const canOpen = useCanOpen()
  const deliveriesQuery = useDeliveries({
    view: 'arrival',
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    loadId: loadFilter === 'all' ? undefined : loadFilter,
    areaId: areaFilter === 'all' ? undefined : areaFilter,
    driverId: driverFilter !== 'all' && driverFilter !== 'unassigned' ? driverFilter : undefined,
    assignment: driverFilter === 'unassigned' ? 'unassigned' : undefined,
    status: mapDeliveryStatusToApi(statusFilter),
  })

  const comingCountQuery = useLoads({ status: 'ON_THE_WAY', pageSize: 1 })
  const waitingCountQuery = useLoads({ status: 'ARRIVED', arrivalProcessed: false, pageSize: 1 })
  const doneCountQuery = useLoads({ arrivalProcessed: true, pageSize: 1 })
  const { data: areas = [] } = useAreas()
  const { data: drivers = [] } = useAllDrivers()

  const rows = deliveriesQuery.data?.data ?? []
  const pagination = deliveriesQuery.data?.pagination
  const summary = deliveriesQuery.data?.summary
  const totalPages = pagination?.totalPages ?? 1


  const tableKey = `${debouncedSearch}-${loadFilter}-${areaFilter}-${driverFilter}-${statusFilter}-${page}`
  const activeFilterCount =
    useActiveFilterCount({
      load: loadFilter,
      area: areaFilter,
      driver: driverFilter,
      status: statusFilter,
    }) + (search ? 1 : 0)

  const clearFilters = () => {
    setSearch('')
    setLoadFilter('all')
    setAreaFilter('all')
    setDriverFilter('all')
    setStatusFilter('all')
    setPage(1)
  }

  const filterControls = (
    <>
      <div className="min-w-[200px]">
        <RemotePicker
          label="Load"
          value={loadFilter === 'all' ? '' : loadFilter}
          onChange={(id) => {
            setLoadFilter(id || 'all')
            setPage(1)
          }}
          useOptions={useLoadSearch}
          clearLabel="All loads"
        />
      </div>
      <FilterSelect
        label="Area"
        value={areaFilter}
        onChange={(v) => {
          setAreaFilter(v)
          setPage(1)
        }}
        options={[
          { value: 'all', label: 'All Areas' },
          ...areas.filter((a) => a.active).map((a) => ({ value: a.id, label: a.name })),
        ]}
      />
      <FilterSelect
        label="Driver"
        value={driverFilter}
        onChange={(v) => {
          setDriverFilter(v)
          setPage(1)
        }}
        options={[
          { value: 'all', label: 'All' },
          { value: 'unassigned', label: 'Unassigned' },
          ...drivers.map((d) => ({ value: d.id, label: d.name })),
        ]}
      />
      <FilterSelect
        label="Delivery Status"
        value={statusFilter}
        onChange={(v) => {
          setStatusFilter(v)
          setPage(1)
        }}
        options={[
          { value: 'all', label: 'All' },
          ...Object.entries(deliveryStatusMap).map(([value, { label }]) => ({ value, label })),
        ]}
      />
    </>
  )

  const kpis = {
    coming: comingCountQuery.data?.pagination?.total ?? 0,
    waiting: waitingCountQuery.data?.pagination?.total ?? 0,
    checkedIn: doneCountQuery.data?.pagination?.total ?? 0,
    ready: summary?.ready ?? 0,
  }

  if (deliveriesQuery.isLoading && !deliveriesQuery.data) {
    return (
      <div className="page-container">
        <TableSkeleton rows={6} />
      </div>
    )
  }

  if (deliveriesQuery.isError) {
    return (
      <div className="page-container">
        <p className="text-sm text-[var(--color-danger-text)]">
          {apiErrorMessage(deliveriesQuery.error, 'Failed to load arrival deliveries.')}
        </p>
      </div>
    )
  }

  return (
    <div className="page-container flex flex-col gap-5">
      <WorkflowStrip
        steps={[
          { key: 'way', label: 'On the way', hint: 'Air or sea', count: kpis.coming, to: canOpen('/loads') ? '/loads' : null },
          { key: 'check', label: 'Check in', hint: 'Count parcels on arrival', count: kpis.waiting, current: true },
          { key: 'unload', label: 'Unload and get ready', hint: 'Ready for delivery' },
          { key: 'dist', label: 'Hand to drivers', hint: 'At the depot', to: canOpen('/warehouse-distribution') ? '/warehouse-distribution' : null },
        ]}
        note="Shipping is charged to customers when a load arrives. Drivers can only take deliveries once the load is Ready for Delivery."
      />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Loads on the Way" value={kpis.coming} icon={PlaneTakeoff} accent="transport" />
        <StatCard label="Waiting to Check In" value={kpis.waiting} icon={MapPinned} accent="warning" />
        <StatCard label="Loads Checked In" value={kpis.checkedIn} icon={PackageCheck} accent="transport" />
        <StatCard label="Ready for Delivery" value={kpis.ready} icon={Truck} accent="delivery" />
      </div>

      <ArrivalLoads />

      <div>
        <SectionHeading label="Arrived Shipments" accent="delivery" />
        <p className="mt-2 text-[12.5px] text-[var(--color-text-muted)]">Give each delivery to a driver. Shipments show here after their load is marked as arrived.</p>
      </div>

      <DataTableShell>
        <div className="flex flex-col gap-3 border-b border-[var(--color-border)] p-4">
          <BulkActionBar count={selectedIds.size} label="shipments selected" onClear={() => setSelectedIds(new Set())}>
            <Button variant="secondary" size="sm" disabled={docLoading} onClick={printDriverSheet}>
              Print Delivery Sheet
            </Button>
            {canAssign ? (
              <Button size="sm" onClick={() => setAssignOpen(true)}>
                Assign Driver
              </Button>
            ) : null}
          </BulkActionBar>
          <FilterToolbar
            embedded
            search={search}
            onSearchChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
            searchPlaceholder="Search arrived shipment codes, client tags, phone…"
            filters={filterControls}
            activeFilterCount={activeFilterCount}
            onClear={clearFilters}
          />
        </div>

        {rows.length === 0 ? (
          <EmptyState
            accent="delivery"
            icon={Truck}
            title="No arrived shipments yet"
            message="When a load is marked as arrived, each of its shipments appears here, ready for a driver."
          />
        ) : null}
        <DataTable animateKey={tableKey}>
          <table className="ui-table w-full min-w-[1000px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-muted)]">
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    aria-label="Select all deliveries on this page"
                    checked={rows.length > 0 && rows.every((d) => selectedIds.has(d.id))}
                    onChange={() => {
                      const ids = rows.map((d) => d.id)
                      const all = ids.every((id) => selectedIds.has(id))
                      setSelectedIds(all ? new Set() : new Set(ids))
                    }}
                  />
                </th>
                {['Shipment #', 'Customer', 'Phone', 'Area', 'Parcels', 'Weight', 'Amount Due', 'Driver', 'Status', ''].map((h) => (
                  <th key={h} className="px-4 py-3 font-semibold text-[var(--color-text-muted)]">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => {
                const st = mapApiStatus(apiDeliveryStatusMap, d.deliveryStatus)
                const currencyCode = d.currency.code
                const shipmentId = d.shipmentId ?? d.shipment?.id
                return (
                  <tr
                    key={d.id}
                    className={cn(
                      'border-b border-[var(--color-border)]',
                      selectedIds.has(d.id) ? 'bg-[var(--color-info-bg)]/30' : 'is-clickable',
                    )}
                    onClick={() => { if (shipmentId) navigate(`/shipments/${shipmentId}`) }}
                  >
                    <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label="Select this delivery"
                        checked={selectedIds.has(d.id)}
                        onChange={() => {
                          setSelectedIds((prev) => {
                            const n = new Set(prev)
                            n.has(d.id) ? n.delete(d.id) : n.add(d.id)
                            return n
                          })
                        }}
                      />
                    </td>
                    <td className="px-4 py-3 font-medium">
                      {shipmentId ? (
                        <Link to={`/shipments/${shipmentId}`} className="text-[var(--color-brand-link)] hover:underline">
                          {d.shipment?.shipmentNumber ?? '—'}
                        </Link>
                      ) : (
                        d.shipment?.shipmentNumber ?? '—'
                      )}
                    </td>
                    <td className="px-4 py-3"><CustomerText customer={d.customer} /></td>
                    <td className="px-4 py-3">{d.customerPhoneSnapshot ?? d.customer?.phone ?? '—'}</td>
                    <td className="px-4 py-3">{d.area?.name ?? '—'}</td>
                    <td className="px-4 py-3">{d.shipment?.parcels ?? '—'}</td>
                    <td className="px-4 py-3">{formatWeightKg(d.shipment?.weightKg)} KG</td>
                    <td className="px-4 py-3">{formatMoney(d.amountDue, currencyCode)}</td>
                    <td className="px-4 py-3">{d.driver?.name ?? 'Not Assigned'}</td>
                    <td className="px-4 py-3">
                      <StatusBadge label={st.label} variant={st.variant} />
                    </td>
                    <td className="px-4 py-3">
                      <ActionMenu
                        open={menuId === d.id}
                        onClose={() => setMenuId(null)}
                        trigger={
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setMenuId(menuId === d.id ? null : d.id) }}
                            className="rounded-[var(--radius-md)] p-1.5 hover:bg-[var(--color-surface-muted)]"
                            aria-label="Delivery actions"
                          >
                            <MoreHorizontal className="size-4 text-[var(--color-text-muted)]" />
                          </button>
                        }
                        items={[
                          ...(canAssign ? [{
                            label: 'Assign Driver',
                            onClick: () => {
                              setSelectedIds(new Set([d.id]))
                              setAssignOpen(true)
                            },
                          }] : []),
                          ...(shipmentId
                            ? [{ label: 'View Shipment', onClick: () => navigate(`/shipments/${shipmentId}`) }]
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
        <Pagination
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
          totalItems={pagination?.total ?? rows.length}
          pageSize={PAGE_SIZE}
        />
      </DataTableShell>

      <AssignDriverModal
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        deliveryIds={[...selectedIds]}
        onAssigned={() => {
          showToast('Driver assigned.', 'success')
          setSelectedIds(new Set())
        }}
      />
    </div>
  )
}
