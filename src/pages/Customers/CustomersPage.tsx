import { Download, Package, Plus, Printer, Upload, UserCheck, Users, Wallet } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useUrlState } from '../../hooks/useUrlState'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { apiErrorMessage } from '../../api/client'
import { exportsApi } from '../../api/exports'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { BulkActionBar } from '../../components/ui/BulkActionBar'
import { Button } from '../../components/ui/Button'
import { DataTable, DataTableShell } from '../../components/ui/DataTable'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar, useActiveFilterCount } from '../../components/ui/FilterToolbar'
import { Pagination } from '../../components/ui/Pagination'
import { StatCard } from '../../components/ui/StatCard'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useCreateCustomer, useCustomers } from '../../hooks/queries/useCustomers'
import { useAreas } from '../../hooks/queries/useMasterData'
import { useOffline } from '../../app/providers/OfflineProvider'
import { mapApiCustomerToListItem } from '../../lib/mappers/customerMapper'
import { CustomerTable } from './CustomerTable'
import { ImportCustomersModal } from './ImportCustomersModal'
import { NewCustomerDrawer } from './NewCustomerDrawer'
import { clearFormDraft } from '../../offline/formDrafts'
import { useQuickIntent } from '../../lib/useQuickIntent'

const PAGE_SIZE = 25

export function CustomersPage() {
  const navigate = useNavigate()
  const { showToast } = useApp()
  const { can } = useAuth()
  const { offlineEnabled, apiReachable, browserOnline } = useOffline()
  const { data: areas = [] } = useAreas()

  // Filters live in the URL (Back keeps them; the dashboard's "owes money" link opens the list already filtered).
  const [url, setUrl] = useUrlState({ q: '', area: 'all', balance: 'all', status: 'active', page: '1' })
  const search = url.q
  const setSearch = (v: string) => setUrl({ q: v })
  const areaFilter = url.area
  const setAreaFilter = (v: string) => setUrl({ area: v })
  // Older links used ?balanceFilter=positive.
  const balanceFilter = url.balance === 'positive' ? 'outstanding' : url.balance
  const setBalanceFilter = (v: string) => setUrl({ balance: v })
  const statusFilter = url.status
  const setStatusFilter = (v: string) => setUrl({ status: v })
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const page = Math.max(1, Number(url.page) || 1)
  const setPage = (p: number) => setUrl({ page: String(p) })
  const [drawerOpen, setDrawerOpen] = useState(false)
  useQuickIntent('new', () => setDrawerOpen(true))
  const [importOpen, setImportOpen] = useState(false)

  const debouncedSearch = useDebouncedValue(search, 300)
  const areaId = areaFilter === 'all' ? undefined : areas.find((a) => a.name === areaFilter)?.id
  // The default view shows every customer that is not archived (including On Hold and Blocked).
  const apiStatus = statusFilter === 'all' || statusFilter === 'outstanding'
    ? undefined
    : statusFilter === 'active'
      ? 'CURRENT'
      : statusFilter === 'inactive'
        ? 'INACTIVE'
        : statusFilter === 'on_hold'
          ? 'ON_HOLD'
          : statusFilter === 'blocked'
            ? 'BLOCKED'
            : undefined

  const apiBalanceFilter =
    balanceFilter === 'outstanding' || statusFilter === 'outstanding'
      ? 'outstanding'
      : balanceFilter === 'clear'
        ? 'clear'
        : undefined

  const customersQuery = useCustomers({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    areaId,
    status: apiStatus,
    balanceFilter: apiBalanceFilter,
  })

  const createCustomer = useCreateCustomer()
  const { run: runExport, loading: exportLoading } = useAsyncAction()

  const exportParams = {
    search: debouncedSearch || undefined,
    areaId,
    status: apiStatus,
    balanceFilter: apiBalanceFilter,
  }

  const handleExport = (ids?: string[]) =>
    runExport(
      () => exportsApi.customers({ ...exportParams, ids }),
      'Customer export downloaded.',
    )

  const handlePrint = () => window.print()

  const customers = useMemo(
    () => (customersQuery.data?.data ?? []).map(mapApiCustomerToListItem),
    [customersQuery.data],
  )

  const pagination = customersQuery.data?.pagination
  const totalPages = pagination?.totalPages ?? 1

  const kpis = useMemo(() => {
    const summary = customersQuery.data?.summary
    return {
      total: pagination?.total ?? 0,
      active: summary?.activeCustomers ?? customers.filter((c) => c.status === 'active').length,
      outstandingCustomers: summary?.outstandingCustomerCount ?? 0,
      outstandingByCurrency: summary?.outstandingByCurrency ?? [],
      activeShipments: customers.reduce((sum, c) => sum + c.activeShipments, 0),
    }
  }, [customers, pagination, customersQuery.data?.summary])

  // The counts are of all customers and the total is of this search, so a share only makes sense without a filter.
  const shareOf = (n: number) => (kpis.total > 0 && n <= kpis.total ? n / kpis.total : undefined)

  const activeFilterCount = useActiveFilterCount({ area: areaFilter, balance: balanceFilter, status: statusFilter }) + (search ? 1 : 0)
  const tableKey = `${debouncedSearch}-${areaFilter}-${balanceFilter}-${statusFilter}-${page}`

  const toggleSelection = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = (ids: string[]) => setSelectedIds(new Set(ids))

  const clearFilters = () => {
    setSearch('')
    setAreaFilter('all')
    setBalanceFilter('all')
    setStatusFilter('active')
    setPage(1)
  }

  const handleCreateCustomer = async (input: Parameters<typeof createCustomer.mutateAsync>[0]) => {
    try {
      const created = await createCustomer.mutateAsync(input)
      if (created.mode === 'queued') {
        showToast(`Customer ${created.name} queued — Pending Sync.`, 'info')
      } else {
        clearFormDraft('customer-new')
        showToast(`Customer ${created.name} created successfully.`, 'success')
        navigate(`/customers/${created.id}`)
        return
      }
      setDrawerOpen(false)
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to create customer.'), 'error')
      throw error
    }
  }

  const areaOptions = [
    { value: 'all', label: 'All Areas' },
    ...areas.map((a) => ({ value: a.name, label: a.name })),
  ]

  const filterControls = (
    <>
      <FilterSelect label="Area" value={areaFilter} onChange={(v) => { setAreaFilter(v); setPage(1) }} options={areaOptions} />
      <FilterSelect label="Balance" value={balanceFilter} onChange={(v) => { setBalanceFilter(v); setPage(1) }} options={[
        { value: 'all', label: 'All' },
        { value: 'outstanding', label: 'Owes money' },
        { value: 'clear', label: 'Clear' },
      ]} />
      <FilterSelect label="Status" value={statusFilter} onChange={(v) => { setStatusFilter(v); setPage(1) }} options={[
        { value: 'all', label: 'All Statuses' },
        { value: 'active', label: 'Current (not archived)' },
        { value: 'on_hold', label: 'On Hold' },
        { value: 'blocked', label: 'Blocked' },
        { value: 'inactive', label: 'Archived' },
        { value: 'outstanding', label: 'Owes money' },
      ]} />
    </>
  )

  if (customersQuery.isLoading && !customersQuery.data) {
    return (
      <div className="page-container">
        <TableSkeleton rows={8} />
      </div>
    )
  }

  if (customersQuery.isError && !customersQuery.data) {
    const allowOfflineCreate = offlineEnabled && (!browserOnline || !apiReachable)
    return (
      <div className="page-container flex flex-col gap-4">
        <p className="text-sm text-[var(--color-danger-text)]">
          {apiErrorMessage(customersQuery.error, 'Failed to load customers.')}
        </p>
        {allowOfflineCreate && (
          <>
            <div>
              <Button icon={<Plus className="size-4" />} onClick={() => setDrawerOpen(true)}>
                New Customer
              </Button>
            </div>
            <NewCustomerDrawer
              open={drawerOpen}
              onClose={() => setDrawerOpen(false)}
              areas={areas}
              submitting={createCustomer.isPending}
              onSubmit={handleCreateCustomer}
            />
          </>
        )}
      </div>
    )
  }

  return (
    <div className="page-container flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total Customers" value={kpis.total} icon={Users} accent="ops" />
        <StatCard label="Active Customers" value={kpis.active} icon={UserCheck} accent="success" share={shareOf(kpis.active)} shareLabel="Share of customers that are active" />
        {can('finance:sensitive') ? <StatCard label="Customers Who Owe" value={kpis.outstandingCustomers} icon={Wallet} accent="warning" share={shareOf(kpis.outstandingCustomers)} shareLabel="Share of customers with a balance due" /> : null}
        <StatCard label="Active Shipments" value={kpis.activeShipments} icon={Package} accent="transport" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" icon={<Upload className="size-4" />} onClick={() => setImportOpen(true)}>Import CSV</Button>
          {can('customers:export') ? (
            <Button variant="secondary" size="sm" icon={<Download className="size-4" />} disabled={exportLoading} onClick={() => handleExport()}>Export</Button>
          ) : null}
          <Button variant="secondary" size="sm" icon={<Printer className="size-4" />} onClick={handlePrint}>Print</Button>
        </div>
        <Button icon={<Plus className="size-4" />} onClick={() => navigate('/customers/new')}>New Customer</Button>
      </div>

      <DataTableShell>
        <div className="flex flex-col gap-3 border-b border-[var(--color-border)] p-4">
          <BulkActionBar count={selectedIds.size} label="customers selected" onClear={() => setSelectedIds(new Set())}>
            {can('customers:export') ? (
              <Button size="sm" disabled={exportLoading} onClick={() => handleExport([...selectedIds])}>Export Selected</Button>
            ) : null}
          </BulkActionBar>
          <FilterToolbar
            embedded
            search={search}
            onSearchChange={(v) => { setSearch(v); setPage(1) }}
            searchPlaceholder="Search customers…"
            filters={filterControls}
            activeFilterCount={activeFilterCount}
            onClear={clearFilters}
          />
        </div>

        <DataTable animateKey={tableKey}>
          <CustomerTable
            customers={customers}
            selectedIds={selectedIds}
            onToggle={toggleSelection}
            onToggleAll={toggleAll}
          />
        </DataTable>

        <Pagination
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
          totalItems={pagination?.total ?? 0}
          pageSize={PAGE_SIZE}
        />
      </DataTableShell>

      <NewCustomerDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        areas={areas}
        onSubmit={handleCreateCustomer}
        submitting={createCustomer.isPending}
      />
      <ImportCustomersModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onSuccess={() => void customersQuery.refetch()}
      />
    </div>
  )
}
