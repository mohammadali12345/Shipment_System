import {
  ArrowUpRight,
  BookOpen,
  CircleAlert,
  CreditCard,
  Download,
  Plus,
  Receipt,
  TrendingDown,
  Truck,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { apiErrorMessage } from '../../api/client'
import { financeApi, type OfficeExpenseSummaryRow } from '../../api/finance'
import { exportsApi } from '../../api/exports'
import { Button } from '../../components/ui/Button'
import { SectionHeading } from '../../components/ui/Card'
import { DataTable, DataTableShell } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar, useActiveFilterCount } from '../../components/ui/FilterToolbar'
import { IconChip } from '../../components/ui/IconChip'
import { Money } from '../../components/ui/Money'
import { Pagination } from '../../components/ui/Pagination'
import { StatCard } from '../../components/ui/StatCard'
import { ModuleInsight } from '../../components/ui/ModuleInsight'
import { useDashboardAnalytics } from '../../hooks/queries/useDashboard'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { useExpenses } from '../../hooks/queries/useExpenses'
import { RemotePicker } from '../../components/forms/RemotePicker'
import { useLoadSearch } from '../../hooks/queries/usePickerOptions'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { EXPENSE_CATEGORIES } from '../../lib/expenseCategories'
import { cardAccentVars, chipVars } from '../../lib/accents'
import { cn } from '../../lib/cn'
import { formatDate, formatMoney } from '../../lib/formatters'
import { formatMultiCurrency } from '../../lib/multiCurrency'
import { RecordExpenseDrawer } from './RecordExpenseDrawer'
import { ReverseModal, type ReverseTarget } from '../../components/finance/ReverseModal'
import { useAuth } from '../../app/providers/AuthProvider'
import { useQuickIntent } from '../../lib/useQuickIntent'

const PAGE_SIZE = 25 // large volumes: fewer page turns

/* ─── Office breakdown chart ────────────────────────────────────────────── */

function buildOfficeChartData(rows: OfficeExpenseSummaryRow[]) {
  const map = new Map<string, { expenseType: string; Turkey: number; Lebanon: number }>()
  for (const r of rows) {
    const key = r.expenseType || 'OTHER'
    const entry = map.get(key) ?? { expenseType: key, Turkey: 0, Lebanon: 0 }
    const val = parseFloat(r.total) || 0
    if (r.office === 'TURKEY') entry.Turkey += val
    else if (r.office === 'LEBANON') entry.Lebanon += val
    map.set(key, entry)
  }
  return Array.from(map.values()).map((e) => ({
    ...e,
    expenseType: e.expenseType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
  }))
}

function OfficeBreakdownChart() {
  const q = useQuery({
    queryKey: ['finance', 'office-expenses', 'chart'],
    queryFn: ({ signal }) => financeApi.officeExpenses({ signal }),
    staleTime: 60_000,
  })

  const chartData = useMemo(() => buildOfficeChartData(q.data?.summary ?? []), [q.data])

  if (!q.data || chartData.length === 0) return null

  const fmt = (v: number) => {
    if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`
    if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(0)}k`
    return v.toFixed(0)
  }

  return (
    <div className="ui-card overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-[var(--color-border)] px-5 py-3.5">
        <div>
          <h2 className="text-[13px] font-bold text-[var(--color-text-primary)]">Turkey vs Lebanon Expenses</h2>
          <p className="text-[11.5px] text-[var(--color-text-muted)]">Office breakdown by expense type (all time)</p>
        </div>
      </div>
      <div className="p-4 pt-3">
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 4 }} barCategoryGap="24%">
            <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
            <XAxis
              dataKey="expenseType"
              tick={{ fontSize: 10.5, fill: 'var(--color-text-muted)' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 10.5, fill: 'var(--color-text-muted)' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={fmt}
              width={44}
            />
            <Tooltip
              formatter={(value, name) => [fmt(Number(value ?? 0)), name]}
              contentStyle={{
                background: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: 12,
                boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
              }}
              labelStyle={{ fontWeight: 600, marginBottom: 4, color: 'var(--color-text-primary)' }}
            />
            <Legend wrapperStyle={{ fontSize: 11, paddingTop: 10 }} iconType="circle" iconSize={8} />
            <Bar dataKey="Turkey" fill="var(--accent-warning-solid)" radius={[3, 3, 0, 0]} maxBarSize={24} />
            <Bar dataKey="Lebanon" fill="var(--accent-ops-solid)" radius={[3, 3, 0, 0]} maxBarSize={24} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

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

/** Tinted category marker — same label, readable grouping. */
function CategoryChip({ category, label }: { category: string; label?: string }) {
  return (
    <span
      className="inline-flex items-center rounded-[var(--radius-xs)] border px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap"
      style={{
        ...chipVars('finance'),
        color: 'var(--chip-fg)',
        backgroundColor: 'var(--chip-bg)',
        borderColor: 'var(--chip-border)',
      }}
    >
      {label ?? categoryLabel(category)}
    </span>
  )
}

function categoryLabel(category: string): string {
  return EXPENSE_CATEGORIES.find((c) => c.value === category)?.label ?? category.replace(/_/g, ' ')
}

function buildListFilters(typeFilter: string, loadFilter: string) {
  const filters: {
    loadLinked?: boolean
    category?: string
    loadId?: string
  } = {}

  if (typeFilter === 'load') filters.loadLinked = true
  else if (typeFilter === 'operating') filters.loadLinked = false
  else if (typeFilter === 'customs') filters.category = 'CUSTOMS'
  else if (typeFilter === 'transport') filters.category = 'TURKEY_TRUCKING'

  if (loadFilter === 'none') filters.loadLinked = false
  else if (loadFilter !== 'all') filters.loadId = loadFilter

  return filters
}

export function ExpensesPage() {
  const { run: runExport, loading: exportLoading } = useAsyncAction()
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [loadFilter, setLoadFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const { can } = useAuth()
  const canReverse = can('finance:reverse')
  const [reverseTarget, setReverseTarget] = useState<ReverseTarget | null>(null)
  useQuickIntent('new', () => setDrawerOpen(true))

  const debouncedSearch = useDebouncedValue(search, 300)
  const listFilters = buildListFilters(typeFilter, loadFilter)

  const expensesQuery = useExpenses({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    ...listFilters,
  })

  const summaryQuery = useExpenses({ page: 1, pageSize: 1 })

  const expenses = expensesQuery.data?.data ?? []
  const summary = summaryQuery.data?.summary
  const pagination = expensesQuery.data?.pagination
  const totalPages = pagination?.totalPages ?? 1

  const statsQuery = useDashboardAnalytics(30)
  const monthRows = statsQuery.data?.expensesThisMonth
  const officeTotal = (office: string) =>
    (monthRows ?? []).filter((r) => r.office === office).map((r) => formatMoney(r.amount, r.code)).join(' · ') || 'None'
  const officeCount = (office: string) => (monthRows ?? []).filter((r) => r.office === office).reduce((n, r) => n + r.count, 0)

  const kpis = useMemo(
    () => ({
      totalsByCurrency: formatMultiCurrency(summary?.totalsByCurrency ?? []),
      loadLinkedCount: summary?.loadLinkedCount ?? 0,
      operatingCount: summary?.operatingCount ?? 0,
      totalExpenses: summary?.totalExpenses ?? 0,
    }),
    [summary],
  )

  const tableKey = `${debouncedSearch}-${typeFilter}-${loadFilter}-${page}`
  const activeFilterCount = useActiveFilterCount({ type: typeFilter, load: loadFilter }) + (search ? 1 : 0)

  const clearFilters = () => {
    setSearch('')
    setTypeFilter('all')
    setLoadFilter('all')
    setPage(1)
  }

  const filterControls = (
    <>
      <FilterSelect
        label="Expense Type"
        value={typeFilter}
        onChange={(v) => {
          setTypeFilter(v)
          setPage(1)
        }}
        options={[
          { value: 'all', label: 'All' },
          { value: 'load', label: 'For a load' },
          { value: 'operating', label: 'Operating' },
          { value: 'customs', label: 'Customs' },
          { value: 'transport', label: 'Transport' },
        ]}
      />
      <div className="min-w-[200px]">
        <RemotePicker
          label="Load"
          value={loadFilter === 'all' || loadFilter === 'none' ? '' : loadFilter}
          onChange={(id) => {
            setLoadFilter(id || 'all')
            setPage(1)
          }}
          useOptions={useLoadSearch}
          clearLabel="All loads"
        />
      </div>
    </>
  )

  const listError = expensesQuery.error
  const isLoading = expensesQuery.isLoading && !expensesQuery.data

  return (
    <div className="page-container flex flex-col gap-5">
      {monthRows ? (
        <ModuleInsight
          title="Spending this month"
          subtitle="Expenses dated this month, not reversed, by office"
          icon={CreditCard}
          accent="finance"
          total={officeCount('TURKEY') + officeCount('LEBANON') + officeCount('COMPANY')}
          totalLabel="expenses recorded this month"
          segments={[
            { key: 'TURKEY', label: 'Turkey office', value: officeCount('TURKEY'), color: 'var(--chart-2)' },
            { key: 'LEBANON', label: 'Lebanon office', value: officeCount('LEBANON'), color: 'var(--chart-3)' },
            { key: 'COMPANY', label: 'Company', value: officeCount('COMPANY'), color: 'var(--chart-1)' },
          ]}
          metrics={[
            { label: 'Turkey office', value: officeTotal('TURKEY') },
            { label: 'Lebanon office', value: officeTotal('LEBANON') },
            { label: 'Company', value: officeTotal('COMPANY') },
          ]}
        />
      ) : null}
      <section>
        <SectionHeading
          label="Expense Summary"
          accent="finance"
          action={
            <Button icon={<Plus className="size-4" />} onClick={() => setDrawerOpen(true)}>
              Record Expense
            </Button>
          }
        />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <HeadlineFigure label="Expenses This Month" value={kpis.totalsByCurrency} icon={CreditCard} />
          <StatCard label="Load Expenses" value={kpis.loadLinkedCount} icon={Truck} accent="transport" />
          <StatCard label="Running Costs" value={kpis.operatingCount} icon={TrendingDown} accent="warning" />
          <StatCard label="All Expenses" value={kpis.totalExpenses} icon={BookOpen} accent="finance" />
        </div>
      </section>

      <OfficeBreakdownChart />

      <div className="flex justify-end">
        <Button
          variant="secondary"
          size="sm"
          icon={<Download className="size-4" />}
          disabled={exportLoading}
          onClick={() =>
            runExport(
              () =>
                exportsApi.expenses({
                  search: debouncedSearch || undefined,
                  ...listFilters,
                }),
              'Expenses export downloaded.',
            )
          }
        >
          Export
        </Button>
      </div>

      <DataTableShell>
        <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-header)] p-4">
          <FilterToolbar
            embedded
            search={search}
            onSearchChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
            searchPlaceholder="Search expense #, label, load…"
            filters={filterControls}
            activeFilterCount={activeFilterCount}
            onClear={clearFilters}
          />
        </div>

        {listError ? (
          <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
            <IconChip icon={CircleAlert} family="danger" size="lg" motion="none" />
            <p className="text-[13px] text-[var(--color-danger-text)]">
              {apiErrorMessage(listError, 'Failed to load expenses.')}
            </p>
          </div>
        ) : isLoading ? (
          <TableSkeleton rows={PAGE_SIZE} cols={7} />
        ) : expenses.length === 0 ? (
          <EmptyState
            title="No expenses found"
            message="Try adjusting your search or filters."
            icon={Receipt}
            accent="finance"
            action={
              <Button icon={<Plus className="size-4" />} onClick={() => setDrawerOpen(true)}>
                Record Expense
              </Button>
            }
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
                    <th className="text-left">Expense #</th>
                    <th className="text-left">Label</th>
                    <th className="text-left">Load</th>
                    <th className="text-left">Category</th>
                    <th className="col-numeric">Amount</th>
                    <th className="text-left">Expense Date</th>
                    <th className="text-left">Recorded On</th>
                    <th className="text-left">Recorded By</th>
                    {canReverse ? <th /> : null}
                  </tr>
                </thead>
                <tbody>
                  {expenses.map((e) => (
                    <tr key={e.id} className={e.reversedAt ? 'opacity-60' : undefined}>
                      <td>
                        <div className="flex min-w-0 items-center gap-2.5">
                          <IconChip icon={Receipt} family="finance" size="sm" motion="none" />
                          <span className="cell-primary truncate">{e.expenseNumber}</span>
                          {e.reversedAt ? <span className="rounded-[var(--radius-xs)] bg-[var(--color-surface-muted)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--color-text-secondary)]">Reversed</span> : null}
                          {e.nonCash ? <span title="A company loss recorded from a cash count, a driver shortage or a goods refund. No cash moved through this expense." className="rounded-[var(--radius-xs)] bg-[var(--color-warning-bg)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--color-warning-text)]">Company loss</span> : null}
                        </div>
                      </td>
                      <td>
                        <span className="text-[var(--color-text-secondary)]">{e.description}</span>
                      </td>
                      <td>
                        {e.load ? (
                          <Link
                            to={`/loads/${e.load.id}`}
                            className="group/load inline-flex items-center gap-1 font-semibold text-[var(--color-brand-link)] transition-colors duration-[var(--motion-fast)] hover:text-[var(--accent-transport-fg)]"
                          >
                            {e.load.loadNumber}
                            <ArrowUpRight
                              className="size-3 opacity-0 transition-[opacity,transform] duration-[var(--motion-fast)] group-hover/load:translate-x-px group-hover/load:opacity-100 motion-reduce:transform-none"
                              aria-hidden
                            />
                          </Link>
                        ) : (
                          <span className="cell-secondary">—</span>
                        )}
                      </td>
                      <td>
                        <CategoryChip category={e.category} label={e.categoryLabel} />
                      </td>
                      <td className="col-numeric">
                        <Money value={formatMoney(e.amount, e.currency.code)} size="md" />
                      </td>
                      <td>
                        <span className="cell-secondary">{formatDate(e.expenseDate)}</span>
                      </td>
                      <td><span className="cell-secondary">{formatDate(e.createdAt)}</span></td>
                      <td>
                        <span className="cell-secondary">{e.createdBy?.name ?? '—'}</span>
                      </td>
                      {canReverse ? (
                        <td>
                          {e.reversedAt || e.nonCash ? null : (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setReverseTarget({ kind: 'EXPENSE', id: e.id, label: `Expense ${e.expenseNumber} · ${formatMoney(e.amount, e.currency.code)}` })}
                            >
                              Reverse
                            </Button>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTable>
            <Pagination
              page={page}
              totalPages={totalPages}
              onPageChange={setPage}
              totalItems={pagination?.total ?? expenses.length}
              pageSize={PAGE_SIZE}
            />
          </>
        )}
      </DataTableShell>

      <RecordExpenseDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} onSaved={() => setDrawerOpen(false)} />
      <ReverseModal target={reverseTarget} onClose={() => setReverseTarget(null)} />
    </div>
  )
}
