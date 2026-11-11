import { Archive, ArchiveRestore, Eye, Handshake, MoreHorizontal, Package, Pencil, Plus, Store, Trash2, Wallet } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { merchantsApi } from '../../api/merchants'
import { useApp } from '../../app/providers/AppProvider'
import { gateRecordItems } from '../../lib/recordMenu'
import { useAuth } from '../../app/providers/AuthProvider'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar, useActiveFilterCount } from '../../components/ui/FilterToolbar'
import { DataTable } from '../../components/ui/DataTable'
import { Pagination } from '../../components/ui/Pagination'
import { StatCard } from '../../components/ui/StatCard'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useMerchantsList } from '../../hooks/queries/useMerchants'
import { formatMoney, formatDate } from '../../lib/formatters'
import { formatMultiCurrency } from '../../lib/multiCurrency'
import { filterLabelToMerchantType, merchantTypeLabel } from '../../lib/merchantType'
import { apiMerchantStatusMap, mapApiStatus } from '../../lib/apiStatusMaps'
import { queryKeys } from '../../hooks/queries/keys'
import { AddMerchantDrawer } from './AddMerchantDrawer'
import type { ApiMerchantListItem } from '../../api/types'

const PAGE_SIZE = 25

export function MerchantsPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const highlightId = searchParams.get('highlight')

  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('active')
  const [page, setPage] = useState(1)
  const [addOpen, setAddOpen] = useState(false)
  const [menuId, setMenuId] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<
    | { type: 'archive'; merchant: ApiMerchantListItem }
    | { type: 'restore'; merchant: ApiMerchantListItem }
    | { type: 'delete'; merchant: ApiMerchantListItem; blockers: string[] }
    | null
  >(null)
  const { showToast } = useApp()
  const { can } = useAuth()
  const canWrite = can('merchants:write')
  const rights = { archive: can('records:archive'), delete: can('records:delete') }
  const queryClient = useQueryClient()

  const updateMerchant = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'INACTIVE' }) =>
      merchantsApi.update(id, { status }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.merchantsDomain.all }),
  })

  const deleteMerchant = useMutation({
    mutationFn: (id: string) => merchantsApi.delete(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.merchantsDomain.all }),
  })

  const debouncedSearch = useDebouncedValue(search, 300)
  const apiStatus =
    statusFilter === 'all'
      ? undefined
      : statusFilter === 'active'
        ? 'ACTIVE'
        : statusFilter === 'inactive'
          ? 'INACTIVE'
          : undefined

  const merchantsQuery = useMerchantsList({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    status: apiStatus,
    merchantType: filterLabelToMerchantType(typeFilter),
  })

  const merchants = merchantsQuery.data?.data ?? []
  const pagination = merchantsQuery.data?.pagination
  const totalPages = pagination?.totalPages ?? 1
  const summary = merchantsQuery.data?.summary

  const kpis = useMemo(
    () => ({
      total: summary?.totalMerchants ?? pagination?.total ?? 0,
      active: summary?.activeMerchants ?? 0,
      payable: formatMultiCurrency(summary?.outstandingByCurrency ?? []),
      shipments: summary?.linkedShipments ?? 0,
    }),
    [summary, pagination],
  )

  const activeFilterCount =
    useActiveFilterCount({ type: typeFilter, status: statusFilter }) + (search ? 1 : 0)
  const tableKey = `${debouncedSearch}-${typeFilter}-${statusFilter}-${page}`

  const clearFilters = () => {
    setSearch('')
    setTypeFilter('all')
    setStatusFilter('active')
    setPage(1)
  }

  useEffect(() => {
    if (highlightId) navigate(`/merchants/${highlightId}`)
  }, [highlightId, navigate])

  if (merchantsQuery.isLoading && !merchantsQuery.data) {
    return (
      <div className="page-container flex flex-col gap-5">
        <TableSkeleton rows={8} />
      </div>
    )
  }

  if (merchantsQuery.isError) {
    return (
      <div className="page-container">
        <p className="text-sm text-[var(--color-danger-text)]">
          {apiErrorMessage(merchantsQuery.error, 'Failed to load merchants.')}
        </p>
      </div>
    )
  }

  return (
    <div className="page-container flex flex-col gap-5">
      <div className="flex justify-end">
        <Button icon={<Plus className="size-4" />} onClick={() => setAddOpen(true)}>
          Add Merchant
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total Merchants" value={kpis.total} icon={Store} accent="ops" />
        <StatCard label="Active Suppliers" value={kpis.active} icon={Handshake} accent="success" share={kpis.total > 0 ? kpis.active / kpis.total : undefined} shareLabel="Share of merchants that are active" />
        <StatCard label="Money We Owe" value={kpis.payable} icon={Wallet} accent="finance" />
        <StatCard label="Linked Shipments" value={kpis.shipments} icon={Package} accent="transport" />
      </div>

      <div className="ui-card min-w-0 flex-1 overflow-hidden">
        <div className="border-b border-[var(--color-border)] p-4">
          <FilterToolbar
            embedded
            search={search}
            onSearchChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
            searchPlaceholder="Search merchant name, code…"
            filters={
              <>
                <FilterSelect
                  label="Type"
                  value={typeFilter}
                  onChange={(v: string) => {
                    setTypeFilter(v)
                    setPage(1)
                  }}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'Supplier', label: 'Supplier' },
                    { value: 'Merchant', label: 'Merchant' },
                  ]}
                />
                <FilterSelect
                  label="Status"
                  value={statusFilter}
                  onChange={(v: string) => {
                    setStatusFilter(v)
                    setPage(1)
                  }}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'active', label: 'Active' },
                    { value: 'inactive', label: 'Archived' },
                  ]}
                />
              </>
            }
            activeFilterCount={activeFilterCount}
            onClear={clearFilters}
          />
        </div>
        <DataTable animateKey={tableKey}>
        <table className="ui-table w-full min-w-[880px] text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-muted)]">
              {['Merchant', 'Code', 'Type', 'Phone', 'Balance', 'Shipments', 'Created', 'Status', ''].map((h) => (
                <th key={h} className="px-4 py-3 font-semibold text-[var(--color-text-muted)]">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {merchants.map((m) => {
              const rowCurrency = m.currency?.code ?? 'USD'
              return (
                <tr
                  key={m.id}
                  onClick={() => navigate(`/merchants/${m.id}`)}
                  className="cursor-pointer border-b border-[var(--color-border)] transition-colors duration-200 hover:bg-[var(--color-surface-muted)]/60"
                >
                  <td className="px-4 py-3 font-medium">
                    <Link
                      to={`/merchants/${m.id}`}
                      className="hover:text-[var(--color-brand-link)]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {m.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{m.code}</td>
                  <td className="px-4 py-3">{merchantTypeLabel(m.merchantType)}</td>
                  <td className="px-4 py-3">{m.phone ?? '—'}</td>
                  <td className="px-4 py-3">{formatMoney(m.balance, rowCurrency)}</td>
                  <td className="px-4 py-3">{m.shipmentCount}</td>
                  <td className="px-4 py-3 text-[var(--color-text-secondary)]">{formatDate(m.createdAt)}</td>
                  <td className="px-4 py-3">
                    {(() => {
                      const st = mapApiStatus(apiMerchantStatusMap, m.status)
                      return <StatusBadge label={st.label} variant={st.variant} />
                    })()}
                  </td>
                  <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                    <ActionMenu
                      open={menuId === m.id}
                      onClose={() => setMenuId(null)}
                      trigger={
                        <button
                          type="button"
                          aria-label="Merchant actions"
                          onClick={(e) => {
                            e.stopPropagation()
                            setMenuId(menuId === m.id ? null : m.id)
                          }}
                          className="rounded-[var(--radius-md)] p-1.5 hover:bg-[var(--color-surface-muted)]"
                        >
                          <MoreHorizontal className="size-4 text-[var(--color-text-muted)]" />
                        </button>
                      }
                      items={gateRecordItems([
                        {
                          label: 'View',
                          icon: Eye,
                          onClick: () => {
                            setMenuId(null)
                            navigate(`/merchants/${m.id}`)
                          },
                        },
                        ...(canWrite
                          ? [
                              {
                                label: 'Edit',
                                icon: Pencil,
                                onClick: () => {
                                  setMenuId(null)
                                  navigate(`/merchants/${m.id}`, { state: { openEdit: true } })
                                },
                              },
                              ...(m.status === 'ACTIVE'
                                ? [{
                                    label: 'Archive',
                                    icon: Archive,
                                    onClick: () => {
                                      setMenuId(null)
                                      setConfirm({ type: 'archive', merchant: m })
                                    },
                                  }]
                                : [{
                                    label: 'Restore',
                                    icon: ArchiveRestore,
                                    onClick: () => {
                                      setMenuId(null)
                                      setConfirm({ type: 'restore', merchant: m })
                                    },
                                  }]),
                              {
                                label: 'Delete',
                                icon: Trash2,
                                destructive: true,
                                separatorBefore: true,
                                onClick: async () => {
                                  try {
                                    const elig = await merchantsApi.deleteEligibility(m.id)
                                    setConfirm({
                                      type: 'delete',
                                      merchant: m,
                                      blockers: elig.canHardDelete ? [] : elig.blockers,
                                    })
                                  } catch (error) {
                                    showToast(apiErrorMessage(error, 'Could not check delete eligibility.'), 'error')
                                  }
                                },
                              },
                            ]
                          : []),
                      ], rights)}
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
          totalItems={pagination?.total ?? 0}
          pageSize={PAGE_SIZE}
        />
      </div>

      <AddMerchantDrawer open={addOpen} onClose={() => setAddOpen(false)} />

      <Modal
        open={confirm?.type === 'archive'}
        onClose={() => setConfirm(null)}
        title="Archive merchant?"
        description={
          confirm?.type === 'archive'
            ? `Historical records will remain available. ${confirm.merchant.name} will no longer appear in active selectors.`
            : ''
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button
              loading={updateMerchant.isPending}
              onClick={async () => {
                if (confirm?.type !== 'archive') return
                try {
                  await updateMerchant.mutateAsync({ id: confirm.merchant.id, status: 'INACTIVE' })
                  showToast('Merchant archived.', 'success')
                  setConfirm(null)
                } catch (error) {
                  showToast(apiErrorMessage(error, 'Archive failed.'), 'error')
                }
              }}
            >
              Archive
            </Button>
          </>
        }
      >
        <span className="sr-only">Confirm archive</span>
      </Modal>

      <Modal
        open={confirm?.type === 'restore'}
        onClose={() => setConfirm(null)}
        title="Restore merchant?"
        description={confirm?.type === 'restore' ? `${confirm.merchant.name} will appear in active selectors again.` : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button
              loading={updateMerchant.isPending}
              onClick={async () => {
                if (confirm?.type !== 'restore') return
                try {
                  await updateMerchant.mutateAsync({ id: confirm.merchant.id, status: 'ACTIVE' })
                  showToast('Merchant restored.', 'success')
                  setConfirm(null)
                } catch (error) {
                  showToast(apiErrorMessage(error, 'Restore failed.'), 'error')
                }
              }}
            >
              Restore
            </Button>
          </>
        }
      >
        <span className="sr-only">Confirm restore</span>
      </Modal>

      <Modal
        open={confirm?.type === 'delete'}
        onClose={() => setConfirm(null)}
        title={confirm?.type === 'delete' && confirm.blockers.length ? 'Cannot delete merchant' : 'Delete merchant?'}
        description={
          confirm?.type === 'delete'
            ? confirm.blockers.length
              ? `This merchant has ${confirm.blockers.join(', ')}. Archive instead.`
              : `This permanently deletes ${confirm.merchant.code} – ${confirm.merchant.name}. This action cannot be undone.`
            : ''
        }
        footer={
          confirm?.type === 'delete' ? (
            <>
              <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
              {confirm.blockers.length ? (
                <Button onClick={() => setConfirm({ type: 'archive', merchant: confirm.merchant })}>Archive instead</Button>
              ) : (
                <Button
                  loading={deleteMerchant.isPending}
                  onClick={async () => {
                    try {
                      await deleteMerchant.mutateAsync(confirm.merchant.id)
                      showToast('Merchant deleted.', 'success')
                      setConfirm(null)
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
    </div>
  )
}
