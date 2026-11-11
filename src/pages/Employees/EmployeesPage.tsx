import { BadgeCheck, CircleAlert, HandCoins, Plus, UserRound, Users, Wallet } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { apiErrorMessage } from '../../api/client'
import { employeesApi } from '../../api/employees'
import type { ApiEmployeeListItem } from '../../api/types'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { gateRecordItems } from '../../lib/recordMenu'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { Button } from '../../components/ui/Button'
import { Card, SectionHeading } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar, useActiveFilterCount } from '../../components/ui/FilterToolbar'
import { IconChip } from '../../components/ui/IconChip'
import { Money } from '../../components/ui/Money'
import { Pagination } from '../../components/ui/Pagination'
import { StatCard } from '../../components/ui/StatCard'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import {
  useCreateEmployee,
  useEmployee,
  useEmployeesList,
} from '../../hooks/queries/useEmployees'
import { cardAccentVars } from '../../lib/accents'
import { cn } from '../../lib/cn'
import { formatDate, formatMoney, isPositiveDecimal } from '../../lib/formatters'
import { formatMultiCurrency } from '../../lib/multiCurrency'
import { AddEmployeeDrawer } from './AddEmployeeDrawer'
import { NewAdvanceDrawer, RepaymentModal, type EmployeeFinancialTarget } from './EmployeeDrawers'

const PAGE_SIZE = 25

/** Navy feature surface for the single headline figure on this page. */
function HeadlineFigure({
  label,
  value,
  icon: Icon,
}: {
  label: string
  value: string
  icon: LucideIcon
}) {
  return (
    <div className="group ui-card-dark flex flex-1 flex-col justify-between gap-3 p-4 sm:p-[1.125rem]">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className="inline-flex size-[26px] shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-white/10 text-[var(--color-brand-accent)] ring-1 ring-white/15 ring-inset transition-transform duration-[var(--motion-base)] ease-[var(--ease-hover)] group-hover:-translate-y-0.5 motion-reduce:transform-none"
          aria-hidden
        >
          <Icon className="size-3.5" strokeWidth={2.25} />
        </span>
        <p className="metric-label truncate text-[var(--color-brand-accent)]">{label}</p>
      </div>
      <p
        className={cn(
          'truncate leading-none font-bold tracking-[-0.03em] tabular-nums text-[var(--color-text-inverse)]',
          value.length > 14 ? 'text-[1.1875rem]' : 'text-[1.5rem]',
        )}
      >
        {value}
      </p>
    </div>
  )
}

function toFinancialTarget(employee: ApiEmployeeListItem): EmployeeFinancialTarget {
  return {
    id: employee.id,
    name: employee.name,
    code: employee.code,
    accountId: employee.accountId,
    outstanding: employee.outstanding,
    currency: employee.currency,
  }
}

export function EmployeesPage() {
  const { showToast } = useApp()
  const { can } = useAuth()
  const queryClient = useQueryClient()
  const rights = { archive: can('records:archive'), delete: can('records:delete') }
  const canEdit = can('finance:write')
  const [confirm, setConfirm] = useState<
    | { type: 'archive' | 'restore'; employee: ApiEmployeeListItem }
    | { type: 'delete'; employee: ApiEmployeeListItem; blockers: string[] }
    | null
  >(null)
  const [confirmBusy, setConfirmBusy] = useState(false)

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [advanceOpen, setAdvanceOpen] = useState(false)
  const [repayOpen, setRepayOpen] = useState(false)
  const [advanceTarget, setAdvanceTarget] = useState<EmployeeFinancialTarget | null>(null)
  const [menuId, setMenuId] = useState<string | null>(null)

  const debouncedSearch = useDebouncedValue(search, 300)
  const apiStatus =
    statusFilter === 'all'
      ? undefined
      : statusFilter === 'active'
        ? 'ACTIVE'
        : statusFilter === 'inactive'
          ? 'INACTIVE'
          : undefined

  const employeesQuery = useEmployeesList({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    status: apiStatus,
  })

  const createEmployee = useCreateEmployee()
  const employeeDetailQuery = useEmployee(selectedId ?? undefined)

  const employees = employeesQuery.data?.data ?? []
  const pagination = employeesQuery.data?.pagination
  const totalPages = pagination?.totalPages ?? 1
  const summary = employeesQuery.data?.summary

  const selectedRow = useMemo(
    () => employees.find((e) => e.id === selectedId) ?? null,
    [employees, selectedId],
  )

  const selectedOutstanding = employeeDetailQuery.data?.balance?.balance ?? selectedRow?.outstanding ?? '0'
  const selectedCurrencyCode = selectedRow?.currency?.code ?? 'USD'
  const advanceHistory = employeeDetailQuery.data?.advanceHistory ?? []

  const kpis = useMemo(() => ({
    total: summary?.totalEmployees ?? pagination?.total ?? 0,
    openAdvances: summary?.withOutstanding ?? 0,
    outstanding: formatMultiCurrency(summary?.outstandingByCurrency ?? []),
    active: summary?.activeEmployees ?? 0,
  }), [summary, pagination])

  const activeFilterCount = useActiveFilterCount({ status: statusFilter }) + (search ? 1 : 0)
  const tableKey = `${debouncedSearch}-${statusFilter}-${page}`

  const clearFilters = () => {
    setSearch('')
    setStatusFilter('all')
    setPage(1)
  }

  const openAdvance = (employee: ApiEmployeeListItem) => {
    setAdvanceTarget(toFinancialTarget(employee))
    setAdvanceOpen(true)
  }

  const handleCreateEmployee = async (input: {
    name: string
    phone: string
    roleTitle: string
    department: string
  }) => {
    try {
      const created = await createEmployee.mutateAsync(input)
      showToast(`Employee ${created.name} added.`, 'success')
      setAddOpen(false)
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to add employee.'), 'error')
      throw error
    }
  }

  if (employeesQuery.isLoading && !employeesQuery.data) {
    return (
      <div className="page-container flex flex-col gap-5">
        <div className="ui-card overflow-hidden" style={cardAccentVars('finance')}>
          <TableSkeleton rows={8} />
        </div>
      </div>
    )
  }

  if (employeesQuery.isError) {
    return (
      <div className="page-container">
        <Card
          accent="danger"
          accentEdge
          className="flex flex-col items-center gap-3 px-6 py-10 text-center"
        >
          <IconChip icon={CircleAlert} family="danger" size="lg" motion="none" />
          <p className="text-sm text-[var(--color-danger-text)]">
            {apiErrorMessage(employeesQuery.error, 'Failed to load employees.')}
          </p>
        </Card>
      </div>
    )
  }

  return (
    <div className="page-container flex flex-col gap-5">
      <section>
        <SectionHeading
          label="Team Summary"
          accent="finance"
          action={
            <Button icon={<Plus className="size-4" />} onClick={() => setAddOpen(true)}>Add Employee</Button>
          }
        />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <HeadlineFigure label="Advances Not Paid Back" value={kpis.outstanding} icon={HandCoins} />
          <StatCard label="Total Employees" value={kpis.total} icon={Users} accent="finance" />
          <StatCard label="People With Advances" value={kpis.openAdvances} icon={Wallet} accent="warning" />
          <StatCard label="Active Employees" value={kpis.active} icon={BadgeCheck} accent="success" share={kpis.total > 0 ? kpis.active / kpis.total : undefined} shareLabel="Share of employees that are active" />
        </div>
      </section>

      <div className="flex flex-col gap-5 xl:flex-row">
        <div className="ui-card min-w-0 flex-1 overflow-hidden" style={cardAccentVars('finance')}>
          <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-header)] p-4">
            <FilterToolbar
              embedded
              search={search}
              onSearchChange={(v) => { setSearch(v); setPage(1) }}
              searchPlaceholder="Search name, code, phone…"
              filters={
                <FilterSelect
                  label="Status"
                  value={statusFilter}
                  onChange={(v) => { setStatusFilter(v); setPage(1) }}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'active', label: 'Active' },
                    { value: 'inactive', label: 'Archived' },
                  ]}
                />
              }
              activeFilterCount={activeFilterCount}
              onClear={clearFilters}
            />
          </div>
          {employees.length === 0 ? (
            <EmptyState
              title="No employees found"
              message="Try adjusting your search or filters."
              icon={Users}
              accent="finance"
            />
          ) : (
            <>
              <DataTable animateKey={tableKey}>
                <table className="ui-table w-full min-w-[820px] text-left text-[13px]">
                  <thead>
                    <tr>
                      <th className="text-left">Employee</th>
                      <th className="text-left">Code</th>
                      <th className="text-left">Role</th>
                      <th className="text-left">Department</th>
                      <th className="text-left">Phone</th>
                      <th className="col-numeric">Amount Left to Pay</th>
                      <th className="text-left">Created</th>
                      <th className="text-left">Status</th>
                      <th className="col-actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {employees.map((e) => {
                      const currencyCode = e.currency?.code ?? 'USD'
                      const owes = isPositiveDecimal(e.outstanding)
                      return (
                        <tr
                          key={e.id}
                          onClick={() => setSelectedId(e.id)}
                          className={cn('is-clickable', selectedId === e.id && 'is-selected')}
                        >
                          <td>
                            <div className="flex min-w-0 items-center gap-2.5">
                              <IconChip icon={UserRound} family="finance" size="sm" motion="none" />
                              <span className="cell-primary truncate">{e.name}</span>
                            </div>
                          </td>
                          <td><span className="cell-secondary font-semibold">{e.code}</span></td>
                          <td><span className="text-[var(--color-text-secondary)]">{e.roleTitle}</span></td>
                          <td><span className="cell-secondary">{e.department ?? '—'}</span></td>
                          <td><span className="cell-secondary">{e.phone}</span></td>
                          <td className="col-numeric">
                            <Money
                              value={formatMoney(e.outstanding, currencyCode)}
                              size="md"
                              polarity={owes ? 'negative' : 'none'}
                            />
                          </td>
                          <td><span className="cell-secondary">{formatDate(e.createdAt)}</span></td>
                          <td>
                            <StatusBadge
                              label={e.status === 'ACTIVE' ? 'Active' : 'Archived'}
                              variant={e.status === 'ACTIVE' ? 'success' : 'info'}
                            />
                          </td>
                          <td className="col-actions" onClick={(ev) => ev.stopPropagation()}>
                            <ActionMenu
                              open={menuId === e.id}
                              onClose={() => setMenuId(null)}
                              className={cn('row-actions', menuId === e.id && 'is-open')}
                              trigger={
                                <button
                                  type="button"
                                  onClick={() => setMenuId(menuId === e.id ? null : e.id)}
                                  className="inline-flex size-[var(--control-height-sm)] items-center justify-center rounded-[var(--radius-md)] border border-transparent text-[15px] leading-none font-bold text-[var(--color-text-muted)] transition-[background-color,border-color,color,transform] duration-[var(--motion-fast)] ease-[var(--ease-hover)] hover:border-[var(--color-border)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text-primary)] active:scale-[0.94] motion-reduce:transform-none"
                                >⋯</button>
                              }
                              items={gateRecordItems(
                                [
                                  { label: 'View Details', onClick: () => setSelectedId(e.id) },
                                  { label: 'Give Advance', onClick: () => openAdvance(e) },
                                  { label: 'Advance Paid Back', onClick: () => { setAdvanceTarget(toFinancialTarget(e)); setRepayOpen(true) } },
                                  ...(canEdit
                                    ? [
                                        e.status === 'ACTIVE'
                                          ? { label: 'Archive', onClick: () => setConfirm({ type: 'archive', employee: e }) }
                                          : { label: 'Restore', onClick: () => setConfirm({ type: 'restore', employee: e }) },
                                        {
                                          label: 'Delete',
                                          destructive: true,
                                          separatorBefore: true,
                                          onClick: async () => {
                                            try {
                                              const elig = await employeesApi.deleteEligibility(e.id)
                                              setConfirm({ type: 'delete', employee: e, blockers: elig.canHardDelete ? [] : elig.blockers })
                                            } catch (error) {
                                              showToast(apiErrorMessage(error, 'Could not check this employee.'), 'error')
                                            }
                                          },
                                        },
                                      ]
                                    : []),
                                ],
                                rights,
                              )}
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
            </>
          )}
        </div>

        {selectedRow && (
          <aside
            className="ui-card ui-card-accent w-full shrink-0 overflow-hidden xl:w-[320px]"
            style={cardAccentVars('finance')}
          >
            <div className="panel-head rounded-none">
              <div className="flex min-w-0 items-center gap-2.5">
                <IconChip icon={UserRound} family="finance" size="md" motion="none" />
                <div className="min-w-0">
                  <h3 className="truncate font-semibold">{selectedRow.name}</h3>
                  <p className="cell-secondary truncate">{selectedRow.code} · {selectedRow.roleTitle} · Created {formatDate(selectedRow.createdAt)}</p>
                </div>
              </div>
            </div>
            <div className="p-4">
              <div className="ui-inset flex flex-col gap-1.5 p-3.5">
                <p className="metric-label">Amount Left to Pay</p>
                <Money
                  value={formatMoney(selectedOutstanding, selectedCurrencyCode)}
                  size="lg"
                  polarity={isPositiveDecimal(selectedOutstanding) ? 'negative' : 'none'}
                />
              </div>
              <div className="mt-3 flex gap-2">
                <Button className="flex-1" size="sm" onClick={() => openAdvance(selectedRow)}>
                  Give Advance
                </Button>
                <Button
                  variant="secondary"
                  className="flex-1"
                  size="sm"
                  onClick={() => { setAdvanceTarget(toFinancialTarget(selectedRow)); setRepayOpen(true) }}
                >
                  Repayment
                </Button>
              </div>
              <SectionHeading label="Advance History" accent="finance" className="mt-4" />
              <div className="flex max-h-[300px] flex-col gap-2 overflow-y-auto">
                {employeeDetailQuery.isLoading && !advanceHistory.length ? (
                  <p className="text-[11px] text-[var(--color-text-muted)]">Loading history…</p>
                ) : advanceHistory.length === 0 ? (
                  <p className="text-[11px] text-[var(--color-text-muted)]">No advance history.</p>
                ) : (
                  advanceHistory.map((entry) => {
                    const entryCurrency = entry.currency.code
                    const isDebit = Number(entry.debit) > 0
                    return (
                      <div
                        key={entry.id}
                        className="ui-inset p-2.5 text-[11px] transition-[border-color,box-shadow,transform] duration-[var(--motion-base)] ease-[var(--ease-hover)] hover:-translate-y-px hover:border-[var(--color-border-strong)] hover:shadow-[var(--shadow-sm)] motion-reduce:transform-none"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="cell-primary min-w-0 truncate text-[11px]">{entry.description}</span>
                          <Money
                            size="sm"
                            polarity={isDebit ? 'negative' : 'positive'}
                            value={
                              isDebit
                                ? `+${formatMoney(entry.debit, entryCurrency)}`
                                : `-${formatMoney(entry.credit, entryCurrency)}`
                            }
                          />
                        </div>
                        <p className="cell-secondary mt-0.5">{formatDate(entry.occurredAt)}</p>
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          </aside>
        )}
      </div>
      <ConfirmModal
        open={confirm?.type === 'archive' || confirm?.type === 'restore'}
        onClose={() => setConfirm(null)}
        title={confirm?.type === 'restore' ? 'Restore this employee?' : 'Archive this employee?'}
        description={
          confirm?.type === 'restore'
            ? `${confirm?.employee.name} will be active again.`
            : `${confirm?.employee.name} will be hidden from active lists. Their advances and history are kept, and you can restore them any time.`
        }
        confirmLabel={confirm?.type === 'restore' ? 'Restore' : 'Archive'}
        onConfirm={async () => {
          if (!confirm || confirm.type === 'delete' || confirmBusy) return
          setConfirmBusy(true)
          try {
            await employeesApi.update(confirm.employee.id, { status: confirm.type === 'archive' ? 'INACTIVE' : 'ACTIVE' })
            await queryClient.invalidateQueries({ queryKey: ['employees'] })
            showToast(confirm.type === 'archive' ? 'Employee archived.' : 'Employee restored.', 'success')
            setConfirm(null)
          } catch (error) {
            showToast(apiErrorMessage(error, 'Could not change this employee.'), 'error')
          } finally {
            setConfirmBusy(false)
          }
        }}
      />
      <ConfirmModal
        open={confirm?.type === 'delete'}
        onClose={() => setConfirm(null)}
        title={confirm?.type === 'delete' && confirm.blockers.length ? 'This employee cannot be deleted' : 'Delete this employee?'}
        description={
          confirm?.type === 'delete'
            ? confirm.blockers.length
              ? `${confirm.employee.name} has ${confirm.blockers.join(' and ')}. Archive instead to keep the history.`
              : `${confirm.employee.name} has no history and will be deleted for good. This cannot be undone.`
            : ''
        }
        confirmLabel={confirm?.type === 'delete' && confirm.blockers.length ? 'Archive instead' : 'Delete'}
        confirmVariant={confirm?.type === 'delete' && confirm.blockers.length ? 'primary' : 'danger'}
        onConfirm={async () => {
          if (!confirm || confirm.type !== 'delete' || confirmBusy) return
          setConfirmBusy(true)
          try {
            if (confirm.blockers.length) await employeesApi.update(confirm.employee.id, { status: 'INACTIVE' })
            else await employeesApi.remove(confirm.employee.id)
            await queryClient.invalidateQueries({ queryKey: ['employees'] })
            showToast(confirm.blockers.length ? 'Employee archived.' : 'Employee deleted.', 'success')
            setConfirm(null)
          } catch (error) {
            showToast(apiErrorMessage(error, 'Could not complete this.'), 'error')
          } finally {
            setConfirmBusy(false)
          }
        }}
      />

      <AddEmployeeDrawer
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSubmit={handleCreateEmployee}
        submitting={createEmployee.isPending}
      />
      <NewAdvanceDrawer
        open={advanceOpen}
        onClose={() => { setAdvanceOpen(false); setAdvanceTarget(null) }}
        employee={advanceTarget}
        onSuccess={() => {
          if (advanceTarget?.id === selectedId) {
            employeeDetailQuery.refetch()
          }
        }}
      />
      <RepaymentModal
        open={repayOpen}
        onClose={() => { setRepayOpen(false); setAdvanceTarget(null) }}
        employee={advanceTarget}
        onSuccess={() => {
          if (advanceTarget?.id === selectedId) {
            employeeDetailQuery.refetch()
          }
        }}
      />
    </div>
  )
}
