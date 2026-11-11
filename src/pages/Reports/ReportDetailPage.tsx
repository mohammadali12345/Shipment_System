import {
  Area,
  AreaChart,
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
import {
  ArrowLeft,
  BarChart3,
  ChevronDown,
  ChevronUp,
  DollarSign,
  Download,
  ExternalLink,
  Filter,
  MapPin,
  Package,
  Printer,
  RefreshCw,
  Sliders,
  TrendingDown,
  TrendingUp,
  Truck,
} from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { exportsApi } from '../../api/exports'
import { documentsApi } from '../../api/documents'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { useReport } from '../../hooks/queries/useReports'
import { useAuth } from '../../app/providers/AuthProvider'
import type { ReportRow } from '../../api/types'
import { Button } from '../../components/ui/Button'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { IconChip } from '../../components/ui/IconChip'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatCard } from '../../components/ui/StatCard'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { cardAccentVars } from '../../lib/accents'
import { cn } from '../../lib/cn'
import { formatMoney } from '../../lib/formatters'
import {
  COLUMN_LABELS,
  NUMERIC_KEYS,
  REPORT_BY_ID,
  canViewReport,
} from './reports.config'

// ── Helpers ───────────────────────────────────────────────────────────────────
type Row = ReportRow & Record<string, unknown>

function numVal(row: Row, key: string): number {
  return parseFloat(String(row[key] ?? '0')) || 0
}

function strVal(row: Row, key: string): string {
  return String(row[key] ?? '')
}

function fmtMoney(val: number | string, currency: string): string {
  return formatMoney(typeof val === 'number' ? val.toFixed(2) : String(val), currency)
}

function reportColumns(rows: Row[]): string[] {
  if (rows.length === 0) return []
  const keys = new Set<string>()
  for (const row of rows) for (const key of Object.keys(row)) if (key !== 'currency') keys.add(key)
  return [...keys]
}

function formatCell(row: Row, key: string): string {
  const value = row[key]
  if (value == null) return '—'
  if (NUMERIC_KEYS.has(key)) {
    const currency = row.currency as string | undefined
    return currency ? fmtMoney(String(value), currency) : Number(value).toLocaleString()
  }
  return String(value)
}

// ── Breadcrumb ────────────────────────────────────────────────────────────────
function Breadcrumb({ reportName }: { reportName: string }) {
  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[12px] text-[var(--color-text-muted)]">
      <Link
        to="/reports"
        className="flex items-center gap-1 hover:text-[var(--color-text-primary)] transition-colors"
      >
        <ArrowLeft className="size-3.5" />
        Reports
      </Link>
      <span className="text-[var(--color-text-faint)]">/</span>
      <span className="font-semibold text-[var(--color-text-primary)]">{reportName}</span>
    </nav>
  )
}

// ── Filter panel ──────────────────────────────────────────────────────────────
interface Filters {
  dateFrom: string
  dateTo: string
  currency: string
  office: string
}

function FilterPanel({
  open,
  filters,
  onChange,
  supportsDate,
}: {
  open: boolean
  filters: Filters
  onChange: (f: Filters) => void
  supportsDate: boolean
}) {
  if (!open) return null
  const active = filters.dateFrom || filters.dateTo
  return (
    <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-inset)] px-6 py-4">
      <div className="flex flex-wrap items-end gap-4">
        {supportsDate && (
          <>
            <FormField label="From date" className="w-[160px]">
              <input
                type="date"
                className={inputClassName}
                value={filters.dateFrom}
                onChange={(e) => onChange({ ...filters, dateFrom: e.target.value })}
              />
            </FormField>
            <FormField label="To date" className="w-[160px]">
              <input
                type="date"
                className={inputClassName}
                value={filters.dateTo}
                onChange={(e) => onChange({ ...filters, dateTo: e.target.value })}
              />
            </FormField>
          </>
        )}
        {active && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onChange({ dateFrom: '', dateTo: '', currency: '', office: '' })}
          >
            Clear filters
          </Button>
        )}
      </div>
      {(filters.dateFrom || filters.dateTo) && (
        <p className="mt-2 text-[11px] text-[var(--color-text-muted)]">
          Range: {filters.dateFrom || '…'} → {filters.dateTo || '…'}
        </p>
      )}
    </div>
  )
}

// ── Tooltip style ─────────────────────────────────────────────────────────────
const ttStyle = {
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontSize: 12,
}

// ── Chart: Monthly Profit Bar ─────────────────────────────────────────────────
function MonthlyProfitChart({ rows }: { rows: Row[] }) {
  if (rows.length < 2) return null
  const currency = strVal(rows[0], 'currency')
  const fmt = (v: number) => fmtMoney(Math.abs(v), currency)
  const chartData = rows.map((r) => ({
    month: strVal(r, 'label').slice(0, 7),
    Income: numVal(r, 'shippingCollected'),
    'Turkey Exp.': numVal(r, 'turkeyExpenses'),
    'Lebanon Exp.': numVal(r, 'lebanonExpenses'),
    Profit: numVal(r, 'profit'),
  }))
  return (
    <div className="ui-card overflow-hidden">
      <p className="px-5 pt-4 pb-3 section-eyebrow">
        Monthly overview {currency ? `(${currency})` : ''}
      </p>
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={chartData} margin={{ top: 4, right: 16, left: 0, bottom: 4 }} barCategoryGap="20%">
          <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} axisLine={false} tickLine={false} width={56}
            tickFormatter={(v: number) => Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)} />
          <Tooltip formatter={(value) => [fmt(Number(value ?? 0)), '']} contentStyle={ttStyle} />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8, paddingBottom: 8 }} />
          <Bar dataKey="Income" fill="var(--accent-ops-solid)" radius={[3, 3, 0, 0]} maxBarSize={22} />
          <Bar dataKey="Turkey Exp." fill="var(--accent-warning-solid)" radius={[3, 3, 0, 0]} maxBarSize={22} />
          <Bar dataKey="Lebanon Exp." fill="var(--accent-transport-solid)" radius={[3, 3, 0, 0]} maxBarSize={22} />
          <Bar dataKey="Profit" fill="var(--accent-success-solid)" radius={[3, 3, 0, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// ── Chart: Company profit area trend ─────────────────────────────────────────
function ProfitAreaChart({ rows }: { rows: Row[] }) {
  const hasMonths = rows.some((r) => /^\d{4}-\d{2}/.test(strVal(r, 'label')))
  if (!hasMonths) return null
  const currency = strVal(rows[0], 'currency')
  const fmt = (v: number) => fmtMoney(Math.abs(v), currency)
  const chartData = rows.map((r) => ({
    month: strVal(r, 'label').slice(0, 7),
    Revenue: numVal(r, 'shippingCollected'),
    Expenses: numVal(r, 'expenses'),
    Profit: numVal(r, 'profit'),
  }))
  return (
    <div className="ui-card overflow-hidden">
      <p className="px-5 pt-4 pb-3 section-eyebrow">
        Financial trend {currency ? `(${currency})` : ''}
      </p>
      <ResponsiveContainer width="100%" height={240}>
        <AreaChart data={chartData} margin={{ top: 4, right: 16, left: 0, bottom: 4 }}>
          <defs>
            <linearGradient id="gradRevenue" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--accent-ops-solid)" stopOpacity={0.3} />
              <stop offset="95%" stopColor="var(--accent-ops-solid)" stopOpacity={0.02} />
            </linearGradient>
            <linearGradient id="gradProfit" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--accent-success-solid)" stopOpacity={0.3} />
              <stop offset="95%" stopColor="var(--accent-success-solid)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} axisLine={false} tickLine={false} width={56}
            tickFormatter={(v: number) => Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)} />
          <Tooltip formatter={(value) => [fmt(Number(value ?? 0)), '']} contentStyle={ttStyle} />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8, paddingBottom: 8 }} />
          <Area type="monotone" dataKey="Revenue" stroke="var(--accent-ops-solid)" fill="url(#gradRevenue)" strokeWidth={2} dot={false} />
          <Area type="monotone" dataKey="Profit" stroke="var(--accent-success-solid)" fill="url(#gradProfit)" strokeWidth={2} dot={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

// ── Chart: Load profit bars ───────────────────────────────────────────────────
function LoadProfitChart({ rows }: { rows: Row[] }) {
  if (rows.length < 2) return null
  const currency = strVal(rows[0], 'currency')
  const chartData = rows.slice(0, 20).map((r) => ({
    load: strVal(r, 'label'),
    Revenue: numVal(r, 'revenue'),
    Expenses: numVal(r, 'expenses'),
    Profit: numVal(r, 'profit'),
  }))
  return (
    <div className="ui-card overflow-hidden">
      <p className="px-5 pt-4 pb-3 section-eyebrow">
        Load performance {currency ? `(${currency})` : ''} — top 20
      </p>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={chartData} margin={{ top: 4, right: 16, left: 0, bottom: 4 }} barCategoryGap="25%">
          <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey="load" tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} axisLine={false} tickLine={false} width={52}
            tickFormatter={(v: number) => Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)} />
          <Tooltip contentStyle={ttStyle} />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8, paddingBottom: 8 }} />
          <Bar dataKey="Revenue" fill="var(--accent-ops-solid)" radius={[3, 3, 0, 0]} maxBarSize={20} />
          <Bar dataKey="Expenses" fill="var(--accent-warning-solid)" radius={[3, 3, 0, 0]} maxBarSize={20} />
          <Bar dataKey="Profit" fill="var(--accent-success-solid)" radius={[3, 3, 0, 0]} maxBarSize={20} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// ── Chart: Air vs Sea donut ───────────────────────────────────────────────────
function AirVsSeaChart({ rows }: { rows: Row[] }) {
  if (rows.length === 0) return null
  const total = rows.reduce((s, r) => s + (parseInt(strVal(r, 'value'), 10) || 0), 0)
  if (total === 0) return null
  const chartData = rows.map((r) => ({
    name: strVal(r, 'label'),
    value: parseInt(strVal(r, 'value'), 10) || 0,
  }))
  const COLORS = ['var(--chart-1)', 'var(--chart-2)']
  return (
    <div className="ui-card p-5">
      <p className="mb-4 section-eyebrow">Shipment split</p>
      <div className="flex flex-wrap items-center gap-8">
        <ResponsiveContainer width={200} height={180}>
          <PieChart>
            <Pie data={chartData} cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={3} dataKey="value">
              {chartData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
            </Pie>
            <Tooltip contentStyle={ttStyle}
              formatter={(v) => [`${Number(v ?? 0).toLocaleString()} (${((Number(v ?? 0) / total) * 100).toFixed(1)}%)`, '']} />
          </PieChart>
        </ResponsiveContainer>
        <div className="flex flex-col gap-4">
          {chartData.map((d, i) => (
            <div key={d.name} className="flex items-center gap-3">
              <span className="size-3 shrink-0 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
              <div>
                <p className="text-[16px] font-bold tabular-nums text-[var(--color-text-primary)]">{d.value.toLocaleString()}</p>
                <p className="text-[12px] text-[var(--color-text-muted)]">{d.name} · {((d.value / total) * 100).toFixed(1)}%</p>
              </div>
            </div>
          ))}
          <p className="text-[11px] text-[var(--color-text-muted)]">Total: {total.toLocaleString()} shipments</p>
        </div>
      </div>
    </div>
  )
}

// ── Chart: Horizontal bar (customer balances, driver cash, etc.) ──────────────
function HorizontalBarChart({ rows, title, valueKey = 'value' }: { rows: Row[]; title: string; valueKey?: string }) {
  if (rows.length === 0) return null
  const top = [...rows].sort((a, b) => numVal(b, valueKey) - numVal(a, valueKey)).slice(0, 12)
  const currency = strVal(top[0], 'currency')
  const chartData = top.map((r) => ({
    name: strVal(r, 'label').slice(0, 24),
    Balance: numVal(r, valueKey),
  }))
  return (
    <div className="ui-card overflow-hidden">
      <p className="px-5 pt-4 pb-3 section-eyebrow">
        {title} {currency ? `(${currency})` : ''}
      </p>
      <ResponsiveContainer width="100%" height={Math.max(200, top.length * 32)}>
        <BarChart data={chartData} layout="vertical" margin={{ top: 2, right: 72, left: 8, bottom: 2 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" horizontal={false} />
          <XAxis type="number" tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} axisLine={false} tickLine={false}
            tickFormatter={(v: number) => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)} />
          <YAxis type="category" dataKey="name" width={140}
            tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }} axisLine={false} tickLine={false} />
          <Tooltip contentStyle={ttStyle} formatter={(v) => [fmtMoney(Number(v ?? 0), currency), 'Balance']} />
          <Bar dataKey="Balance" fill="var(--accent-finance-solid)" radius={[0, 3, 3, 0]} maxBarSize={20} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// ── Chart: Regional expenses dual donut ───────────────────────────────────────
function RegionalExpensesChart({ rows }: { rows: Row[] }) {
  if (rows.length === 0) return null
  const COLORS = ['var(--chart-1)', 'var(--chart-5)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-6)', 'var(--chart-2)']
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {['TURKEY', 'LEBANON'].map((office) => {
        const officeRows = rows.filter((r) => strVal(r, 'label') === office)
        const total = officeRows.reduce((s, r) => s + numVal(r, 'value'), 0)
        const chartData = officeRows.map((r) => ({
          name: strVal(r, 'expenseType') || 'OTHER',
          value: numVal(r, 'value'),
          currency: strVal(r, 'currency'),
        }))
        return (
          <div key={office} className="ui-card p-5">
            <p className="mb-4 section-eyebrow">
              {office === 'TURKEY' ? 'Turkey' : 'Lebanon'} Office
            </p>
            {chartData.length === 0 ? (
              <p className="py-8 text-center text-[12px] text-[var(--color-text-faint)]">No expenses recorded</p>
            ) : (
              <div className="flex flex-wrap items-center gap-6">
                <ResponsiveContainer width={160} height={140}>
                  <PieChart>
                    <Pie data={chartData} cx="50%" cy="50%" innerRadius={40} outerRadius={64} paddingAngle={2} dataKey="value">
                      {chartData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={ttStyle} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex flex-col gap-1.5">
                  {chartData.map((d, i) => (
                    <div key={d.name} className="flex items-center gap-2">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
                      <span className="text-[11px] text-[var(--color-text-secondary)]">{d.name}</span>
                      <span className="ml-auto pl-3 text-[11px] font-semibold tabular-nums text-[var(--color-text-primary)]">
                        {fmtMoney(d.value, d.currency)}
                      </span>
                    </div>
                  ))}
                  <div className="mt-1 border-t border-[var(--color-border)] pt-1 text-[11px] font-bold text-[var(--color-text-primary)]">
                    Total: {total.toLocaleString()}
                  </div>
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── Chart: Turkey receivings status donut ────────────────────────────────────
function TurkeyStatusChart({ rows }: { rows: Row[] }) {
  if (rows.length === 0) return null
  const statusCounts = new Map<string, number>()
  for (const r of rows) {
    const s = strVal(r, 'status')
    statusCounts.set(s, (statusCounts.get(s) ?? 0) + 1)
  }
  const chartData = [...statusCounts.entries()].map(([name, value]) => ({ name, value }))
  const COLORS: Record<string, string> = { RECEIVED: 'var(--chart-4)', INCOMPLETE: 'var(--chart-5)', SHIPPED: 'var(--chart-1)' }
  const total = rows.length
  return (
    <div className="ui-card p-5">
      <p className="mb-4 section-eyebrow">Receiving status</p>
      <div className="flex flex-wrap items-center gap-8">
        <ResponsiveContainer width={180} height={160}>
          <PieChart>
            <Pie data={chartData} cx="50%" cy="50%" innerRadius={44} outerRadius={72} paddingAngle={3} dataKey="value">
              {chartData.map((d, i) => <Cell key={i} fill={COLORS[d.name] ?? 'var(--chart-axis)'} />)}
            </Pie>
            <Tooltip contentStyle={ttStyle} formatter={(v) => [`${Number(v)} (${((Number(v) / total) * 100).toFixed(0)}%)`, '']} />
          </PieChart>
        </ResponsiveContainer>
        <div className="flex flex-col gap-3">
          {chartData.map((d) => (
            <div key={d.name} className="flex items-center gap-3">
              <span className="size-3 shrink-0 rounded-full" style={{ background: COLORS[d.name] ?? 'var(--chart-axis)' }} />
              <div>
                <p className="text-[15px] font-bold tabular-nums text-[var(--color-text-primary)]">{d.value}</p>
                <p className="text-[11px] text-[var(--color-text-muted)]">{d.name} · {((d.value / total) * 100).toFixed(0)}%</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// ── Chart: Lebanon deliveries status + collection summary ────────────────────
function LebanonDeliveriesChart({ rows }: { rows: Row[] }) {
  if (rows.length === 0) return null
  const statusCounts = new Map<string, number>()
  for (const r of rows) {
    const s = strVal(r, 'status')
    statusCounts.set(s, (statusCounts.get(s) ?? 0) + 1)
  }
  const chartData = [...statusCounts.entries()].map(([name, value]) => ({ name, value }))
  const STATUS_COLORS: Record<string, string> = {
    DELIVERED: 'var(--chart-4)', READY: 'var(--chart-1)', OUT_FOR_DELIVERY: 'var(--chart-2)',
    EXCEPTION: 'var(--chart-5)', FAILED: 'var(--chart-6)', CANCELLED: 'var(--chart-axis)',
  }
  const total = rows.length
  const currency = strVal(rows[0], 'currency')
  const totalDue = rows.reduce((s, r) => s + numVal(r, 'amountDue'), 0)
  const totalCollected = rows.reduce((s, r) => s + numVal(r, 'amountCollected'), 0)
  const collectionRate = totalDue > 0 ? (totalCollected / totalDue) * 100 : 0

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <div className="ui-card p-5">
        <p className="mb-4 section-eyebrow">Delivery status</p>
        <div className="flex flex-wrap items-center gap-6">
          <ResponsiveContainer width={160} height={160}>
            <PieChart>
              <Pie data={chartData} cx="50%" cy="50%" innerRadius={44} outerRadius={72} paddingAngle={3} dataKey="value">
                {chartData.map((d, i) => <Cell key={i} fill={STATUS_COLORS[d.name] ?? 'var(--chart-axis)'} />)}
              </Pie>
              <Tooltip contentStyle={ttStyle} formatter={(v) => [`${Number(v)} (${((Number(v) / total) * 100).toFixed(0)}%)`, '']} />
            </PieChart>
          </ResponsiveContainer>
          <div className="flex flex-col gap-2">
            {chartData.map((d) => (
              <div key={d.name} className="flex items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: STATUS_COLORS[d.name] ?? 'var(--chart-axis)' }} />
                <span className="text-[11px] text-[var(--color-text-secondary)]">{d.name.replace(/_/g, ' ')}</span>
                <span className="ml-auto pl-3 text-[11px] font-bold tabular-nums">{d.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="ui-card p-5">
        <p className="mb-4 section-eyebrow">Collection summary</p>
        <div className="flex flex-col gap-4">
          <div>
            <p className="text-[11px] text-[var(--color-text-muted)]">Amount due</p>
            <p className="text-[22px] font-bold tabular-nums text-[var(--color-text-primary)]">{fmtMoney(totalDue, currency)}</p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--color-text-muted)]">Collected</p>
            <p className="text-[22px] font-bold tabular-nums text-[var(--color-success-text)]">{fmtMoney(totalCollected, currency)}</p>
          </div>
          <div>
            <div className="flex items-center justify-between text-[12px] text-[var(--color-text-muted)] mb-1">
              <span>Collection rate</span>
              <span className="font-bold text-[var(--color-text-primary)]">{collectionRate.toFixed(1)}%</span>
            </div>
            <div className="h-2 rounded-full bg-[var(--color-surface-muted)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--chart-4)]"
                style={{ width: `${Math.min(collectionRate, 100)}%`, transition: 'width 0.6s ease' }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Chart: Merchant detail (payable + parcels side-by-side) ──────────────────
function MerchantDetailChart({ rows }: { rows: Row[] }) {
  if (rows.length === 0) return null
  const top = [...rows].sort((a, b) => numVal(b, 'value') - numVal(a, 'value')).slice(0, 10)
  const currency = strVal(top[0], 'currency')
  const chartData = top.map((r) => ({
    name: strVal(r, 'merchant').slice(0, 18) || strVal(r, 'label').slice(0, 18),
    Payable: numVal(r, 'value'),
    Parcels: parseInt(strVal(r, 'parcels'), 10) || 0,
  }))
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <div className="ui-card overflow-hidden">
        <p className="px-5 pt-4 pb-3 section-eyebrow">
          Top payables {currency ? `(${currency})` : ''}
        </p>
        <ResponsiveContainer width="100%" height={Math.max(200, top.length * 32)}>
          <BarChart data={chartData} layout="vertical" margin={{ top: 2, right: 72, left: 8, bottom: 2 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" horizontal={false} />
            <XAxis type="number" tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} axisLine={false} tickLine={false}
              tickFormatter={(v: number) => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)} />
            <YAxis type="category" dataKey="name" width={120}
              tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={ttStyle} formatter={(v) => [fmtMoney(Number(v ?? 0), currency), 'Payable']} />
            <Bar dataKey="Payable" fill="var(--accent-ops-solid)" radius={[0, 3, 3, 0]} maxBarSize={20} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="ui-card overflow-hidden">
        <p className="px-5 pt-4 pb-3 section-eyebrow">Parcels by merchant</p>
        <ResponsiveContainer width="100%" height={Math.max(200, top.length * 32)}>
          <BarChart data={chartData} layout="vertical" margin={{ top: 2, right: 56, left: 8, bottom: 2 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" horizontal={false} />
            <XAxis type="number" tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="name" width={120}
              tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={ttStyle} />
            <Bar dataKey="Parcels" fill="var(--accent-transport-solid)" radius={[0, 3, 3, 0]} maxBarSize={20} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

// ── KPI row ───────────────────────────────────────────────────────────────────
function ReportKpiRow({ reportKey, rows }: { reportKey: string; rows: Row[] }) {
  if (rows.length === 0) return null
  const currency = strVal(rows[0], 'currency')

  if (reportKey === 'monthly-profit') {
    const totalIncome = rows.reduce((s, r) => s + numVal(r, 'shippingCollected'), 0)
    const totalExpenses = rows.reduce((s, r) => s + numVal(r, 'expenses'), 0)
    const totalProfit = rows.reduce((s, r) => s + numVal(r, 'profit'), 0)
    const turkeyExp = rows.reduce((s, r) => s + numVal(r, 'turkeyExpenses'), 0)
    return (
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Total Income" value={fmtMoney(totalIncome, currency)} icon={TrendingUp} accent="finance" />
        <StatCard label="Total Expenses" value={fmtMoney(totalExpenses, currency)} icon={TrendingDown} accent="warning" />
        <StatCard label="Net Profit" value={fmtMoney(totalProfit, currency)} icon={DollarSign} accent={totalProfit >= 0 ? 'delivery' : 'danger'} />
        <StatCard label="Turkey Share" value={fmtMoney(turkeyExp, currency)} icon={Package} accent="ops" />
      </div>
    )
  }

  if (reportKey === 'company-profit') {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((r) => {
          const cur = strVal(r, 'currency')
          const rev = numVal(r, 'shippingCollected')
          const exp = numVal(r, 'expenses')
          const pft = numVal(r, 'profit')
          return (
            <div key={cur} className="ui-card p-4 flex flex-col gap-1" style={cardAccentVars('finance')}>
              <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--color-text-muted)]">{cur}</p>
              <p className="text-[13px] text-[var(--color-text-secondary)]">Income: <span className="font-semibold text-[var(--color-text-primary)]">{fmtMoney(rev, cur)}</span></p>
              <p className="text-[13px] text-[var(--color-text-secondary)]">Expenses: <span className="font-semibold text-[var(--color-text-primary)]">{fmtMoney(exp, cur)}</span></p>
              <p className={cn('text-[14px] font-bold mt-1', pft >= 0 ? 'text-[var(--color-success-text)]' : 'text-[var(--color-danger-text)]')}>
                Profit: {fmtMoney(pft, cur)}
              </p>
            </div>
          )
        })}
      </div>
    )
  }

  if (reportKey === 'load-profit') {
    const totalRev = rows.reduce((s, r) => s + numVal(r, 'revenue'), 0)
    const totalExp = rows.reduce((s, r) => s + numVal(r, 'expenses'), 0)
    const totalProfit = rows.reduce((s, r) => s + numVal(r, 'profit'), 0)
    const profitable = rows.filter((r) => numVal(r, 'profit') > 0).length
    return (
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Total Revenue" value={fmtMoney(totalRev, currency)} icon={TrendingUp} accent="finance" />
        <StatCard label="Total Expenses" value={fmtMoney(totalExp, currency)} icon={TrendingDown} accent="warning" />
        <StatCard label="Net Profit" value={fmtMoney(totalProfit, currency)} icon={DollarSign} accent={totalProfit >= 0 ? 'delivery' : 'danger'} />
        <StatCard label="Profitable Loads" value={`${profitable} / ${rows.length}`} icon={Package} accent="ops" />
      </div>
    )
  }

  if (reportKey === 'customer-balances' || reportKey === 'outstanding') {
    const total = rows.reduce((s, r) => s + numVal(r, 'value'), 0)
    const highest = rows.reduce((m, r) => Math.max(m, numVal(r, 'value')), 0)
    return (
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        <StatCard label="Accounts with balance" value={rows.length} icon={Package} accent="finance" />
        <StatCard label="Total outstanding" value={fmtMoney(total, currency)} icon={DollarSign} accent="warning" />
        <StatCard label="Highest balance" value={fmtMoney(highest, currency)} icon={TrendingUp} accent="danger" />
      </div>
    )
  }

  if (reportKey === 'air-vs-sea') {
    const total = rows.reduce((s, r) => s + (parseInt(strVal(r, 'value'), 10) || 0), 0)
    const air = rows.find((r) => strVal(r, 'label').includes('Air'))
    const sea = rows.find((r) => strVal(r, 'label').includes('Sea'))
    return (
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        <StatCard label="Total Shipments" value={total} icon={Package} accent="transport" />
        <StatCard label="Air Shipments" value={parseInt(strVal((air ?? {}) as Row, 'value') || '0', 10)} icon={TrendingUp} accent="ops" />
        <StatCard label="Sea Shipments" value={parseInt(strVal((sea ?? {}) as Row, 'value') || '0', 10)} icon={TrendingDown} accent="delivery" />
      </div>
    )
  }

  if (reportKey === 'merchant-activity') {
    const total = rows.reduce((s, r) => s + numVal(r, 'value'), 0)
    const active = rows.filter((r) => numVal(r, 'value') > 0).length
    return (
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        <StatCard label="Merchants tracked" value={rows.length} icon={Package} accent="ops" />
        <StatCard label="With balance owed" value={active} icon={TrendingUp} accent="warning" />
        <StatCard label="Total payable" value={fmtMoney(total, currency)} icon={DollarSign} accent="finance" />
      </div>
    )
  }

  if (reportKey === 'merchant-detail') {
    const total = rows.reduce((s, r) => s + numVal(r, 'value'), 0)
    const totalParcels = rows.reduce((s, r) => s + (parseInt(strVal(r, 'parcels'), 10) || 0), 0)
    const totalGoodsValue = rows.reduce((s, r) => s + numVal(r, 'goodsValue'), 0)
    return (
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Merchants" value={rows.length} icon={Package} accent="ops" />
        <StatCard label="Total parcels" value={totalParcels} icon={TrendingUp} accent="transport" />
        <StatCard label="Total goods value" value={fmtMoney(totalGoodsValue, currency)} icon={DollarSign} accent="finance" />
        <StatCard label="Total payable" value={fmtMoney(total, currency)} icon={TrendingDown} accent="warning" />
      </div>
    )
  }

  if (reportKey === 'driver-collections') {
    const total = rows.reduce((s, r) => s + numVal(r, 'value'), 0)
    const drivers = rows.filter((r) => numVal(r, 'value') > 0).length
    return (
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        <StatCard label="Drivers tracked" value={rows.length} icon={Truck} accent="delivery" />
        <StatCard label="Holding cash" value={drivers} icon={TrendingUp} accent="warning" />
        <StatCard label="Total cash out" value={fmtMoney(total, currency)} icon={DollarSign} accent="finance" />
      </div>
    )
  }

  if (reportKey === 'turkey-receivings') {
    const totalParcels = rows.reduce((s, r) => s + (parseInt(strVal(r, 'parcels'), 10) || 0), 0)
    const incomplete = rows.filter((r) => strVal(r, 'status') === 'INCOMPLETE').length
    const merchants = new Set(rows.map((r) => strVal(r, 'merchant'))).size
    return (
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Total receivings" value={rows.length} icon={Package} accent="ops" />
        <StatCard label="Total parcels" value={totalParcels} icon={TrendingUp} accent="transport" />
        <StatCard label="Incomplete" value={incomplete} icon={TrendingDown} accent="warning" />
        <StatCard label="Merchants" value={merchants} icon={Package} accent="ops" />
      </div>
    )
  }

  if (reportKey === 'lebanon-deliveries') {
    const delivered = rows.filter((r) => strVal(r, 'status') === 'DELIVERED').length
    const pending = rows.filter((r) => ['READY', 'OUT_FOR_DELIVERY'].includes(strVal(r, 'status'))).length
    const exceptions = rows.filter((r) => ['EXCEPTION', 'FAILED', 'CANCELLED'].includes(strVal(r, 'status'))).length
    return (
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Total deliveries" value={rows.length} icon={MapPin} accent="delivery" />
        <StatCard label="Delivered" value={delivered} icon={TrendingUp} accent="delivery" />
        <StatCard label="Pending" value={pending} icon={TrendingDown} accent="warning" />
        <StatCard label="Exceptions" value={exceptions} icon={Package} accent="danger" />
      </div>
    )
  }

  return null
}

// ── Chart selector ────────────────────────────────────────────────────────────
function ReportChart({ reportKey, rows }: { reportKey: string; rows: Row[] }) {
  if (reportKey === 'monthly-profit') return <MonthlyProfitChart rows={rows} />
  if (reportKey === 'company-profit') return <ProfitAreaChart rows={rows} />
  if (reportKey === 'load-profit') return <LoadProfitChart rows={rows} />
  if (reportKey === 'air-vs-sea') return <AirVsSeaChart rows={rows} />
  if (reportKey === 'customer-balances') return <HorizontalBarChart rows={rows} title="Top outstanding balances" />
  if (reportKey === 'outstanding') return <HorizontalBarChart rows={rows} title="Outstanding balances" />
  if (reportKey === 'driver-collections') return <HorizontalBarChart rows={rows} title="Cash held by drivers" />
  if (reportKey === 'regional-expenses') return <RegionalExpensesChart rows={rows} />
  if (reportKey === 'merchant-activity') return <HorizontalBarChart rows={rows} title="Merchant payables" />
  if (reportKey === 'merchant-detail') return <MerchantDetailChart rows={rows} />
  if (reportKey === 'turkey-receivings') return <TurkeyStatusChart rows={rows} />
  if (reportKey === 'lebanon-deliveries') return <LebanonDeliveriesChart rows={rows} />
  return null
}

// ── Drilldown: row→page ────────────────────────────────────────────────────────
function drilldownPath(reportKey: string): string | null {
  if (reportKey === 'load-profit') return `/loads`
  if (reportKey === 'customer-balances' || reportKey === 'outstanding') return `/customers`
  if (reportKey === 'driver-collections') return `/drivers`
  if (reportKey === 'merchant-activity' || reportKey === 'merchant-detail') return `/merchants`
  if (reportKey === 'turkey-receivings') return `/turkey-receiving`
  if (reportKey === 'lebanon-deliveries') return `/deliveries`
  return null
}

// ── Status variant ─────────────────────────────────────────────────────────────
function statusVariant(s: string): 'success' | 'danger' | 'partial' | 'neutral' {
  if (['DELIVERED', 'RECEIVED', 'SHIPPED', 'PAID'].includes(s)) return 'success'
  if (['EXCEPTION', 'FAILED', 'INCOMPLETE', 'CANCELLED'].includes(s)) return 'danger'
  if (['OUT_FOR_DELIVERY', 'READY', 'PARTIAL'].includes(s)) return 'partial'
  return 'neutral'
}

// ── Main page ─────────────────────────────────────────────────────────────────
export function ReportDetailPage() {
  const { reportKey } = useParams<{ reportKey: string }>()
  const { can } = useAuth()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const config = reportKey ? REPORT_BY_ID.get(reportKey) : undefined

  const filters: Filters = {
    dateFrom: searchParams.get('dateFrom') ?? '',
    dateTo: searchParams.get('dateTo') ?? '',
    currency: searchParams.get('currency') ?? '',
    office: searchParams.get('office') ?? '',
  }

  const setFilters = useCallback((f: Filters) => {
    const p = new URLSearchParams()
    if (f.dateFrom) p.set('dateFrom', f.dateFrom)
    if (f.dateTo) p.set('dateTo', f.dateTo)
    if (f.currency) p.set('currency', f.currency)
    if (f.office) p.set('office', f.office)
    setSearchParams(p, { replace: true })
  }, [setSearchParams])

  const [filterOpen, setFilterOpen] = useState(false)
  const [sortKey, setSortKey] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  const { run: runDoc, loading: docLoading } = useAsyncAction()

  const reportQuery = useReport({
    reportKey: reportKey ?? '',
    page: 1,
    pageSize: 200,
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
  })

  const rawData = useMemo(() => (reportQuery.data?.data ?? []) as Row[], [reportQuery.data])

  const reportData = useMemo(() => {
    if (!sortKey) return rawData
    return [...rawData].sort((a, b) => {
      const av = a[sortKey]
      const bv = b[sortKey]
      const an = parseFloat(String(av ?? ''))
      const bn = parseFloat(String(bv ?? ''))
      const cmp = !isNaN(an) && !isNaN(bn) ? an - bn : String(av ?? '').localeCompare(String(bv ?? ''))
      return sortDir === 'asc' ? cmp : -cmp
    })
  }, [rawData, sortKey, sortDir])

  const columns = useMemo(() => reportColumns(reportData), [reportData])
  const activeFilters = Object.values(filters).filter(Boolean).length

  if (config && !canViewReport(can, config)) {
    return (
      <div className="page-container flex flex-col items-center gap-4 py-24">
        <IconChip icon={BarChart3} family="danger" size="xl" motion="none" />
        <h2 className="text-[15px] font-bold text-[var(--color-text-primary)]">Access restricted</h2>
        <p className="text-[13px] text-[var(--color-text-muted)]">You do not have permission to view this report.</p>
        <Button variant="secondary" onClick={() => navigate('/reports')}>Back to Reports</Button>
      </div>
    )
  }

  if (!config) {
    return (
      <div className="page-container flex flex-col items-center gap-4 py-24">
        <IconChip icon={BarChart3} family="warning" size="xl" motion="none" />
        <h2 className="text-[15px] font-bold text-[var(--color-text-primary)]">Report not found</h2>
        <Button variant="secondary" onClick={() => navigate('/reports')}>Back to Reports</Button>
      </div>
    )
  }

  const canPrint = reportKey === 'expenses' || reportKey === 'load-profit'
  const canPrintCollections = reportKey === 'driver-collections'
  const rowDrilldownPath = drilldownPath(reportKey ?? '')

  return (
    <div className="flex flex-col gap-0">
      {/* ── Top bar ── */}
      <div className="ui-card rounded-none border-x-0 border-t-0 px-6 py-4" style={cardAccentVars(config.accent)}>
        <Breadcrumb reportName={config.name} />
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <IconChip icon={config.icon} family={config.accent} size="xl" motion="none" />
            <div>
              <h1 className="text-[20px] font-bold leading-tight text-[var(--color-text-primary)]">{config.name}</h1>
              <p className="mt-0.5 text-[13px] text-[var(--color-text-muted)]">{config.description}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {config.supportsDateFilter && (
              <Button
                variant="secondary"
                size="sm"
                icon={<Filter className="size-3.5" />}
                onClick={() => setFilterOpen((v) => !v)}
                className={activeFilters > 0 ? 'ring-1 ring-[var(--accent-border)]' : ''}
              >
                Filters{activeFilters > 0 ? ` (${activeFilters})` : ''}
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              icon={<Download className="size-3.5" />}
              disabled={!reportKey || docLoading}
              onClick={() => reportKey && runDoc(() => exportsApi.report(reportKey), 'Report exported.')}
            >
              Export CSV
            </Button>
            {canPrint && (
              <Button size="sm" icon={<Printer className="size-3.5" />} disabled={docLoading}
                onClick={() => {
                  if (reportKey === 'expenses' || reportKey === 'load-profit') {
                    void runDoc(() => documentsApi.financialReportPdf(reportKey, {}, true), 'Report opened.')
                  }
                }}
              >
                Print PDF
              </Button>
            )}
            {canPrintCollections && (
              <Button size="sm" icon={<Printer className="size-3.5" />} disabled={docLoading}
                onClick={() => void runDoc(() => documentsApi.collectionReportPdf({}, true), 'Report opened.')}
              >
                Print PDF
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* ── Filters ── */}
      <FilterPanel
        open={filterOpen}
        filters={filters}
        onChange={setFilters}
        supportsDate={config.supportsDateFilter ?? false}
      />

      {/* ── Content ── */}
      <div className="page-container flex flex-col gap-6 pt-6">
        {reportQuery.isLoading ? (
          <>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="ui-card h-24 animate-pulse bg-[var(--color-surface-muted)]" />
              ))}
            </div>
            <div className="ui-card h-64 animate-pulse bg-[var(--color-surface-muted)]" />
            <TableSkeleton rows={10} cols={5} />
          </>
        ) : reportQuery.isError ? (
          <div className="flex flex-col items-center gap-4 py-24">
            <IconChip icon={RefreshCw} family="danger" size="lg" motion="none" />
            <p className="text-[13px] text-[var(--color-danger-text)]">
              {apiErrorMessage(reportQuery.error, 'Unable to load report.')}
            </p>
            <Button variant="secondary" size="sm" icon={<RefreshCw className="size-3.5" />} onClick={() => reportQuery.refetch()}>
              Retry
            </Button>
          </div>
        ) : reportData.length === 0 ? (
          <EmptyState
            title="No data for this report"
            message={activeFilters > 0 ? 'Try adjusting or clearing your filters.' : 'No records have been recorded yet.'}
            icon={config.icon}
            accent={config.accent}
            action={activeFilters > 0 ? (
              <Button variant="secondary" size="sm" onClick={() => setFilters({ dateFrom: '', dateTo: '', currency: '', office: '' })}>
                Clear filters
              </Button>
            ) : undefined}
          />
        ) : (
          <>
            <ReportKpiRow reportKey={reportKey ?? ''} rows={reportData} />
            <ReportChart reportKey={reportKey ?? ''} rows={reportData} />

            <div className="ui-card overflow-hidden" style={cardAccentVars(config.accent)}>
              <div className="flex items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-surface-inset)] px-5 py-3">
                <div className="flex items-center gap-2">
                  <Sliders className="size-3.5 text-[var(--color-text-faint)]" />
                  <span className="text-[12px] font-semibold text-[var(--color-text-secondary)]">
                    {reportData.length.toLocaleString()} rows
                  </span>
                  {activeFilters > 0 && <span className="ml-1 text-[11px] text-[var(--color-text-faint)]">· filtered</span>}
                </div>
                {sortKey && (
                  <button type="button" onClick={() => setSortKey(null)}
                    className="text-[11px] text-[var(--color-brand-link)] hover:underline">
                    Clear sort
                  </button>
                )}
              </div>
              <DataTable>
                <table className="ui-table w-full min-w-[600px] text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--color-border)]">
                      {columns.map((k) => (
                        <th key={k}
                          className={cn('px-4 py-3 select-none cursor-pointer hover:text-[var(--color-text-primary)] transition-colors',
                            NUMERIC_KEYS.has(k) && 'col-numeric')}
                          onClick={() => {
                            if (sortKey === k) setSortDir((d) => d === 'asc' ? 'desc' : 'asc')
                            else { setSortKey(k); setSortDir('asc') }
                          }}
                        >
                          <span className="flex items-center gap-1">
                            {COLUMN_LABELS[k] ?? k}
                            {sortKey === k && (sortDir === 'asc' ? <ChevronUp className="size-3 shrink-0" /> : <ChevronDown className="size-3 shrink-0" />)}
                          </span>
                        </th>
                      ))}
                      {config.hasRowDrilldown && <th className="w-8 px-4 py-3" />}
                    </tr>
                  </thead>
                  <tbody>
                    {reportData.map((row, i) => (
                      <tr key={i}
                        className={cn('border-b border-[var(--color-border)]', rowDrilldownPath && 'is-clickable')}
                        onClick={rowDrilldownPath ? () => navigate(rowDrilldownPath) : undefined}
                      >
                        {columns.map((k, j) => {
                          const rawVal = row[k]
                          const isProfit = k === 'profit'
                          const isProfitNeg = isProfit && numVal(row, 'profit') < 0
                          const isStatus = k === 'status' || k === 'paymentStatus'
                          const statusVal = isStatus ? String(rawVal ?? '') : null
                          return (
                            <td key={k} className={cn('px-4 py-3',
                              j === 0 && 'cell-primary',
                              NUMERIC_KEYS.has(k) && 'amount col-numeric tabular-nums',
                              !NUMERIC_KEYS.has(k) && j > 0 && !isStatus && 'text-[var(--color-text-secondary)]',
                              isProfitNeg && 'text-[var(--color-danger-text)]',
                            )}>
                              {statusVal ? (
                                <StatusBadge label={statusVal.replace(/_/g, ' ')} variant={statusVariant(statusVal)} />
                              ) : formatCell(row, k)}
                            </td>
                          )
                        })}
                        {config.hasRowDrilldown && (
                          <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                            {rowDrilldownPath && (
                              <Link to={rowDrilldownPath}
                                className="text-[var(--color-text-faint)] hover:text-[var(--color-brand-link)] transition-colors">
                                <ExternalLink className="size-3.5" />
                              </Link>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DataTable>
              <div className="flex items-center gap-2 border-t border-[var(--color-border)] bg-[var(--color-surface-inset)] px-5 py-2.5 text-[11px] text-[var(--color-text-faint)]">
                <BarChart3 className="size-3" />
                <span>PostgreSQL · {reportData.length} rows</span>
                {(filters.dateFrom || filters.dateTo) && (
                  <span className="ml-2">· {filters.dateFrom || '…'} → {filters.dateTo || '…'}</span>
                )}
                <button type="button" onClick={() => reportQuery.refetch()}
                  className="ml-auto flex items-center gap-1 hover:text-[var(--color-text-secondary)] transition-colors">
                  <RefreshCw className="size-3" />Refresh
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
