import {
  BarChart3,
  BookOpen,
  Check,
  Download,
  FileText,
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
import { apiErrorMessage } from '../../api/client'
import { exportsApi } from '../../api/exports'
import { documentsApi } from '../../api/documents'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import type { ReportRow } from '../../api/types'
import { Button } from '../../components/ui/Button'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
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
  { id: 'expenses', category: 'finance', name: 'Expenses Summary', description: 'All load costs and running costs' },
  { id: 'air-vs-sea', category: 'operations', name: 'Air vs Sea', description: 'How much each way ships and earns' },
  { id: 'monthly-shipping', category: 'operations', name: 'Monthly Shipping Summary', description: 'Shipments and shipping income by month' },
  { id: 'outstanding', category: 'finance', name: 'Who Owes What', description: 'Everyone with money owed, either way' },
  { id: 'merchant-activity', category: 'finance', name: 'Merchant Activity', description: 'Goods from each merchant and what we owe them' },
  { id: 'regional-expenses', category: 'finance', name: 'Turkey / Lebanon Expenses', description: 'Expenses by office, type (fixed/variable) and currency' },
  { id: 'monthly-profit', category: 'finance', name: 'Monthly Profit', description: 'Income, Turkey and Lebanon expenses, and net profit by month' },
  {
    id: 'company-profit',
    category: 'finance',
    name: 'Company Profit',
    description: 'Shipping money collected, minus operating expenses, by currency. Goods money is shown separately and is not income.',
  },
]

/** Icon + accent family per report, so the workspace stays domain-coded. */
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

/** Keys that hold figures and therefore align right with tabular numerals. */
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

/** Simple inline bar chart for monthly-profit rows. */
function MonthlyProfitChart({ rows }: { rows: ReportRow[] }) {
  if (rows.length === 0) return null
  const vals = rows.map((r) => ({
    month: String(r.label ?? ''),
    income: parseFloat(String(r.shippingCollected ?? '0')) || 0,
    turkey: parseFloat(String(r.turkeyExpenses ?? '0')) || 0,
    lebanon: parseFloat(String(r.lebanonExpenses ?? '0')) || 0,
    profit: parseFloat(String(r.profit ?? '0')) || 0,
    currency: String(r.currency ?? ''),
  }))
  const maxVal = Math.max(...vals.flatMap((v) => [v.income, v.turkey + v.lebanon, Math.abs(v.profit)]), 1)
  const barH = 80
  const labelH = 24
  const barW = Math.max(28, Math.min(60, Math.floor(560 / vals.length) - 8))
  const gap = 8
  const chartW = vals.length * (barW + gap)
  const currency = vals[0]?.currency ?? ''
  return (
    <div className="border-b border-[var(--color-border)] p-4">
      <p className="mb-3 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
        Monthly Overview ({currency})
      </p>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${Math.max(chartW, 400)} ${barH + labelH + 4}`} className="h-[104px] w-full min-w-[400px]" style={{ minWidth: chartW }}>
          {vals.map((v, i) => {
            const x = i * (barW + gap)
            const incH = Math.round((v.income / maxVal) * barH)
            const expH = Math.round(((v.turkey + v.lebanon) / maxVal) * barH)
            const profitH = Math.round((Math.abs(v.profit) / maxVal) * barH)
            const profitNeg = v.profit < 0
            return (
              <g key={v.month}>
                {/* Income bar */}
                <rect x={x} y={barH - incH} width={barW * 0.3} height={incH} fill="var(--accent-finance-fg)" opacity={0.8} rx={2} />
                {/* Expense bar */}
                <rect x={x + barW * 0.33} y={barH - expH} width={barW * 0.3} height={expH} fill="var(--color-warning-text, #d97706)" opacity={0.8} rx={2} />
                {/* Profit bar */}
                <rect x={x + barW * 0.66} y={profitNeg ? barH : barH - profitH} width={barW * 0.3} height={profitH} fill={profitNeg ? 'var(--color-danger-text, #dc2626)' : 'var(--color-success-text, #16a34a)'} opacity={0.9} rx={2} />
                <text x={x + barW / 2} y={barH + labelH - 4} textAnchor="middle" fontSize={9} fill="var(--color-text-muted)">{v.month.slice(5)}</text>
              </g>
            )
          })}
          {/* Baseline */}
          <line x1={0} y1={barH} x2={Math.max(chartW, 400)} y2={barH} stroke="var(--color-border)" strokeWidth={1} />
        </svg>
      </div>
      <div className="mt-1 flex flex-wrap gap-4 text-[11px] text-[var(--color-text-muted)]">
        <span><span className="mr-1 inline-block h-2 w-3 rounded-sm opacity-80" style={{ background: 'var(--accent-finance-fg)' }} />Income</span>
        <span><span className="mr-1 inline-block h-2 w-3 rounded-sm opacity-80" style={{ background: 'var(--color-warning-text,#d97706)' }} />Expenses</span>
        <span><span className="mr-1 inline-block h-2 w-3 rounded-sm opacity-90" style={{ background: 'var(--color-success-text,#16a34a)' }} />Profit</span>
        <span className="ml-2 opacity-50">(red = loss)</span>
      </div>
    </div>
  )
}

function formatReportCell(row: ReportRow, key: string): string {
  const value = row[key as keyof ReportRow]
  if (value == null) return '—'
  if (
    NUMERIC_KEYS.has(key)
  ) {
    if (row.currency) return formatMoney(String(value), row.currency)
    return String(value)
  }
  return String(value)
}

/** Plain-English column titles. Anything not listed falls back to the field name. */
const COLUMN_LABELS: Record<string, string> = {
  label: 'Name / Month',
  value: 'Amount',
  extra: 'Details',
  revenue: 'Shipping Income',
  shippingCharged: 'Shipping Charged',
  shippingCollected: 'Shipping Collected (Income)',
  goodsCollected: 'Goods Money (Not Income)',
  commissionEarned: 'Commission Earned (Income)',
  unclassifiedPayments: 'Old Payments (Not Sorted)',
  turkeyExpenses: 'Turkey Expenses',
  lebanonExpenses: 'Lebanon Expenses',
  expenses: 'Total Expenses',
  profit: 'Net Profit',
  expenseType: 'Type',
}

function reportColumns(rows: ReportRow[]): string[] {
  if (rows.length === 0) return []
  const keys = new Set<string>()
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (key !== 'currency') keys.add(key)
    }
  }
  return [...keys]
}

export function ReportsPage() {
  const { can } = useAuth()
  const [category, setCategory] = useState('finance')
  const [selectedReport, setSelectedReport] = useState<string | null>('load-profit')

  const { run: runDoc, loading: docLoading } = useAsyncAction()

  const allowedReports = useMemo(
    () => REPORTS.filter((r) => canViewReport(can, r.id)),
    [can],
  )

  const reportQuery = useReport({
    reportKey: selectedReport ?? '',
    page: 1,
    pageSize: 100,
  })

  const reportData = useMemo(() => reportQuery.data?.data ?? [], [reportQuery.data])
  const columns = useMemo(() => reportColumns(reportData), [reportData])

  const activeReport = allowedReports.find((r) => r.id === selectedReport)
  const filteredReports = allowedReports.filter((r) => r.category === category)
  const tableKey = `${category}-${selectedReport}-${reportQuery.dataUpdatedAt}`
  const activeVisual = (selectedReport && REPORT_VISUALS[selectedReport]) || {
    icon: BarChart3,
    accent: 'finance' as AccentFamily,
  }

  return (
    <div className="page-container flex flex-col gap-5 xl:flex-row xl:gap-5">
      {/* Report selector ------------------------------------------------- */}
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
            <span className="text-[11px] font-bold text-[var(--color-text-faint)] tabular-nums">
              {filteredReports.length}
            </span>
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
                    selected
                      ? 'ui-card-selected'
                      : 'hover:-translate-y-px hover:shadow-[var(--shadow-sm)] motion-reduce:hover:translate-y-0',
                  )}
                  style={cardAccentVars(visual.accent)}
                >
                  <IconChip icon={visual.icon} family={visual.accent} size="md" motion="lift" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-bold text-[var(--color-text-primary)]">
                      {r.name}
                    </span>
                    <span className="block truncate text-[11px] text-[var(--color-text-muted)]">
                      {r.description}
                    </span>
                  </span>
                  {selected && (
                    <Check
                      className="size-3.5 shrink-0 text-[var(--accent-finance-fg)]"
                      strokeWidth={3}
                      aria-hidden
                    />
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </aside>

      {/* Result workspace ------------------------------------------------ */}
      <main
        className="ui-card min-w-0 flex-1 overflow-hidden"
        style={cardAccentVars(activeVisual.accent)}
      >
        <div className="panel-head">
          <div className="flex min-w-0 items-center gap-3">
            <IconChip icon={activeVisual.icon} family={activeVisual.accent} size="lg" motion="none" />
            <div className="min-w-0">
              <h2 className="section-title truncate">{activeReport?.name ?? 'Select a Report'}</h2>
              <p className="truncate text-[12px] text-[var(--color-text-muted)]">
                {activeReport?.description}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={<Download className="size-3.5" />}
              disabled={!selectedReport || docLoading}
              onClick={() =>
                selectedReport &&
                runDoc(() => exportsApi.report(selectedReport), 'Report exported.')
              }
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

        <TabPanel tabKey={tableKey}>
          {reportQuery.isLoading ? (
            <div className="p-4">
              <TableSkeleton rows={8} cols={4} />
            </div>
          ) : reportQuery.isError ? (
            <div className="flex flex-col items-center gap-3 py-12">
              <IconChip icon={RefreshCw} family="danger" size="lg" motion="none" />
              <p className="text-[13px] text-[var(--color-danger)]">
                {apiErrorMessage(reportQuery.error, 'Unable to load report.')}
              </p>
              <Button
                variant="secondary"
                size="sm"
                icon={<RefreshCw className="size-3.5" />}
                onClick={() => reportQuery.refetch()}
              >
                Retry
              </Button>
            </div>
          ) : reportData.length === 0 ? (
            <EmptyState
              title="No report data"
              message="Select a report to generate preview."
              icon={BarChart3}
              accent={activeVisual.accent}
            />
          ) : (
            <>
            {selectedReport === 'monthly-profit' && <MonthlyProfitChart rows={reportData} />}
            <DataTable animateKey={tableKey}>
              <table className="ui-table w-full min-w-[480px] text-left text-[13px]">
                <thead>
                  <tr>
                    {columns.map((k) => (
                      <th
                        key={k}
                        className={cn('px-4 py-3 capitalize', NUMERIC_KEYS.has(k) && 'col-numeric')}
                      >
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
          </p>
        </TabPanel>
      </main>
    </div>
  )
}
