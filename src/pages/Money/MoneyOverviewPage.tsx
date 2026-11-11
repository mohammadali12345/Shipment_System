import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Coins,
  HandCoins,
  Info,
  Store,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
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
import { moneyOverviewApi, type MoneyLine, type MoneyOverview } from '../../api/moneyOverview'
import type { ReportRow } from '../../api/types'
import { apiErrorMessage } from '../../api/client'
import { AnimatedMoney } from '../../components/ui/AnimatedNumber'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { IconChip } from '../../components/ui/IconChip'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useReport } from '../../hooks/queries/useReports'
import { cardAccentVars, type AccentFamily } from '../../lib/accents'
import { cn } from '../../lib/cn'
import { formatDate, formatMoney } from '../../lib/formatters'

/* ─── helpers ──────────────────────────────────────────────────────────── */

type Tone = 'neutral' | 'good' | 'bad' | 'warn'

function sumLines(lines: MoneyLine[]): number {
  return lines.reduce((s, l) => s + parseFloat(l.amount || '0'), 0)
}

function profitTone(lines: MoneyLine[]): Tone {
  const total = sumLines(lines)
  return total < 0 ? 'bad' : total > 0 ? 'good' : 'neutral'
}

const ALERT_STYLE = {
  danger: 'border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]',
  warning: 'border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]',
  info: 'border-[var(--color-info-border)] bg-[var(--color-info-bg)] text-[var(--color-info-text)]',
} as const

/* ─── KPI card ──────────────────────────────────────────────────────────── */

function KpiCard({
  label,
  icon: Icon,
  lines,
  tone = 'neutral',
  hint,
  to,
  accent = 'finance',
}: {
  label: string
  icon: LucideIcon
  lines: MoneyLine[]
  tone?: Tone
  hint?: string
  to: string
  accent?: AccentFamily
}) {
  const valueColor =
    tone === 'good' ? 'text-[var(--color-success-text)]'
      : tone === 'bad' ? 'text-[var(--color-danger-text)]'
        : 'text-[var(--color-text-primary)]'

  return (
    <Link
      to={to}
      className="group ui-card ui-card-metric ui-card-accent ui-card-interactive flex flex-col gap-2.5 p-4"
      style={cardAccentVars(accent)}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <IconChip icon={Icon} family={accent} size="sm" motion="lift" />
          <span className="text-[12px] font-semibold text-[var(--color-text-muted)]">{label}</span>
        </div>
        <ArrowUpRight className="size-3.5 text-[var(--color-text-faint)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transform-none" />
      </div>

      <div className="flex flex-col gap-0.5 min-h-[2rem]">
        {lines.length === 0 ? (
          <span className="text-[1.25rem] font-bold tabular-nums text-[var(--color-text-faint)]">—</span>
        ) : (
          lines.map((l) => (
            <AnimatedMoney
              key={l.code}
              amount={l.amount}
              format={(exact) => formatMoney(exact, l.code)}
              className={cn('text-[1.25rem] font-bold tabular-nums leading-tight', valueColor)}
            />
          ))
        )}
      </div>

      {hint ? (
        <p className="text-[11.5px] text-[var(--color-text-faint)] leading-snug">{hint}</p>
      ) : null}
    </Link>
  )
}

/* ─── Monthly trend chart ───────────────────────────────────────────────── */

interface TrendRow {
  month: string
  Income: number
  Expenses: number
  Profit: number
}

function buildTrendData(rows: ReportRow[]): TrendRow[] {
  return rows
    .filter((r) => r.label)
    .map((r) => {
      const income = parseFloat(String(r.shippingCollected ?? r.revenue ?? '0')) || 0
      const expenses = parseFloat(String(r.expenses ?? '0')) || 0
      const profit = parseFloat(String(r.profit ?? '0')) || 0
      return {
        month: String(r.label).slice(0, 7),
        Income: income,
        Expenses: expenses,
        Profit: profit,
      }
    })
    .slice(-12)
}

function MonthlyTrendChart({ rows }: { rows: ReportRow[] }) {
  const data = buildTrendData(rows)
  if (data.length < 2) return null

  const currency = String(rows[0]?.currency ?? '')
  const fmt = (v: number) => {
    const abs = Math.abs(v)
    if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`
    if (abs >= 1_000) return `${(v / 1_000).toFixed(0)}k`
    return v.toFixed(0)
  }
  const fmtFull = (v: number) => formatMoney(Math.abs(v).toFixed(2), currency)

  return (
    <div className="ui-card overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-[var(--color-border)] px-5 py-3.5">
        <div>
          <h2 className="text-[13px] font-bold text-[var(--color-text-primary)]">Monthly Financial Trend</h2>
          <p className="text-[11.5px] text-[var(--color-text-muted)]">
            Shipping income, operating costs, and net profit by month{currency ? ` (${currency})` : ''}
          </p>
        </div>
        <Link to="/reports" className="text-[12px] font-semibold text-[var(--color-brand-link)] hover:underline">
          Full reports →
        </Link>
      </div>
      <div className="p-4 pt-3">
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 4 }} barCategoryGap="22%">
            <CartesianGrid strokeDasharray="3 6" stroke="var(--chart-grid)" vertical={false} />
            <XAxis
              dataKey="month"
              tick={{ fontSize: 10.5, fill: 'var(--color-text-muted)' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v: string) => {
                const parts = v.split('-')
                return parts.length === 2 ? `${parts[1]}/${parts[0].slice(2)}` : v
              }}
            />
            <YAxis
              tick={{ fontSize: 10.5, fill: 'var(--color-text-muted)' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={fmt}
              width={44}
            />
            <Tooltip
              formatter={(value, name) => [fmtFull(Number(value ?? 0)), name]}
              contentStyle={{
                background: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: 12,
                boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
              }}
              labelStyle={{ fontWeight: 600, marginBottom: 4, color: 'var(--color-text-primary)' }}
            />
            <Legend
              wrapperStyle={{ fontSize: 11, paddingTop: 10 }}
              iconType="circle"
              iconSize={8}
            />
            <Bar dataKey="Income" fill="var(--chart-4)" radius={[5, 5, 1, 1]} maxBarSize={22} />
            <Bar dataKey="Expenses" fill="var(--chart-cost)" radius={[5, 5, 1, 1]} maxBarSize={22} />
            <Bar dataKey="Profit" fill="var(--chart-1)" radius={[5, 5, 1, 1]} maxBarSize={22} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

/* ─── Cash balance mini-chart ───────────────────────────────────────────── */

function CashPositionBars({ items }: { items: MoneyOverview['cash'] }) {
  if (items.length === 0) return null
  const max = Math.max(...items.map((c) => parseFloat(c.balance || '0')), 0)

  return (
    <div className="ui-card overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-3.5">
        <div>
          <h2 className="text-[13px] font-bold text-[var(--color-text-primary)]">Cash Positions</h2>
          <p className="text-[11.5px] text-[var(--color-text-muted)]">Current balance in each cashbox</p>
        </div>
        <Link to="/cashboxes" className="text-[12px] font-semibold text-[var(--color-brand-link)] hover:underline">
          Open cashboxes →
        </Link>
      </div>
      <div className="flex flex-col gap-3 p-5">
        {items.map((c) => {
          const val = parseFloat(c.balance || '0')
          const pct = max > 0 ? (val / max) * 100 : 0
          return (
            <div key={c.id} className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-4">
                <span className="text-[12.5px] font-semibold text-[var(--color-text-secondary)]">
                  {c.name}
                </span>
                <span className="text-[13px] font-bold tabular-nums text-[var(--color-text-primary)]">
                  {formatMoney(c.balance, c.currency)}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-surface-muted)]">
                <div
                  className="h-full rounded-full bg-[var(--accent-finance-solid)] transition-all duration-500"
                  style={{ width: `${Math.max(pct, 2)}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ─── Flow tile ─────────────────────────────────────────────────────────── */

function FlowTile({
  label, icon: Icon, lines, to, hint, tone, cta, accent = 'ops',
}: {
  label: string; icon: LucideIcon; lines: MoneyLine[]; to: string; hint?: string; tone?: Tone; cta: string; accent?: AccentFamily
}) {
  const valueColor =
    tone === 'good' ? 'text-[var(--color-success-text)]'
      : tone === 'bad' ? 'text-[var(--color-danger-text)]'
        : 'text-[var(--color-text-primary)]'

  return (
    <Link
      to={to}
      className="ui-card ui-card-accent ui-card-interactive group flex min-w-0 flex-col gap-2.5 p-4 focus-visible:outline-2 focus-visible:outline-[var(--color-brand-link)]"
      style={cardAccentVars(accent)}
    >
      <div className="flex items-center gap-2">
        <IconChip icon={Icon} family={accent} size="sm" />
        <p className="text-[12px] font-semibold text-[var(--color-text-muted)]">{label}</p>
      </div>
      {lines.length === 0 ? (
        <p className="text-[1.1rem] font-bold tabular-nums text-[var(--color-text-faint)]">Nothing</p>
      ) : (
        <div className="flex flex-col gap-0.5">
          {lines.map((l) => (
            <AnimatedMoney
              key={l.code}
              amount={l.amount}
              format={(exact) => formatMoney(exact, l.code)}
              className={cn('text-[1.25rem] font-bold tabular-nums leading-tight', valueColor)}
            />
          ))}
        </div>
      )}
      {hint ? <p className="text-[11.5px] text-[var(--color-text-muted)]">{hint}</p> : null}
      <span className="mt-auto inline-flex items-center gap-1 pt-1 text-[12px] font-bold text-[var(--color-brand-link)]">
        {cta} <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none" aria-hidden />
      </span>
    </Link>
  )
}

/* ─── Section wrapper ───────────────────────────────────────────────────── */

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="section-eyebrow">{title}</h2>
        {hint ? <p className="mt-1 text-[12px] text-[var(--color-text-faint)]">{hint}</p> : null}
      </div>
      {children}
    </section>
  )
}

/* ─── Balance list card ─────────────────────────────────────────────────── */

function BalanceCard({
  title, to, toLabel, empty, children,
}: { title: string; to: string; toLabel: string; empty: string; children: React.ReactNode[] }) {
  return (
    <div className="ui-card flex min-w-0 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--color-border-soft)] px-4 py-3">
        <h3 className="text-[13.5px] font-bold">{title}</h3>
        <Link to={to} className="text-[12px] font-semibold text-[var(--color-brand-link)] hover:underline">{toLabel}</Link>
      </div>
      {children.length === 0 ? (
        <p className="px-4 py-6 text-center text-[12.5px] text-[var(--color-text-muted)]">{empty}</p>
      ) : (
        <ul className="divide-y divide-[var(--color-border-soft)]">{children}</ul>
      )}
    </div>
  )
}

/* ─── Main page ─────────────────────────────────────────────────────────── */

export function MoneyOverviewPage() {
  const query = useQuery({
    queryKey: ['money-overview'],
    queryFn: ({ signal }) => moneyOverviewApi.get(signal),
    refetchInterval: 60_000,
  })
  const trendQuery = useReport({ reportKey: 'monthly-profit', pageSize: 12 })

  if (query.isLoading && !query.data) {
    return (
      <div className="page-container">
        <TableSkeleton rows={6} />
      </div>
    )
  }
  if (query.isError || !query.data) {
    return (
      <div className="page-container">
        <EmptyState
          title="Could not load financial overview"
          message={apiErrorMessage(query.error, 'Please try again.')}
          action={<Button variant="secondary" onClick={() => query.refetch()}>Try again</Button>}
        />
      </div>
    )
  }
  const d: MoneyOverview = query.data
  const trendRows = trendQuery.data?.data ?? []

  const cashTotals: MoneyLine[] = d.cash.reduce<MoneyLine[]>((acc, c) => {
    const existing = acc.find((l) => l.code === c.currency)
    if (existing) {
      existing.amount = (parseFloat(existing.amount) + parseFloat(c.balance)).toFixed(2)
    } else {
      acc.push({ code: c.currency, amount: c.balance })
    }
    return acc
  }, [])

  return (
    <div className="page-container flex flex-col gap-6" data-testid="money-overview">
      <h1 className="sr-only">Finance Overview</h1>

      {/* ── Alerts ── */}
      {d.alerts.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-label="Needs attention">
          {d.alerts.map((a) => (
            <li key={a.id}>
              <Link
                to={a.to}
                className={cn(
                  'flex items-center gap-2 rounded-[var(--radius-md)] border px-3 py-2.5 text-[12.5px] font-semibold',
                  ALERT_STYLE[a.level],
                )}
              >
                {a.level === 'info' ? <Info className="size-4 shrink-0" aria-hidden /> : <AlertTriangle className="size-4 shrink-0" aria-hidden />}
                <span className="min-w-0 flex-1">{a.text}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      {/* ── Hero KPI row ── */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard
          label="Customers owe us"
          icon={Users}
          lines={d.customersOwe.totals}
          to="/debts"
          accent="warning"
          hint={
            d.customersOwe.count > 0
              ? `${d.customersOwe.count} customer${d.customersOwe.count !== 1 ? 's' : ''}`
              : 'No outstanding receivables'
          }
        />
        <KpiCard
          label="We owe merchants"
          icon={Store}
          lines={d.merchantsOwed.totals}
          tone="bad"
          to="/merchant-payables"
          accent="danger"
          hint={
            d.merchantsOwed.count > 0
              ? `${d.merchantsOwed.count} merchant${d.merchantsOwed.count !== 1 ? 's' : ''}`
              : 'No outstanding payables'
          }
        />
        <KpiCard
          label="Cash on hand"
          icon={Banknote}
          lines={cashTotals}
          to="/cashboxes"
          accent="finance"
          hint={`${d.cash.length} cashbox${d.cash.length !== 1 ? 'es' : ''}`}
        />
        <KpiCard
          label="This month profit"
          icon={TrendingUp}
          lines={d.thisMonth.profit}
          tone={profitTone(d.thisMonth.profit)}
          to="/reports"
          accent="success"
          hint={d.thisMonth.profit.length === 0 ? 'No data yet this month' : undefined}
        />
      </div>

      {/* ── Monthly trend + Cash positions side by side ── */}
      {(trendRows.length >= 2 || d.cash.length > 0) && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          {trendRows.length >= 2 && (
            <div className="xl:col-span-2">
              <MonthlyTrendChart rows={trendRows} />
            </div>
          )}
          {d.cash.length > 0 && (
            <div className={trendRows.length >= 2 ? '' : 'xl:col-span-3'}>
              <CashPositionBars items={d.cash} />
            </div>
          )}
        </div>
      )}

      {/* ── This month summary ── */}
      <Section
        title="This month"
        hint="Shipping money received minus operating costs. Goods money belongs to merchants and is not income."
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <FlowTile label="Money in (shipping)" icon={TrendingUp} to="/reports" cta="See report" lines={d.thisMonth.moneyIn} accent="finance" />
          <FlowTile label="Operating costs" icon={TrendingDown} to="/expenses" cta="See costs" lines={d.thisMonth.costs} accent="warning" />
          <FlowTile
            label="Net profit"
            icon={TrendingUp}
            to="/reports"
            cta="See report"
            lines={d.thisMonth.profit}
            tone={profitTone(d.thisMonth.profit)}
            hint={d.thisMonth.profit.length === 0 ? 'No activity yet this month' : undefined}
            accent="success"
          />
        </div>
        {d.thisMonth.goodsMoneyReceived.length > 0 ? (
          <p className="text-[12px] text-[var(--color-text-faint)]">
            Goods money received this month (belongs to merchants):{' '}
            {d.thisMonth.goodsMoneyReceived.map((l) => formatMoney(l.amount, l.code)).join(' · ')}
          </p>
        ) : null}
      </Section>

      {/* ── Money flows ── */}
      <Section title="Money coming in" hint="What other people owe the company.">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <FlowTile
            label="Customers owe" icon={Users} to="/debts" cta="See who owes"
            lines={d.customersOwe.totals} accent="warning"
            hint={d.customersOwe.count > 0 ? `${d.customersOwe.count} customer${d.customersOwe.count !== 1 ? 's' : ''}` : 'No customer owes anything'}
          />
          <FlowTile
            label="Cash with drivers" icon={Truck} to="/hand-over" cta="Hand over money"
            lines={d.drivers.holding} accent="transport"
            hint={d.drivers.missing.length > 0 ? 'Some money recorded as missing' : 'Customer cash not yet handed in'}
          />
          <FlowTile
            label="Advances not paid back" icon={HandCoins} to="/employees" cta="See advances"
            lines={d.advancesNotPaidBack} accent="ops"
          />
        </div>
      </Section>

      <Section title="Money going out" hint="What the company owes to others.">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <FlowTile
            label="We owe merchants" icon={Store} to="/merchant-payables" cta="Pay a merchant"
            lines={d.merchantsOwed.totals} accent="danger"
            hint={d.merchantsOwed.count > 0 ? `${d.merchantsOwed.count} merchant${d.merchantsOwed.count !== 1 ? 's' : ''}` : 'We owe no merchant'}
          />
          <FlowTile
            label="Driver earnings owed" icon={Coins} to="/hand-over" cta="Pay earnings"
            lines={d.drivers.weOwe} accent="delivery"
            hint="Delivery earnings not yet paid to drivers"
          />
          <FlowTile
            label="Customer credit" icon={Wallet} to="/accounts" cta="See payment history"
            lines={d.customerCredit.totals} accent="ops"
            hint={d.customerCredit.count > 0 ? `${d.customerCredit.count} customer${d.customerCredit.count !== 1 ? 's' : ''} paid in advance` : 'No customer has a credit balance'}
          />
        </div>
      </Section>

      {/* ── Top balance lists ── */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <BalanceCard title="Top customer receivables" to="/debts" toLabel="See all" empty="No customer owes anything.">
          {d.customersOwe.top.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[12.5px]">
              <div className="min-w-0">
                <Link to={`/customers/${c.id}`} className="block truncate font-semibold text-[var(--color-brand-link)] hover:underline">{c.name}</Link>
                <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--color-text-muted)]">
                  {c.code}
                  {c.overLimit ? <StatusBadge label="Over limit" variant="danger" /> : null}
                  {c.status === 'ON_HOLD' ? <StatusBadge label="On Hold" variant="warning" /> : null}
                  {c.status === 'BLOCKED' ? <StatusBadge label="Blocked" variant="danger" /> : null}
                </p>
              </div>
              <p className="shrink-0 font-bold tabular-nums text-[var(--color-text-primary)]">{formatMoney(c.amount, c.currency)}</p>
            </li>
          ))}
        </BalanceCard>

        <BalanceCard title="Merchants we owe" to="/merchant-payables" toLabel="See all" empty="We owe no merchant.">
          {d.merchantsOwed.top.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[12.5px]">
              <div className="min-w-0">
                <Link to={`/merchants/${m.id}`} className="block truncate font-semibold text-[var(--color-brand-link)] hover:underline">{m.name}</Link>
                <p className="text-[11px] text-[var(--color-text-muted)]">{m.code}</p>
              </div>
              <p className="shrink-0 font-bold tabular-nums text-[var(--color-danger-text)]">−{formatMoney(m.amount, m.currency)}</p>
            </li>
          ))}
        </BalanceCard>

        <BalanceCard title="Drivers holding cash" to="/hand-over" toLabel="Hand over" empty="No driver is holding company cash.">
          {d.drivers.rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[12.5px]">
              <div className="min-w-0">
                <p className="truncate font-semibold text-[var(--color-text-primary)]">{r.name}</p>
                <p className="text-[11px] text-[var(--color-text-muted)]">
                  {r.lastHandover ? `Last handover ${formatDate(r.lastHandover)}` : 'Has not handed over yet'}
                  {Number.parseFloat(r.missing) > 0 ? ` · Missing ${formatMoney(r.missing, r.currency)}` : ''}
                </p>
              </div>
              <p className="shrink-0 font-bold tabular-nums">{formatMoney(r.holding, r.currency)}</p>
            </li>
          ))}
        </BalanceCard>
      </div>
    </div>
  )
}
