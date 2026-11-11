import { Download, TrendingUp, TrendingDown, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { debtsApi } from '../../api/debts'
import { exportsApi } from '../../api/exports'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useQuery } from '@tanstack/react-query'
import { Button } from '../../components/ui/Button'
import { DataTable } from '../../components/ui/DataTable'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar } from '../../components/ui/FilterToolbar'
import { Pagination } from '../../components/ui/Pagination'
import { StatCard } from '../../components/ui/StatCard'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { formatDateTime, formatMoney } from '../../lib/formatters'

const PAGE_SIZE = 12

function entityLink(row: { accountType: string; partyId: string | null; accountId: string }) {
  if (row.accountType === 'CUSTOMER' && row.partyId) return `/customers/${row.partyId}`
  if (row.accountType === 'DRIVER' && row.partyId) return `/drivers/${row.partyId}`
  if (row.accountType === 'MERCHANT' && row.partyId) return `/merchants?highlight=${row.partyId}`
  if (row.accountType === 'EMPLOYEE' && row.partyId) return `/employees`
  return `/accounts?account=${row.accountId}`
}

export function DebtsPage() {
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [accountType, setAccountType] = useState('all')
  const [direction, setDirection] = useState('all')
  const debouncedSearch = useDebouncedValue(search, 300)
  const { run: runExport, loading: exportLoading } = useAsyncAction()

  const query = useQuery({
    queryKey: ['debts', page, debouncedSearch, accountType, direction],
    queryFn: ({ signal }) =>
      debtsApi.list(
        {
          page,
          pageSize: PAGE_SIZE,
          search: debouncedSearch || undefined,
          accountType: accountType === 'all' ? undefined : accountType,
          direction: direction === 'all' ? undefined : (direction as 'OWES_US' | 'WE_OWE'),
        },
        signal,
      ),
  })

  const rows = query.data?.data ?? []
  const pagination = query.data?.pagination
  const summary = query.data?.summary as { owesUs?: number; weOwe?: number; totalOpenAccounts?: number } | undefined

  const kpis = useMemo(
    () => ({
      open: summary?.totalOpenAccounts ?? 0,
      owesUs: summary?.owesUs ?? 0,
      weOwe: summary?.weOwe ?? 0,
    }),
    [summary],
  )

  if (query.isLoading && !query.data) {
    return (
      <div className="page-container">
        <TableSkeleton rows={8} />
      </div>
    )
  }

  return (
    <div className="page-container flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-end gap-3">
        <h1 className="sr-only">Who Owes Money</h1>
        <Button
          variant="secondary"
          size="sm"
          icon={<Download className="size-4" />}
          loading={exportLoading}
          onClick={() =>
            runExport(
              () =>
                exportsApi.debts({
                  format: 'xlsx',
                  search: debouncedSearch || undefined,
                  accountType: accountType === 'all' ? undefined : accountType,
                  direction: direction === 'all' ? undefined : direction,
                }),
              'List downloaded.',
            )
          }
        >
          Export
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="People with a balance" value={String(kpis.open)} icon={Users} accent="finance" />
        <StatCard label="Owes us" value={kpis.owesUs} icon={TrendingUp} accent="ops" share={kpis.open > 0 ? kpis.owesUs / kpis.open : undefined} shareLabel="Share of open balances that owe us" />
        <StatCard label="We owe" value={kpis.weOwe} icon={TrendingDown} accent="warning" share={kpis.open > 0 ? kpis.weOwe / kpis.open : undefined} shareLabel="Share of open balances we owe" />
      </div>

      <FilterToolbar
        search={search}
        onSearchChange={(v) => {
          setSearch(v)
          setPage(1)
        }}
        searchPlaceholder="Search name or code…"
        filters={
          <>
            <FilterSelect
              label="Type"
              value={accountType}
              onChange={(v) => {
                setAccountType(v)
                setPage(1)
              }}
              options={[
                { value: 'all', label: 'All types' },
                { value: 'CUSTOMER', label: 'Customer' },
                { value: 'MERCHANT', label: 'Merchant' },
                { value: 'DRIVER', label: 'Driver' },
                { value: 'EMPLOYEE', label: 'Employee' },
              ]}
            />
            <FilterSelect
              label="Direction"
              value={direction}
              onChange={(v) => {
                setDirection(v)
                setPage(1)
              }}
              options={[
                { value: 'all', label: 'All' },
                { value: 'OWES_US', label: 'Owes us' },
                { value: 'WE_OWE', label: 'We owe' },
              ]}
            />
          </>
        }
      />

      <DataTable>
        <table className="ui-table w-full">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Direction</th>
              <th className="col-numeric">Remaining</th>
              <th>Since</th>
              <th>Last activity</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-sm text-[var(--color-text-muted)]">
                  No outstanding balances for these filters.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.accountId} className="is-clickable" onClick={() => navigate(entityLink(r))}>
                  <td onClick={(e) => e.stopPropagation()}>
                    <Link to={entityLink(r)} className="font-medium text-[var(--color-accent)] hover:underline">
                      {r.party.name}
                    </Link>
                  </td>
                  <td>{r.accountType}</td>
                  <td>
                    <StatusBadge
                      variant={r.direction === 'OWES_US' ? 'warning' : 'info'}
                      label={r.direction === 'OWES_US' ? 'Owes us' : 'We owe'}
                    />
                  </td>
                  <td className="col-numeric">{formatMoney(r.balance, r.currency.code)}</td>
                  <td>{r.since ? formatDateTime(r.since) : '—'}</td>
                  <td>{r.lastActivity ? formatDateTime(r.lastActivity) : '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </DataTable>

      <Pagination
        page={page}
        totalPages={pagination?.totalPages ?? 1}
        totalItems={pagination?.total ?? rows.length}
        pageSize={PAGE_SIZE}
        onPageChange={setPage}
      />
    </div>
  )
}
