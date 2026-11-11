import { Archive, ArchiveRestore, ClipboardList, Eye, MoreHorizontal, Pencil, Plus, Trash2, Truck, UserCheck, Users } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../../app/providers/AppProvider'
import { gateRecordItems } from '../../lib/recordMenu'
import { apiErrorMessage } from '../../api/client'
import { driversApi } from '../../api/drivers'
import { Modal } from '../../components/ui/Modal'
import { queryKeys } from '../../hooks/queries/keys'
import type { ApiDriverListItem } from '../../api/types'
import { documentsApi } from '../../api/documents'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { Button } from '../../components/ui/Button'
import { DataTable, DataTableShell } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar, useActiveFilterCount } from '../../components/ui/FilterToolbar'
import { Pagination } from '../../components/ui/Pagination'
import { StatCard } from '../../components/ui/StatCard'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { useCreateDriver, useDriversList } from '../../hooks/queries/useDrivers'
import { EditDriverDrawer } from './EditDriverDrawer'
import { useAccounts } from '../../hooks/queries/useAccounts'
import { useAuth } from '../../app/providers/AuthProvider'
import { isPositiveDecimal, formatDate } from '../../lib/formatters'
import { SettleAccountModal, type SettleAccountTarget } from '../Settlements/SettleAccountModal'
import type { ApiAccountListItem } from '../../api/types'
import { useAreas } from '../../hooks/queries/useMasterData'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { apiDriverStatusMap, mapApiStatus, mapDriverStatusToApi } from '../../lib/apiStatusMaps'
import { formatMoney } from '../../lib/formatters'
import { AddDriverDrawer } from './AddDriverDrawer'

const PAGE_SIZE = 25

function formatByCurrency(items: Array<{ code: string; amount: string }> | undefined): string {
  if (!items?.length) return '—'
  return items.map((item) => formatMoney(item.amount, item.code)).join(' · ')
}

export function DriversPage() {
  const navigate = useNavigate()
  const { showToast } = useApp()
  const { data: areas = [] } = useAreas()

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('active')
  const [areaFilter, setAreaFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editDriver, setEditDriver] = useState<ApiDriverListItem | null>(null)
  const [menuId, setMenuId] = useState<string | null>(null)
  const { run: runDoc } = useAsyncAction()
  const { can } = useAuth()
  const canWrite = can('drivers:write')
  const rights = { archive: can('records:archive'), delete: can('records:delete') }
  const queryClient = useQueryClient()
  const [driverConfirm, setDriverConfirm] = useState<
    | { type: 'deactivate'; driver: ApiDriverListItem }
    | { type: 'restore'; driver: ApiDriverListItem }
    | { type: 'delete'; driver: ApiDriverListItem; blockers: string[] }
    | null
  >(null)

  const updateDriver = useMutation({
    mutationFn: ({
      id,
      ...input
    }: { id: string } & Parameters<typeof driversApi.update>[1]) =>
      driversApi.update(id, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.drivers.all }),
  })

  const deleteDriver = useMutation({
    mutationFn: (id: string) => driversApi.delete(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.drivers.all }),
  })
  const canSettle = can('settlements:write')
  const [settleOpen, setSettleOpen] = useState(false)
  const [settleTarget, setSettleTarget] = useState<SettleAccountTarget | null>(null)
  const driverAccountsQuery = useAccounts({
    type: 'DRIVER',
    page: 1,
    pageSize: 100,
    outstanding: true,
  })

  const accountByDriverId = useMemo(() => {
    const map = new Map<string, ApiAccountListItem>()
    for (const account of driverAccountsQuery.data?.data ?? []) {
      if (account.partyId) map.set(account.partyId, account)
    }
    return map
  }, [driverAccountsQuery.data?.data])

  const openDriverSettlement = (driverId: string, driverName: string) => {
    if (!canSettle) {
      showToast('You do not have permission to settle driver accounts.', 'error')
      return
    }
    const account = accountByDriverId.get(driverId)
    if (!account || !isPositiveDecimal(account.balance)) {
      showToast(`No outstanding balance to settle for ${driverName}.`, 'info')
      return
    }
    setSettleTarget({
      id: account.id,
      name: account.name,
      code: account.code,
      balance: account.balance,
      currency: account.currency,
    })
    setSettleOpen(true)
  }

  const debouncedSearch = useDebouncedValue(search, 300)
  const areaId = areaFilter === 'all' ? undefined : areaFilter
  const apiStatus = mapDriverStatusToApi(statusFilter)

  const driversQuery = useDriversList({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    status: apiStatus,
    areaId,
  })

  const createDriver = useCreateDriver()

  const drivers = driversQuery.data?.data ?? []
  const pagination = driversQuery.data?.pagination
  const totalPages = pagination?.totalPages ?? 1
  const summary = driversQuery.data?.summary

  const kpis = useMemo(
    () => ({
      active: summary?.active ?? 0,
      assignedDeliveries: summary?.assignedDeliveries ?? 0,
      outForDelivery: summary?.outForDelivery ?? 0,
      total: summary?.total ?? pagination?.total ?? 0,
    }),
    [summary, pagination?.total],
  )

  const tableKey = `${debouncedSearch}-${statusFilter}-${areaFilter}-${page}`
  const activeFilterCount = useActiveFilterCount({ status: statusFilter, area: areaFilter }) + (search ? 1 : 0)

  const clearFilters = () => {
    setSearch('')
    setStatusFilter('active')
    setAreaFilter('all')
    setPage(1)
  }

  const handleAddDriver = async (data: {
    name: string
    phone: string
    areaIds: string[]
    defaultDeliveryEarning?: string
  }) => {
    if (!data.areaIds.length) {
      showToast('Select at least one duty area.', 'error')
      return
    }

    try {
      const created = await createDriver.mutateAsync(data)
      showToast(`Driver ${created.name} added.`, 'success')
      setDrawerOpen(false)
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to add driver.'), 'error')
      throw error
    }
  }

  const areaOptions = [
    { value: 'all', label: 'All' },
    ...areas.map((a) => ({ value: a.id, label: a.name })),
  ]

  const filterControls = (
    <>
      <FilterSelect
        label="Status"
        value={statusFilter}
        onChange={(v) => { setStatusFilter(v); setPage(1) }}
        options={[
          { value: 'all', label: 'All' },
          { value: 'active', label: 'Active' },
          { value: 'unavailable', label: 'Unavailable' },
          { value: 'off-duty', label: 'Off Duty' },
        ]}
      />
      <FilterSelect
        label="Area"
        value={areaFilter}
        onChange={(v) => { setAreaFilter(v); setPage(1) }}
        options={areaOptions}
      />
    </>
  )

  if (driversQuery.isLoading && !driversQuery.data) {
    return (
      <div className="page-container">
        <TableSkeleton rows={8} />
      </div>
    )
  }

  if (driversQuery.isError) {
    return (
      <div className="page-container">
        <p className="text-sm text-[var(--color-danger-text)]">
          {apiErrorMessage(driversQuery.error, 'Failed to load drivers.')}
        </p>
      </div>
    )
  }

  return (
    <div className="page-container flex flex-col gap-5">
      <div className="flex justify-end">
        <Button icon={<Plus className="size-4" />} onClick={() => setDrawerOpen(true)}>Add Driver</Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active Drivers" value={kpis.active} icon={UserCheck} accent="delivery" share={kpis.total > 0 ? kpis.active / kpis.total : undefined} shareLabel="Share of drivers that are active" />
        <StatCard label="Assigned Deliveries" value={kpis.assignedDeliveries} icon={ClipboardList} accent="ops" />
        <StatCard label="Out for Delivery" value={kpis.outForDelivery} icon={Truck} accent="transport" share={(kpis.assignedDeliveries + kpis.outForDelivery) > 0 ? kpis.outForDelivery / (kpis.assignedDeliveries + kpis.outForDelivery) : undefined} shareLabel="Share of drivers' jobs that are on the road" />
        <StatCard label="Total Drivers" value={kpis.total} icon={Users} accent="system" />
      </div>

      <DataTableShell>
        <div className="border-b border-[var(--color-border)] p-4">
          <FilterToolbar
            embedded
            search={search}
            onSearchChange={(v) => { setSearch(v); setPage(1) }}
            searchPlaceholder="Search driver name, phone, area coverage…"
            filters={filterControls}
            activeFilterCount={activeFilterCount}
            onClear={clearFilters}
          />
        </div>

        {drivers.length === 0 ? (
          <EmptyState title="No drivers found" message="Try adjusting your search or filters." action={
            <Button icon={<Plus className="size-4" />} onClick={() => setDrawerOpen(true)}>Add Driver</Button>
          } />
        ) : (
          <DataTable animateKey={tableKey}>
            <table className="ui-table w-full min-w-[900px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--color-border)]">
                  {['Driver', 'Phone', 'Areas', 'Assigned', 'Out for Del.', 'Completed', 'To Collect', 'Collected', 'Created', 'Status', ''].map((h) => (
                    <th key={h} className="px-4 py-3">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {drivers.map((d) => {
                  const st = mapApiStatus(apiDriverStatusMap, d.status)
                  const stats = d.stats
                  const areaNames = d.areas?.map((a) => a.area.name).join(' / ') ?? '—'
                  return (
                    <tr key={d.id} className="border-b border-[var(--color-border)]">
                      <td className="px-4 py-3">
                        <button type="button" onClick={() => navigate(`/drivers/${d.id}`)} className="font-medium text-[var(--color-brand-link)] hover:underline">{d.name}</button>
                      </td>
                      <td className="px-4 py-3">{d.phone}</td>
                      <td className="px-4 py-3">{areaNames}</td>
                      <td className="px-4 py-3 tabular-nums">{stats?.assignedCount ?? 0}</td>
                      <td className="px-4 py-3 tabular-nums">{stats?.outForDelivery ?? 0}</td>
                      <td className="px-4 py-3 tabular-nums">{stats?.completedToday ?? 0}</td>
                      <td className="amount px-4 py-3 tabular-nums">{formatByCurrency(stats?.toCollectByCurrency)}</td>
                      <td className="amount px-4 py-3 tabular-nums">{formatByCurrency(stats?.collectedByCurrency)}</td>
                      <td className="px-4 py-3 text-[var(--color-text-secondary)]">{formatDate(d.createdAt)}</td>
                      <td className="px-4 py-3"><StatusBadge label={st.label} variant={st.variant} /></td>
                      <td className="px-4 py-3">
                        <ActionMenu open={menuId === d.id} onClose={() => setMenuId(null)} trigger={
                          <button type="button" aria-label="Driver actions" onClick={(e) => { e.stopPropagation(); setMenuId(menuId === d.id ? null : d.id) }} className="rounded-[var(--radius-md)] p-1.5 hover:bg-[var(--color-surface-muted)]">
                            <MoreHorizontal className="size-4 text-[var(--color-text-muted)]" />
                          </button>
                        } items={gateRecordItems([
                          { label: 'View', icon: Eye, onClick: () => { setMenuId(null); navigate(`/drivers/${d.id}`) } },
                          ...(canWrite
                            ? [
                                {
                                  label: 'Edit',
                                  icon: Pencil,
                                  onClick: () => {
                                    setMenuId(null)
                                    setEditDriver(d)
                                  },
                                },
                                ...(d.status === 'ACTIVE'
                                  ? [{ label: 'Deactivate', icon: Archive, onClick: () => { setMenuId(null); setDriverConfirm({ type: 'deactivate', driver: d }) } }]
                                  : [{ label: 'Activate', icon: ArchiveRestore, onClick: () => { setMenuId(null); setDriverConfirm({ type: 'restore', driver: d }) } }]),
                                {
                                  label: 'Delete',
                                  icon: Trash2,
                                  destructive: true,
                                  separatorBefore: true,
                                  onClick: async () => {
                                    setMenuId(null)
                                    try {
                                      const elig = await driversApi.deleteEligibility(d.id)
                                      setDriverConfirm({
                                        type: 'delete',
                                        driver: d,
                                        blockers: elig.canHardDelete ? [] : elig.blockers,
                                      })
                                    } catch (error) {
                                      showToast(apiErrorMessage(error, 'Could not check delete eligibility.'), 'error')
                                    }
                                  },
                                },
                              ]
                            : []),
                          { label: 'Assign deliveries', onClick: () => navigate('/deliveries'), separatorBefore: canWrite },
                          { label: 'Print delivery sheet', onClick: () => runDoc(() => documentsApi.driverDeliverySheetPdf(d.id, {}, true), 'Delivery sheet opened for print.') },
                          { label: 'Settle up', onClick: () => openDriverSettlement(d.id, d.name) },
                        ], rights)} />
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

      <AddDriverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onSubmit={handleAddDriver}
        submitting={createDriver.isPending}
      />
      <EditDriverDrawer
        open={Boolean(editDriver)}
        onClose={() => setEditDriver(null)}
        driver={editDriver}
        submitting={updateDriver.isPending}
        onSubmit={async (payload) => {
          if (!editDriver) return
          try {
            await updateDriver.mutateAsync({ id: editDriver.id, ...payload })
            showToast('Driver updated.', 'success')
            setEditDriver(null)
          } catch (error) {
            showToast(apiErrorMessage(error, 'Failed to update driver.'), 'error')
            throw error
          }
        }}
      />

      <Modal
        open={driverConfirm?.type === 'deactivate'}
        onClose={() => setDriverConfirm(null)}
        title="Deactivate driver?"
        description={
          driverConfirm?.type === 'deactivate'
            ? `${driverConfirm.driver.name} will be marked inactive and hidden from active assignment lists.`
            : ''
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDriverConfirm(null)}>Cancel</Button>
            <Button
              loading={updateDriver.isPending}
              onClick={async () => {
                if (driverConfirm?.type !== 'deactivate') return
                try {
                  await updateDriver.mutateAsync({ id: driverConfirm.driver.id, status: 'UNAVAILABLE' })
                  showToast('Driver deactivated.', 'success')
                  setDriverConfirm(null)
                } catch (error) {
                  showToast(apiErrorMessage(error, 'Update failed.'), 'error')
                }
              }}
            >
              Deactivate
            </Button>
          </>
        }
      >
        <span className="sr-only">Confirm deactivate</span>
      </Modal>

      <Modal
        open={driverConfirm?.type === 'restore'}
        onClose={() => setDriverConfirm(null)}
        title="Activate driver?"
        description={driverConfirm?.type === 'restore' ? `${driverConfirm.driver.name} will be active for deliveries again.` : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDriverConfirm(null)}>Cancel</Button>
            <Button
              loading={updateDriver.isPending}
              onClick={async () => {
                if (driverConfirm?.type !== 'restore') return
                try {
                  await updateDriver.mutateAsync({ id: driverConfirm.driver.id, status: 'ACTIVE' })
                  showToast('Driver activated.', 'success')
                  setDriverConfirm(null)
                } catch (error) {
                  showToast(apiErrorMessage(error, 'Update failed.'), 'error')
                }
              }}
            >
              Activate
            </Button>
          </>
        }
      >
        <span className="sr-only">Confirm activate</span>
      </Modal>

      <Modal
        open={driverConfirm?.type === 'delete'}
        onClose={() => setDriverConfirm(null)}
        title={driverConfirm?.type === 'delete' && driverConfirm.blockers.length ? 'Cannot delete driver' : 'Delete driver?'}
        description={
          driverConfirm?.type === 'delete'
            ? driverConfirm.blockers.length
              ? `This driver has ${driverConfirm.blockers.join(', ')}. Deactivate instead.`
              : `This permanently deletes ${driverConfirm.driver.code} – ${driverConfirm.driver.name}. This action cannot be undone.`
            : ''
        }
        footer={
          driverConfirm?.type === 'delete' ? (
            <>
              <Button variant="secondary" onClick={() => setDriverConfirm(null)}>Cancel</Button>
              {driverConfirm.blockers.length ? (
                <Button onClick={() => setDriverConfirm({ type: 'deactivate', driver: driverConfirm.driver })}>
                  Deactivate instead
                </Button>
              ) : (
                <Button
                  loading={deleteDriver.isPending}
                  onClick={async () => {
                    try {
                      await deleteDriver.mutateAsync(driverConfirm.driver.id)
                      showToast('Driver deleted.', 'success')
                      setDriverConfirm(null)
                    } catch (error) {
                      showToast(apiErrorMessage(error, 'Delete failed.'), 'error')
                    }
                  }}
                >
                  Delete
                </Button>
              )}
            </>
          ) : null
        }
      >
        <span className="sr-only">Confirm delete</span>
      </Modal>

      <SettleAccountModal
        open={settleOpen}
        onClose={() => {
          setSettleOpen(false)
          setSettleTarget(null)
        }}
        account={settleTarget}
        onSaved={() => showToast('Driver account settled.', 'success')}
      />
    </div>
  )
}
