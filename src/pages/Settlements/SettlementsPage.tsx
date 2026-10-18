import {
  ArrowRight,
  CircleAlert,
  Handshake,
  History,
  MoreHorizontal,
  Plus,
  Truck,
  Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { apiErrorMessage } from '../../api/client'
import type { ApiAccountListItem } from '../../api/types'
import { useApp } from '../../app/providers/AppProvider'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { Button, IconButton } from '../../components/ui/Button'
import { Card, CardHeader, SectionHeading } from '../../components/ui/Card'
import { DataTable, DataTableShell } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar, useActiveFilterCount } from '../../components/ui/FilterToolbar'
import { IconChip } from '../../components/ui/IconChip'
import { Money } from '../../components/ui/Money'
import { Pagination } from '../../components/ui/Pagination'
import { StatCard } from '../../components/ui/StatCard'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { useAccounts } from '../../hooks/queries/useAccounts'
import { useSettlements } from '../../hooks/queries/useSettlements'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { cardAccentVars, type AccentFamily } from '../../lib/accents'
import { cn } from '../../lib/cn'
import { compareDecimalStrings, formatDate, formatMoney, isPositiveDecimal } from '../../lib/formatters'
import { formatMultiCurrency } from '../../lib/multiCurrency'
import { SettleAccountModal, type SettleAccountTarget } from './SettleAccountModal'

const PAGE_SIZE = 8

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

function accountAccent(type: string | null | undefined): AccentFamily {
  return type === 'DRIVER' ? 'delivery' : 'finance'
}

function accountIcon(type: string | null | undefined): LucideIcon {
  return type === 'DRIVER' ? Truck : Users
}

function aggregateBalancesByCurrency(accounts: ApiAccountListItem[]) {
  const totals = new Map<string, number>()
  for (const account of accounts) {
    if (!isPositiveDecimal(account.balance)) continue
    const code = account.currency.code
    totals.set(code, (totals.get(code) ?? 0) + Number.parseFloat(account.balance))
  }
  return Array.from(totals.entries()).map(([code, amount]) => ({
    code,
    amount: amount.toFixed(2),
  }))
}

function toSettleTarget(account: ApiAccountListItem): SettleAccountTarget {
  return {
    id: account.id,
    name: account.name,
    code: account.code,
    balance: account.balance,
    currency: account.currency,
  }
}

function settlementStatusVariant(status: string) {
  if (status === 'MATCHED') return 'success' as const
  if (status === 'DIFFERENCE') return 'warning' as const
  return 'info' as const
}

function settlementStatusLabel(status: string) {
  if (status === 'MATCHED') return 'Matched'
  if (status === 'DIFFERENCE') return 'Difference'
  return 'Pending'
}

function formatAccountType(type: string | null | undefined) {
  if (!type) return '—'
  return type.charAt(0) + type.slice(1).toLowerCase()
}

export function SettlementsPage() {
  const { showToast } = useApp()

  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [settleOpen, setSettleOpen] = useState(false)
  const [settleTarget, setSettleTarget] = useState<SettleAccountTarget | null>(null)
  const [menuId, setMenuId] = useState<string | null>(null)

  const debouncedSearch = useDebouncedValue(search, 300)

  const settlementsQuery = useSettlements({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    accountType: typeFilter === 'all' ? undefined : typeFilter === 'driver' ? 'DRIVER' : 'EMPLOYEE',
  })

  const summaryQuery = useSettlements({ page: 1, pageSize: 1 })
  const openDriversQuery = useAccounts({ type: 'DRIVER', outstanding: true, page: 1, pageSize: 100 })
  const openEmployeesQuery = useAccounts({ type: 'EMPLOYEE', outstanding: true, page: 1, pageSize: 100 })

  const settlements = settlementsQuery.data?.data ?? []
  const pagination = settlementsQuery.data?.pagination
  const totalPages = pagination?.totalPages ?? 1
  const settlementSummary = summaryQuery.data?.summary

  const openAccounts = useMemo(
    () =>
      [...(openDriversQuery.data?.data ?? []), ...(openEmployeesQuery.data?.data ?? [])].filter(
        (a) => (a.type === 'DRIVER' || a.type === 'EMPLOYEE') && isPositiveDecimal(a.balance),
      ),
    [openDriversQuery.data?.data, openEmployeesQuery.data?.data],
  )

  const kpis = useMemo(() => {
    const pendingByCurrency = aggregateBalancesByCurrency(openAccounts)
    return {
      driverOpen: openAccounts.filter((a) => a.type === 'DRIVER').length,
      employeeAdvances: openAccounts.filter((a) => a.type === 'EMPLOYEE').length,
      pendingAmount: formatMultiCurrency(pendingByCurrency),
      historyCount: settlementSummary?.totalSettlements ?? 0,
    }
  }, [openAccounts, settlementSummary])

  const tableKey = `${debouncedSearch}-${typeFilter}-${page}`
  const activeFilterCount = useActiveFilterCount({ type: typeFilter }) + (search ? 1 : 0)

  const clearFilters = () => {
    setSearch('')
    setTypeFilter('all')
    setPage(1)
  }

  const openSettle = () => {
    const first = openAccounts[0]
    if (first) {
      setSettleTarget(toSettleTarget(first))
      setSettleOpen(true)
    } else {
      showToast('Nobody has a balance to check.', 'info')
    }
  }

  const listError = settlementsQuery.error
  const isLoading = settlementsQuery.isLoading && !settlementsQuery.data

  return (
    <div className="page-container flex flex-col gap-5">
      <section>
        <SectionHeading
          label="Balance Checks"
          accent="finance"
          action={
            <Button icon={<Plus className="size-4" />} onClick={openSettle}>
              Record a Count
            </Button>
          }
        />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <HeadlineFigure label="Balances to Check" value={kpis.pendingAmount} icon={Handshake} />
          <StatCard label="Drivers With a Balance" value={kpis.driverOpen} icon={Truck} accent="delivery" />
          <StatCard label="Staff With Advances" value={kpis.employeeAdvances} icon={Users} accent="warning" />
          <StatCard label="Past Checks" value={kpis.historyCount} icon={History} accent="finance" />
        </div>
      </section>

      {openAccounts.length > 0 && (
        <Card className="overflow-hidden" accent="finance">
          <CardHeader bordered icon={Handshake} accent="finance" title="Balances To Check" />
          <div className="grid grid-cols-1 gap-2.5 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {openAccounts.map((a) => {
              const family = accountAccent(a.type)
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    setSettleTarget(toSettleTarget(a))
                    setSettleOpen(true)
                  }}
                  className="group ui-card ui-card-accent ui-card-interactive flex items-center gap-3 p-3 text-left"
                  style={cardAccentVars(family)}
                >
                  <IconChip icon={accountIcon(a.type)} family={family} size="md" motion="lift" />
                  <span className="cell-primary min-w-0 flex-1 truncate">{a.name}</span>
                  <Money
                    value={formatMoney(a.balance, a.currency.code)}
                    size="md"
                    polarity="negative"
                    className="shrink-0"
                  />
                  <ArrowRight
                    className="size-3.5 shrink-0 text-[var(--color-text-faint)] transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:translate-x-1 motion-reduce:transform-none"
                    aria-hidden
                  />
                </button>
              )
            })}
          </div>
        </Card>
      )}

      <DataTableShell>
        <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-header)] p-4">
          <FilterToolbar
            embedded
            search={search}
            onSearchChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
            searchPlaceholder="Search account name, code…"
            filters={
              <FilterSelect
                label="Type"
                value={typeFilter}
                onChange={(v) => {
                  setTypeFilter(v)
                  setPage(1)
                }}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'driver', label: 'Drivers' },
                  { value: 'employee', label: 'Employees' },
                ]}
              />
            }
            activeFilterCount={activeFilterCount}
            onClear={clearFilters}
          />
        </div>

        {listError ? (
          <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
            <IconChip icon={CircleAlert} family="danger" size="lg" motion="none" />
            <p className="text-[13px] text-[var(--color-danger-text)]">
              {apiErrorMessage(listError, 'Could not load the balance checks.')}
            </p>
          </div>
        ) : isLoading ? (
          <TableSkeleton rows={PAGE_SIZE} cols={8} />
        ) : settlements.length === 0 ? (
          <EmptyState
            title="No balance checks yet"
            message="Past balance checks will appear here."
            icon={Handshake}
            accent="finance"
          />
        ) : (
          <>
            <DataTable animateKey={tableKey}>
              <table
                className="ui-table w-full min-w-[900px] text-left text-[13px]"
                style={cardAccentVars('finance')}
              >
                <thead>
                  <tr>
                    <th className="text-left">Name</th>
                    <th className="text-left">Type</th>
                    <th className="col-numeric">System Total</th>
                    <th className="col-numeric">Counted</th>
                    <th className="col-numeric">Difference</th>
                    <th className="text-left">Status</th>
                    <th className="text-left">Date</th>
                    <th className="col-actions" />
                  </tr>
                </thead>
                <tbody>
                  {settlements.map((s) => {
                    const family = accountAccent(s.accountType)
                    const hasDifference = compareDecimalStrings(s.difference ?? '0', '0') !== 0
                    return (
                      <tr key={s.id} style={cardAccentVars(family)}>
                        <td>
                          <div className="flex min-w-0 items-center gap-2.5">
                            <IconChip icon={accountIcon(s.accountType)} family={family} size="sm" motion="none" />
                            <span className="cell-primary truncate">{s.accountName}</span>
                          </div>
                        </td>
                        <td>
                          <span className="cell-secondary">{formatAccountType(s.accountType)}</span>
                        </td>
                        <td className="col-numeric">
                          <Money value={formatMoney(s.systemBalance, s.currency.code)} size="sm" />
                        </td>
                        <td className="col-numeric">
                          <Money value={formatMoney(s.submittedAmount, s.currency.code)} size="sm" />
                        </td>
                        <td className="col-numeric">
                          <Money
                            value={formatMoney(s.difference, s.currency.code)}
                            size="md"
                            polarity={hasDifference ? 'negative' : 'none'}
                          />
                        </td>
                        <td>
                          <StatusBadge
                            label={settlementStatusLabel(s.status)}
                            variant={settlementStatusVariant(s.status)}
                          />
                        </td>
                        <td>
                          <span className="cell-secondary">{formatDate(s.settledAt)}</span>
                        </td>
                        <td className="col-actions">
                          <ActionMenu
                            open={menuId === s.id}
                            onClose={() => setMenuId(null)}
                            className={cn('row-actions', menuId === s.id && 'is-open')}
                            trigger={
                              <IconButton
                                label="Actions"
                                tooltip={false}
                                onClick={() => setMenuId(menuId === s.id ? null : s.id)}
                              >
                                <MoreHorizontal className="size-4" />
                              </IconButton>
                            }
                            items={[{ label: 'View Details', onClick: () => showToast(s.notes ?? 'No notes.', 'info') }]}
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
              totalItems={pagination?.total ?? settlements.length}
              pageSize={PAGE_SIZE}
            />
          </>
        )}
      </DataTableShell>

      <SettleAccountModal
        open={settleOpen}
        onClose={() => {
          setSettleOpen(false)
          setSettleTarget(null)
        }}
        account={settleTarget}
        onSaved={(result) => {
          const diff = Number.parseFloat(result.difference)
          const msg =
            diff === 0
              ? 'Count matches the system.'
              : `Count saved. Difference: ${formatMoney(result.difference, result.currency.code)}. No money was moved.`
          showToast(msg, diff === 0 ? 'success' : 'info')
          setSettleOpen(false)
          setSettleTarget(null)
        }}
      />
    </div>
  )
}
