import { ProfitTrendChart } from '../../components/dashboard/ProfitTrendChart'
import {
  ArrowRight,
  BarChart3,
  Clock,
  Lock,
  Search,
  Sparkles,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../app/providers/AuthProvider'
import { cardAccentVars } from '../../lib/accents'
import { cn } from '../../lib/cn'
import { IconChip } from '../../components/ui/IconChip'
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  REPORT_CONFIGS,
  canViewReport,
  type ReportCategory,
} from './reports.config'

// ── Individual report card ────────────────────────────────────────────────────
function ReportCard({
  report,
  locked,
  onClick,
}: {
  report: (typeof REPORT_CONFIGS)[number]
  locked: boolean
  onClick: () => void
}) {
  const meta = CATEGORY_META[report.category]
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={locked}
      className={cn(
        'group ui-card ui-card-accent flex flex-col gap-3 p-4 text-left',
        'transition-[transform,box-shadow,border-color,background-color] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
        locked
          ? 'cursor-not-allowed opacity-50'
          : 'hover:-translate-y-0.5 hover:shadow-[var(--shadow-md)] motion-reduce:hover:translate-y-0',
      )}
      style={cardAccentVars(report.accent)}
    >
      <div className="flex items-start justify-between gap-2">
        <IconChip icon={report.icon} family={report.accent} size="md" motion={locked ? 'none' : 'lift'} />
        {locked ? (
          <Lock className="size-3.5 shrink-0 text-[var(--color-text-faint)]" />
        ) : (
          <ArrowRight className="size-4 shrink-0 translate-x-0 text-[var(--color-text-faint)] transition-[transform,opacity] duration-150 opacity-0 group-hover:translate-x-0.5 group-hover:opacity-100 motion-reduce:transform-none" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="mb-0.5 text-[13px] font-bold text-[var(--color-text-primary)] leading-snug">{report.name}</p>
        <p className="text-[11.5px] text-[var(--color-text-muted)] leading-snug">{report.description}</p>
      </div>
      <div className="flex items-center gap-1.5">
        <span
          className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
          style={{
            background: 'var(--accent-bg)',
            color: 'var(--accent-fg)',
          }}
        >
          {meta.label}
        </span>
        {report.supportsDateFilter && (
          <span className="text-[10px] text-[var(--color-text-faint)]">· date range</span>
        )}
      </div>
    </button>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────
export function ReportsOverviewPage() {
  const { can } = useAuth()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')

  const now = useMemo(() => new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), [])

  const reportsByCategory = useMemo(() => {
    const filtered = REPORT_CONFIGS.filter(
      (r) =>
        !search ||
        r.name.toLowerCase().includes(search.toLowerCase()) ||
        r.description.toLowerCase().includes(search.toLowerCase()),
    )
    const grouped = new Map<ReportCategory, typeof REPORT_CONFIGS>()
    for (const r of filtered) {
      const list = grouped.get(r.category) ?? []
      list.push(r)
      grouped.set(r.category, list)
    }
    return grouped
  }, [search])

  const totalReports = REPORT_CONFIGS.length
  const accessibleReports = REPORT_CONFIGS.filter((r) => canViewReport(can, r)).length

  const categoryCounts = useMemo(
    () =>
      CATEGORY_ORDER.map((cat) => ({
        cat,
        total: REPORT_CONFIGS.filter((r) => r.category === cat).length,
        accessible: REPORT_CONFIGS.filter((r) => r.category === cat && canViewReport(can, r)).length,
      })),
    [can],
  )

  return (
    <div className="page-container flex flex-col gap-8">
      {/* ── Header ── */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <BarChart3 className="size-5 text-[var(--color-brand-link)]" />
            <h1 className="text-[22px] font-bold tracking-tight text-[var(--color-text-primary)]">
              Reports &amp; Analytics
            </h1>
          </div>
          <p className="text-[13px] text-[var(--color-text-muted)]">
            {accessibleReports} of {totalReports} reports available to you
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--color-text-faint)]">
          <Clock className="size-3" />
          <span>Data as of {now}</span>
        </div>
      </div>

      {/* ── Profitability by month (real data; profit permission only) ── */}
      {can('reports:profit') ? (
        <section className="ui-card p-4 sm:p-5">
          <h2 className="mb-3 text-[15px] font-semibold text-[var(--color-text-primary)]">Profit by month</h2>
          <ProfitTrendChart />
        </section>
      ) : null}

      {/* ── Category summary tiles ── */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {categoryCounts.map(({ cat, total, accessible }) => {
          const meta = CATEGORY_META[cat]
          return (
            <button
              key={cat}
              type="button"
              onClick={() => {
                const el = document.getElementById(`cat-${cat}`)
                el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }}
              className="ui-card ui-card-accent flex flex-col items-center gap-2 p-3 text-center transition-[transform,box-shadow] duration-[var(--motion-base)] hover:-translate-y-0.5 hover:shadow-[var(--shadow-sm)] motion-reduce:hover:translate-y-0"
              style={cardAccentVars(meta.accent)}
            >
              <IconChip icon={meta.icon} family={meta.accent} size="sm" motion="none" />
              <div>
                <p className="text-[18px] font-bold tabular-nums text-[var(--color-text-primary)]">{accessible}/{total}</p>
                <p className="text-[10px] font-semibold text-[var(--color-text-muted)] uppercase tracking-wide">{meta.label}</p>
              </div>
            </button>
          )
        })}
      </div>

      {/* ── Search ── */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--color-text-faint)]" />
        <input
          type="search"
          placeholder="Search reports…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] py-2.5 pl-9 pr-4 text-[13px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-faint)] focus:border-[var(--color-brand-link)] focus:outline-none focus:ring-1 focus:ring-[var(--color-brand-link)]/30 transition-colors duration-[var(--motion-base)]"
        />
      </div>

      {/* ── Report categories ── */}
      {search && reportsByCategory.size === 0 && (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <BarChart3 className="size-10 text-[var(--color-text-faint)]" />
          <p className="text-[13px] font-semibold text-[var(--color-text-secondary)]">No reports match "{search}"</p>
          <button
            type="button"
            onClick={() => setSearch('')}
            className="text-[12px] text-[var(--color-brand-link)] hover:underline"
          >
            Clear search
          </button>
        </div>
      )}

      {CATEGORY_ORDER.filter((cat) => reportsByCategory.has(cat)).map((cat) => {
        const reports = reportsByCategory.get(cat) ?? []
        const meta = CATEGORY_META[cat]
        return (
          <section key={cat} id={`cat-${cat}`} className="flex flex-col gap-4">
            {/* Section heading */}
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2" style={cardAccentVars(meta.accent)}>
                <div
                  className="flex size-7 items-center justify-center rounded-[var(--radius-md)]"
                  style={{ background: 'var(--accent-bg)' }}
                >
                  <meta.icon className="size-4" style={{ color: 'var(--accent-fg)' }} />
                </div>
                <h2 className="text-[15px] font-bold text-[var(--color-text-primary)]">{meta.label}</h2>
              </div>
              <div className="h-px flex-1 bg-[var(--color-border)]" />
              <span className="text-[11px] font-bold tabular-nums text-[var(--color-text-faint)]">
                {reports.length} report{reports.length !== 1 ? 's' : ''}
              </span>
            </div>

            {/* Report cards grid */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {reports.map((report) => {
                const locked = !canViewReport(can, report)
                return (
                  <ReportCard
                    key={report.id}
                    report={report}
                    locked={locked}
                    onClick={() => navigate(`/reports/${report.id}`)}
                  />
                )
              })}
            </div>
          </section>
        )
      })}

      {/* ── Footer hint ── */}
      <div className="flex items-center justify-center gap-2 py-4 text-[11px] text-[var(--color-text-faint)]">
        <Sparkles className="size-3" />
        <span>Click any report card to open the full interactive report with charts, filters and drilldowns.</span>
      </div>
    </div>
  )
}
