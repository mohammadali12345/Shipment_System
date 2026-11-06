import {
  BarChart3,
  BookOpen,
  Check,
  Download,
  FileText,
  Filter,
  PlaneTakeoff,
  Printer,
  Receipt,
  RefreshCw,
  Store,
  TrendingUp,
  Truck,
  Wallet,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { apiErrorMessage } from '../../api/client'
import { exportsApi } from '../../api/exports'
import { documentsApi } from '../../api/documents'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import type { ReportRow } from '../../api/types'
import { Button } from '../../components/ui/Button'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { IconChip } from '../../components/ui/IconChip'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { TabPanel, Tabs } from '../../components/ui/Tabs'
import { useReport } from '../../hooks/queries/useReports'
import { cardAccentVars, type AccentFamily } from '../../lib/accents'
import { formatMoney } from '../../lib/formatters'
import { cn } from '../../lib/cn'
import { useAuth } from '../../app/providers/AuthProvider'

const FINANCE_REPORT_IDS = new Set([
  'load-profit',
  'customer-balances',
  'driver-collections',
  'expenses',
  'outstanding',
  'merchant-activity',
  'regional-expenses',
  'monthly-profit',
])

function canViewReport(can: (p: import('../../auth/permissions').Permission) => boolean, reportId: string) {
  if (reportId === 'company-profit') return can('reports:profit')
  if (FINANCE_REPORT_IDS.has(reportId)) return can('finance:sensitive')
  return can('reports:read')
}

const REPORT_CATEGORIES = [
  { id: 'operations', label: 'Operations', count: 12 },
  { id: 'finance', label: 'Finance', count: 8 },
  { id: 'delivery', label: 'Delivery', count: 6 },
]

const REPORTS = [
  { id: 'load-profit', category: 'finance', name: 'Load Profitability', description: 'Shipping income, costs and profit for each load' },
  { id: 'customer-balances', category: 'finance', name: 'Customer Balances', description: 'What each customer still owes' },
  { id: 'driver-collections', category: 'delivery', name: 'Cash With Drivers', description: 'Customer cash each driver is holding' },
  { id: 'expenses', category: 'finance', name: 'Expenses Detail', description: 'Full transaction-level expense records with date, office, category, type, and employee' },
  { id: 'air-vs-sea', category: 'operations', name: 'Air vs Sea', description: 'How much each way ships and earns' },
  { id: 'monthly-shipping', category: 'operations', name: 'Monthly Shipping Summary', description: 'Shipments and shipping income by month' },
  { id: 'outstanding', category: 'finance', name: 'Who Owes What', description: 'Everyone with money owed, either way' },
  { id: 'merchant-activity', category: 'finance', name: 'Merchant Activity', description: 'Goods from each merchant and what we owe them' },
  { id: 'regional-expenses', category: 'finance', name: 'Turkey / Lebanon Expenses', description: 'Expenses by office, type (fixed/variable) and currency' },
  { id: 'monthly-profit', category: 'finance', name: 'Monthly Profit', description: 'Income, Turkey and Lebanon expenses, and net profit by month with bar chart' },
  {
    id: 'company-profit',
    category: 'finance',
    name: 'Company Profit',
    description: 'Shipping money collected, minus operating expenses, by currency. Goods money is shown separately and is not income.',
  },
]

const REPORT_VISUALS: Record<string, { icon: LucideIcon; accent: AccentFamily }> = {
  'load-profit': { icon: TrendingUp, accent: 'finance' },
  'customer-balances': { icon: Wallet, accent: 'finance' },
  'driver-collections': { icon: Truck, accent: 'delivery' },
  expenses: { icon: Receipt, accent: 'finance' },
  'air-vs-sea': { icon: PlaneTakeoff, accent: 'transport' },
  'monthly-shipping': { icon: BarChart3, accent: 'ops' },
  outstanding: { icon: BookOpen, accent: 'finance' },
  'merchant-activity': { icon: Store, accent: 'ops' },
  'regional-expenses': { icon: Receipt, accent: 'finance' },
  'monthly-profit': { icon: BarChart3, accent: 'finance' },
  'company-profit': { icon: TrendingUp, accent: 'finance' },
}

const CATEGORY_TABS = REPORT_CATEGORIES.map((c) => ({ value: c.id, label: c.label }))

const NUMERIC_KEYS = new Set([
  'value',
  'revenue',
  'shippingCharged',
  'shippingCollected',
  'goodsCollected',
  'commissionEarned',
  'unclassifiedPayments',
  'expenses',
  'profit',
  'turkeyExpenses',
  'lebanonExpenses',
])

// Reports that benefit from date range filter
const DATE_FILTERABLE = new Set([
  'expenses', 'monthly-profit', 'company-profit', 'regional-expenses', 'load-profit', 'monthly-shipping',
])

interface ReportFilters {
  dateFrom: string
  dateTo: string
}

// ---- Monthly Profit Chart (recharts) ----------------------------------------
function MonthlyProfitChart({ rows }: { rows: ReportRow[] }) {
  if (rows.length === 0) return null

  const chartData = rows.map((r) => {
    const turkey = parseFloat(String(r.turkeyExpenses ?? '0')) || 0
    const lebanon = parseFloat(String(r.lebanonExpenses ?? '0')) || 0
    const total = parseFloat(String(r.expenses ?? '0')) || 0
    const other = Math.max(0, total - turkey - lebanon)
    return {
      month: String(r.label ?? '').slice(0, 7),
      Income: parseFloat(String(r.shippingCollected ?? '0')) || 0,
      'Turkey Exp.': turkey,
      'Lebanon Exp.': lebanon,
      'Other Exp.': other,
      'Net Profit': parseFloat(String(r.profit ?? '0')) || 0,
    }
  })

  const currency = String(rows[0]?.currency ?? '')

  const fmt = (v: number) => formatMoney(Math.abs(v).toFixed(2), currency)

  return (
    <div className="border-b border-[var(--color-border)] p-4 pb-2">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
          Monthly Overview {currency ? `(${currency})` : ''}
        </p>
      </div>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={chartData} margin={{ top: 4, right: 4, left: 0, bottom: 4 }} barCategoryGap="20%">
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
          <XAxis
            dataKey="month"
            tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))}
            width={48}
          />
          <Tooltip
            formatter={(value) => [fmt(Number(value ?? 0)), '']}
            contentStyle={{
              background: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              fontSize: 12,
            }}
          />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
          <Bar dataKey="Income" fill="var(--accent-ops-solid)" radius={[3, 3, 0, 0]} maxBarSize={24} />
          <Bar dataKey="Turkey Exp." fill="var(--accent-warning-solid)" radius={[3, 3, 0, 0]} maxBarSize={24} />
          <Bar dataKey="Lebanon Exp." fill="var(--accent-transport-solid)" radius={[3, 3, 0, 0]} maxBarSize={24} />
          <Bar dataKey="Other Exp." fill="var(--accent-delivery-solid)" radius={[3, 3, 0, 0]} maxBarSize={24} />
          <Bar dataKey="Net Profit" fill="var(--accent-success-solid)" radius={[3, 3, 0, 0]} maxBarSize={24} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// ---- Load Profit Chart -------------------------------------------------------
function LoadProfitChart({ rows }: { rows: ReportRow[] }) {
  if (rows.length < 2) return null

  const chartData = rows.map((r) => ({
    load: String(r.label ?? ''),
    Revenue: parseFloat(String(r.revenue ?? '0')) || 0,
    Expenses: parseFloat(String(r.expenses ?? '0')) || 0,
    Profit: parseFloat(String(r.profit ?? '0')) || 0,
  }))

  return (
    <div className="border-b border-[var(--color-border)] p-4 pb-2">
      <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Load Performance</p>
      <ResponsiveContainer width="100%" height={180}>
        <BarChart data={chartData} margin={{ top: 4, right: 4, left: 0, bottom: 4 }} barCategoryGap="25%">
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
          <XAxis dataKey="load" tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} axisLine={false} tickLine={false} width={44} tickFormatter={(v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))} />
          <Tooltip
            contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', fontSize: 12 }}
          />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
          <Bar dataKey="Revenue" fill="var(--accent-finance-fg, #1e40af)" radius={[3, 3, 0, 0]} maxBarSize={24} />
          <Bar dataKey="Expenses" fill="var(--color-warning-text, #d97706)" radius={[3, 3, 0, 0]} maxBarSize={24} />
          <Bar dataKey="Profit" fill="var(--color-success-text, #16a34a)" radius={[3, 3, 0, 0]} maxBarSize={24} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// ---- Air vs Sea Pie Chart ---------------------------------------------------
function AirVsSeaChart({ rows }: { rows: ReportRow[] }) {
  if (rows.length === 0) return null
  const total = rows.reduce((s, r) => s + (parseInt(String(r.value ?? '0'), 10) || 0), 0)
  if (total === 0) return null
  const chartData = rows.map((r) => ({
    name: String(r.label ?? ''),
    value: parseInt(String(r.value ?? '0'), 10) || 0,
  }))
  const COLORS = ['#2563eb', '#0891b2']
  return (
    <div className="border-b border-[var(--color-border)] p-4 pb-2">
      <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Shipment Split</p>
      <div className="flex flex-wrap items-center gap-6">
        <ResponsiveContainer width={200} height={160}>
          <PieChart>
            <Pie
              data={chartData}
              cx="50%"
              cy="50%"
              innerRadius={48}
              outerRadius={72}
              paddingAngle={3}
              dataKey="value"
            >
              {chartData.map((_, i) => (
                <Cell key={i} fill={COLORS[i % COLORS.length]} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                background: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: 12,
              }}
              formatter={(v) => [`${Number(v ?? 0)} (${((Number(v ?? 0) / total) * 100).toFixed(1)}%)`, '']}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="flex flex-col gap-3">
          {chartData.map((d, i) => (
            <div key={d.name} className="flex items-center gap-2">
              <span className="size-3 shrink-0 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
              <span className="text-[13px] font-semibold text-[var(--color-text-primary)]">{d.value.toLocaleString()}</span>
              <span className="text-[12px] text-[var(--color-text-muted)]">{d.name}</span>
              <span className="ml-1 text-[11px] font-bold text-[var(--color-text-faint)]">
                {((d.value / total) * 100).toFixed(1)}%
              </span>
            </div>
          ))}
          <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">Total: {total.toLocaleString()} shipments</p>
        </div>
      </div>
    </div>
  )
}

// ---- Customer Balances Bar Chart --------------------------------------------
function CustomerBalancesChart({ rows }: { rows: ReportRow[] }) {
  if (rows.length === 0) return null
  const top = [...rows]
    .sort((a, b) => parseFloat(String(b.value ?? '0')) - parseFloat(String(a.value ?? '0')))
    .slice(0, 10)
  const currency = String(top[0]?.currency ?? '')
  const chartData = top.map((r) => ({
    name: String(r.label ?? '').slice(0, 22),
    Balance: parseFloat(String(r.value ?? '0')) || 0,
  }))
  return (
    <div className="border-b border-[var(--color-border)] p-4 pb-2">
      <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
        Top Outstanding {currency ? `(${currency})` : ''}
      </p>
      <ResponsiveContainer width="100%" height={Math.max(160, top.length * 28)}>
        <BarChart data={chartData} layout="vertical" margin={{ top: 2, right: 48, left: 8, bottom: 2 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" horizontal={false} />
          <XAxis
            type="number"
            tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))}
          />
          <YAxis
            type="category"
            dataKey="name"
            width={110}
            tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', fontSize: 12 }}
            formatter={(v) => [formatMoney(Number(v ?? 0).toFixed(2), currency), 'Balance']}
          />
          <Bar dataKey="Balance" fill="var(--accent-finance-solid)" radius={[0, 3, 3, 0]} maxBarSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// ---- Monthly Shipping Stats -------------------------------------------------
function MonthlyShippingStats({ rows }: { rows: ReportRow[] }) {
  if (rows.length === 0) return null
  return (
    <div className="border-b border-[var(--color-border)] p-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={String(r.label)} className="ui-card p-3">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">{r.label}</p>
            <p className="text-[22px] font-bold tabular-nums text-[var(--color-text-primary)]">
              {Number(r.value).toLocaleString()}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}

function formatReportCell(row: ReportRow, key: string): string {
  const value = row[key as keyof ReportRow]
  if (value == null) return '—'
  if (NUMERIC_KEYS.has(key)) {
    if (row.currency) return formatMoney(String(value), row.currency)
    return String(value)
  }
  return String(value)
}

const COLUMN_LABELS: Record<string, string> = {
  label: 'Ref / Month',
  date: 'Date',
  value: 'Amount',
  extra: 'Details',
  revenue: 'Shipping Income',
  shippingCharged: 'Shipping Charged',
  shippingCollected: 'Shipping Collected',
  goodsCollected: 'Goods (Not Income)',
  commissionEarned: 'Commission',
  unclassifiedPayments: 'Old Payments',
  turkeyExpenses: 'Turkey Expenses',
  lebanonExpenses: 'Lebanon Expenses',
  expenses: 'Total Expenses',
  profit: 'Net Profit',
  expenseType: 'Type',
  office: 'Office',
  category: 'Category',
  description: 'Description',
  reference: 'Reference',
  recordedBy: 'Recorded by',
}

// Columns to hide from the auto-generated table (shown elsewhere or not useful raw)
const HIDDEN_COLUMNS = new Set(['currency'])

function reportColumns(rows: ReportRow[]): string[] {
  if (rows.length === 0) return []
  const keys = new Set<string>()
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!HIDDEN_COLUMNS.has(key)) keys.add(key)
    }
  }
  return [...keys]
}

// ---- Filter bar -------------------------------------------------------------
function FilterBar({
  filters,
  onChange,
  visible,
}: {
  filters: ReportFilters
  onChange: (f: ReportFilters) => void
  visible: boolean
}) {
  if (!visible) return null
  return (
    <div className="flex flex-wrap items-end gap-3 border-b border-[var(--color-border)] bg-[var(--color-surface-inset)] px-4 py-3">
      <FormField label="From date" className="w-[160px]">
        <input type="date" className={inputClassName} value={filters.dateFrom} onChange={(e) => onChange({ ...filters, dateFrom: e.target.value })} />
      </FormField>
      <FormField label="To date" className="w-[160px]">
        <input type="date" className={inputClassName} value={filters.dateTo} onChange={(e) => onChange({ ...filters, dateTo: e.target.value })} />
      </FormField>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => onChange({ dateFrom: '', dateTo: '' })}
        disabled={!filters.dateFrom && !filters.dateTo}
      >
        Clear
      </Button>
    </div>
  )
}

export function ReportsPage() {
  const { can } = useAuth()
  const [category, setCategory] = useState('finance')
  const [selectedReport, setSelectedReport] = useState<string | null>('load-profit')
  const [showFilters, setShowFilters] = useState(false)
  const [filters, setFilters] = useState<ReportFilters>({ dateFrom: '', dateTo: '' })

  const { run: runDoc, loading: docLoading } = useAsyncAction()

  const allowedReports = useMemo(() => REPORTS.filter((r) => canViewReport(can, r.id)), [can])

  const reportQuery = useReport({
    reportKey: selectedReport ?? '',
    page: 1,
    pageSize: 200,
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
  })

  const reportData = useMemo(() => reportQuery.data?.data ?? [], [reportQuery.data])
  const columns = useMemo(() => reportColumns(reportData), [reportData])

  const activeReport = allowedReports.find((r) => r.id === selectedReport)
  const filteredReports = allowedReports.filter((r) => r.category === category)
  const tableKey = `${category}-${selectedReport}-${reportQuery.dataUpdatedAt}-${filters.dateFrom}-${filters.dateTo}`
  const activeVisual = (selectedReport && REPORT_VISUALS[selectedReport]) || { icon: BarChart3, accent: 'finance' as AccentFamily }
  const supportsFilters = DATE_FILTERABLE.has(selectedReport ?? '')

  return (
    <div className="page-container flex flex-col gap-5 xl:flex-row xl:gap-5">
      {/* Report selector */}
      <aside className="flex w-full shrink-0 flex-col gap-4 xl:w-[320px]">
        <Tabs
          items={CATEGORY_TABS}
          value={category}
          onChange={(v) => {
            setCategory(v)
            setSelectedReport(allowedReports.find((r) => r.category === v)?.id ?? null)
          }}
        />

        <div className="ui-card overflow-hidden">
          <div className="panel-head">
            <h3 className="section-title">Available Reports</h3>
            <span className="text-[11px] font-bold text-[var(--color-text-faint)] tabular-nums">{filteredReports.length}</span>
          </div>
          <div className="flex max-h-[360px] flex-col gap-2 overflow-y-auto p-3 xl:max-h-none">
            {filteredReports.map((r) => {
              const visual = REPORT_VISUALS[r.id] ?? { icon: FileText, accent: 'ops' as AccentFamily }
              const selected = selectedReport === r.id
              return (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setSelectedReport(r.id)}
                  className={cn(
                    'group ui-card ui-card-accent flex items-center gap-3 px-3 py-2.5 text-left',
                    'transition-[transform,box-shadow,border-color,background-color] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
                    selected ? 'ui-card-selected' : 'hover:-translate-y-px hover:shadow-[var(--shadow-sm)] motion-reduce:hover:translate-y-0',
                  )}
                  style={cardAccentVars(visual.accent)}
                >
                  <IconChip icon={visual.icon} family={visual.accent} size="md" motion="lift" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-bold text-[var(--color-text-primary)]">{r.name}</span>
                    <span className="block truncate text-[11px] text-[var(--color-text-muted)]">{r.description}</span>
                  </span>
                  {selected && <Check className="size-3.5 shrink-0 text-[var(--accent-finance-fg)]" strokeWidth={3} aria-hidden />}
                </button>
              )
            })}
          </div>
        </div>
      </aside>

      {/* Result workspace */}
      <main className="ui-card min-w-0 flex-1 overflow-hidden" style={cardAccentVars(activeVisual.accent)}>
        <div className="panel-head">
          <div className="flex min-w-0 items-center gap-3">
            <IconChip icon={activeVisual.icon} family={activeVisual.accent} size="lg" motion="none" />
            <div className="min-w-0">
              <h2 className="section-title truncate">{activeReport?.name ?? 'Select a Report'}</h2>
              <p className="truncate text-[12px] text-[var(--color-text-muted)]">{activeReport?.description}</p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {supportsFilters && (
              <Button
                variant="secondary"
                size="sm"
                icon={<Filter className="size-3.5" />}
                onClick={() => setShowFilters((v) => !v)}
                className={showFilters ? 'ring-1 ring-[var(--accent-finance-border)]' : ''}
              >
                Filter{filters.dateFrom || filters.dateTo ? ' •' : ''}
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              icon={<Download className="size-3.5" />}
              disabled={!selectedReport || docLoading}
              onClick={() => selectedReport && runDoc(() => exportsApi.report(selectedReport), 'Report exported.')}
            >
              Export
            </Button>
            <Button
              size="sm"
              icon={<Printer className="size-3.5" />}
              disabled={!selectedReport || docLoading || !['expenses', 'load-profit', 'driver-collections'].includes(selectedReport ?? '')}
              onClick={() => {
                if (!selectedReport) return
                if (selectedReport === 'driver-collections') {
                  void runDoc(() => documentsApi.collectionReportPdf({}, true), 'Collection report opened for print.')
                  return
                }
                if (selectedReport === 'expenses' || selectedReport === 'load-profit') {
                  void runDoc(() => documentsApi.financialReportPdf(selectedReport, {}, true), 'Report opened for print.')
                }
              }}
            >
              Print
            </Button>
          </div>
        </div>

        <FilterBar
          filters={filters}
          onChange={setFilters}
          visible={showFilters && supportsFilters}
        />

        <TabPanel tabKey={tableKey}>
          {reportQuery.isLoading ? (
            <div className="p-4"><TableSkeleton rows={8} cols={4} /></div>
          ) : reportQuery.isError ? (
            <div className="flex flex-col items-center gap-3 py-12">
              <IconChip icon={RefreshCw} family="danger" size="lg" motion="none" />
              <p className="text-[13px] text-[var(--color-danger)]">
                {apiErrorMessage(reportQuery.error, 'Unable to load report.')}
              </p>
              <Button variant="secondary" size="sm" icon={<RefreshCw className="size-3.5" />} onClick={() => reportQuery.refetch()}>
                Retry
              </Button>
            </div>
          ) : reportData.length === 0 ? (
            <EmptyState title="No report data" message="Select a report to generate preview." icon={BarChart3} accent={activeVisual.accent} />
          ) : (
            <>
              {selectedReport === 'monthly-profit' && <MonthlyProfitChart rows={reportData} />}
              {selectedReport === 'load-profit' && <LoadProfitChart rows={reportData} />}
              {selectedReport === 'air-vs-sea' && <AirVsSeaChart rows={reportData} />}
              {selectedReport === 'customer-balances' && <CustomerBalancesChart rows={reportData} />}
              {selectedReport === 'monthly-shipping' && <MonthlyShippingStats rows={reportData} />}
              <DataTable animateKey={tableKey}>
                <table className="ui-table w-full min-w-[480px] text-left text-[13px]">
                  <thead>
                    <tr>
                      {columns.map((k) => (
                        <th key={k} className={cn('px-4 py-3 capitalize', NUMERIC_KEYS.has(k) && 'col-numeric')}>
                          {COLUMN_LABELS[k] ?? k}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {reportData.map((row, i) => (
                      <tr key={i}>
                        {columns.map((k, j) => (
                          <td
                            key={k}
                            className={cn(
                              'px-4 py-3',
                              j === 0 && 'cell-primary',
                              NUMERIC_KEYS.has(k) && 'amount col-numeric',
                              !NUMERIC_KEYS.has(k) && j > 0 && 'text-[var(--color-text-secondary)]',
                              k === 'profit' && parseFloat(String(row[k as keyof ReportRow] ?? '0')) < 0 && 'text-[var(--color-danger-text)]',
                            )}
                          >
                            {formatReportCell(row, k)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DataTable>
            </>
          )}
          <p className="flex items-center gap-1.5 border-t border-[var(--color-border)] bg-[var(--color-surface-inset)] px-4 py-2.5 text-[11px] text-[var(--color-text-muted)]">
            <FileText className="size-3" aria-hidden /> Generated from PostgreSQL ·{' '}
            <span className="font-bold tabular-nums">{reportData.length}</span> rows
            {(filters.dateFrom || filters.dateTo) && (
              <span className="ml-2">
                · Filtered: {filters.dateFrom || '…'} → {filters.dateTo || '…'}
              </span>
            )}
          </p>
        </TabPanel>
      </main>
    </div>
  )
}
