import { useMemo, useState } from 'react'
import {
  Activity,
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  DollarSign,
  Landmark,
  MoreHorizontal,
  Package,
  PackageCheck,
  PlaneTakeoff,
  RefreshCw,
  Scale,
  Ship,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { apiErrorMessage } from '../../api/client'
import { todayApi, type CurrencyLine } from '../../api/today'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { AnimatedNumber } from '../../components/ui/AnimatedNumber'
import { Button, IconButton } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { IconChip } from '../../components/ui/IconChip'
import { Money } from '../../components/ui/Money'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { Segmented } from '../../components/ui/Segmented'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { LifecycleRail, LOAD_LIFECYCLE, MethodChip } from '../../components/ui/ShipmentVisuals'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { TodayPanel } from '../../components/dashboard/TodayPanel'
import { ControlTowerHero, type CorridorStation } from '../../components/dashboard/ControlTowerHero'
import { MyWorkPanel } from '../../components/dashboard/MyWorkPanel'
import { DonutChart, MiniTrend, MoneyFlowChart, ShipmentFlowChart, type DonutSlice } from '../../components/dashboard/Charts'
import { RingGauge } from '../../components/dashboard/RingGauge'
import { useCanOpen } from '../../config/useCanOpen'
import { useChartColors } from '../../hooks/useChartColors'
import { quickActionsFor } from '../../lib/quickActions'
import { useDashboardAnalytics, useUpdateDashboardLoadStatus } from '../../hooks/queries/useDashboard'
import { useDashboardState } from '../../hooks/useDashboardState'
import { cardAccentVars, type AccentFamily } from '../../lib/accents'
import { formatDate, formatDateTime, formatMoney, formatTodayLong } from '../../lib/formatters'
import { loadStatusMap } from '../../lib/statusMaps'
import { cn } from '../../lib/cn'

const loadStatusMapLocal = { ...loadStatusMap }

const collectionStatusMap = {
  PAID: { label: 'Paid', variant: 'success' as const },
  PARTIAL: { label: 'Partial', variant: 'partial' as const },
  paid: { label: 'Paid', variant: 'success' as const },
  partial: { label: 'Partial', variant: 'partial' as const },
}

const UI_TO_API_STATUS = {
  'on-the-way': 'ON_THE_WAY',
  loading: 'LOADING',
  arrived: 'ARRIVED',
} as const

type Range = 7 | 30 | 90

function lines(values: CurrencyLine[] | undefined): string {
  return !values || values.length === 0 ? 'None' : values.map((v) => formatMoney(v.amount, v.code)).join(' · ')
}

function PanelLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-bold',
        'text-[var(--color-brand-link)] transition-[background-color,color] duration-[var(--motion-fast)]',
        'hover:bg-[var(--color-info-bg)]',
      )}
    >
      {label}
      <ArrowRight className="size-3.5 transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:translate-x-1 motion-reduce:transform-none" />
    </button>
  )
}

/** Card frame used by every dashboard panel: title row, optional controls, body. */
function Panel({
  title,
  subtitle,
  icon,
  accent = 'ops',
  action,
  className,
  bodyClassName,
  children,
  testId,
}: {
  title: string
  subtitle?: string
  icon?: LucideIcon
  accent?: AccentFamily
  action?: React.ReactNode
  className?: string
  bodyClassName?: string
  children: React.ReactNode
  testId?: string
}) {
  return (
    <section className={cn('ui-card flex min-w-0 flex-col overflow-hidden', className)} style={cardAccentVars(accent)} data-testid={testId}>
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
        <div className="flex min-w-0 items-center gap-3">
          {icon ? <IconChip icon={icon} family={accent} size="md" motion="none" solid /> : null}
          <div className="min-w-0">
            <h2 className="section-title truncate">{title}</h2>
            {subtitle ? <p className="truncate text-[12px] text-[var(--color-text-muted)]">{subtitle}</p> : null}
          </div>
        </div>
        {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
      </header>
      <div className={cn('min-w-0 flex-1', bodyClassName)}>{children}</div>
    </section>
  )
}

/** Headline number card with a ring or a trend line. */
function KpiCard({
  label,
  value,
  icon,
  accent,
  to,
  foot,
  visual,
}: {
  label: string
  value: number
  icon: LucideIcon
  accent: AccentFamily
  to: string
  foot: React.ReactNode
  visual?: React.ReactNode
}) {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      onClick={() => navigate(to)}
      className="group ui-card ui-card-interactive flex min-w-0 flex-col gap-3 p-4 text-left sm:p-5"
      style={cardAccentVars(accent)}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <IconChip icon={icon} family={accent} size="md" motion="lift" solid />
          <p className="truncate text-[12.5px] font-semibold text-[var(--color-text-secondary)]">{label}</p>
        </div>
        <ArrowUpRight className="size-4 shrink-0 text-[var(--color-text-faint)] transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--color-brand-link)] motion-reduce:transform-none" />
      </div>
      <div className="flex items-end justify-between gap-3">
        <p className="font-display text-[2.1rem] leading-none font-extrabold tracking-[-0.035em] text-[var(--color-text-primary)] tabular-nums">
          <AnimatedNumber value={value} />
        </p>
        {visual}
      </div>
      <div className="text-[11.5px] leading-snug text-[var(--color-text-muted)]">{foot}</div>
    </button>
  )
}

export function DashboardPage() {
  const navigate = useNavigate()
  const { can, user } = useAuth()
  const canOpen = useCanOpen()
  const colors = useChartColors()
  // Only jobs this person may do. Jobs that need a name first (customer pays us, pay a merchant) are in Ctrl+K.
  const roleQuickActions = quickActionsFor(can).filter((a) => !a.pick)
  const { showToast } = useApp()
  const updateLoadStatus = useUpdateDashboardLoadStatus()
  const {
    dashboardQuery,
    financialMetrics,
    loads,
    collections,
    accounts,
    recentActivity,
    drawer,
    setDrawer,
    openLoadMenuId,
    setOpenLoadMenuId,
  } = useDashboardState()

  const [range, setRange] = useState<Range>(30)
  const analyticsQuery = useDashboardAnalytics(range)
  const analytics = analyticsQuery.data
  const todayQuery = useQuery({
    queryKey: ['dashboard', 'today'],
    queryFn: ({ signal }) => todayApi.get(signal),
    refetchInterval: 60_000,
  })
  const today = todayQuery.data
  const [currency, setCurrency] = useState<string | null>(null)
  const [feedTab, setFeedTab] = useState<'activity' | 'payments'>('payments')

  const handleLoadStatus = async (loadId: string, uiStatus: keyof typeof UI_TO_API_STATUS) => {
    const apiStatus = UI_TO_API_STATUS[uiStatus]
    try {
      await updateLoadStatus.mutateAsync({ id: loadId, status: apiStatus })
      showToast(`Load marked ${loadStatusMapLocal[uiStatus]?.label ?? uiStatus}`, 'success')
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to update load status.'), 'error')
    }
  }

  const data = dashboardQuery.data
  const statusCount = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of analytics?.shipments?.byStatus ?? []) m.set(r.status, r.count)
    return m
  }, [analytics?.shipments?.byStatus])
  const sc = (...keys: string[]) => keys.reduce((s, k) => s + (statusCount.get(k) ?? 0), 0)
  const hasStatus = Boolean(analytics?.shipments)

  const stations: CorridorStation[] = useMemo(() => {
    const link = (p: string) => (canOpen(p) ? p : null)
    const ops = data?.operations
    return [
      { key: 'tr', label: 'Turkey warehouse', hint: 'Received, waiting for a load', count: hasStatus ? sc('RECEIVED', 'WAITING_FOR_LOAD') : null, to: link('/shipments'), dot: '#8fb0ff' },
      { key: 'loading', label: 'Loading', hint: 'Being put on a load', count: hasStatus ? sc('LOADING') : null, to: link('/loads'), dot: '#a9c2ff' },
      { key: 'transit', label: 'In transit', hint: 'Air or sea, on the way', count: hasStatus ? sc('ON_THE_WAY') : (ops?.onTheWay ?? null), to: link('/loads'), dot: '#7ee6f3' },
      { key: 'arrived', label: 'Arrived', hint: 'In Lebanon, to check in', count: hasStatus ? sc('ARRIVED') : (ops?.arrived ?? null), to: link('/lebanon-arrival'), dot: '#2dd4e6' },
      { key: 'ready', label: 'At the depot', hint: 'Ready or given to a driver', count: hasStatus ? sc('READY_FOR_DELIVERY', 'ASSIGNED') : (ops?.readyDeliveries ?? null), to: link('/warehouse-distribution'), dot: '#c9b6ff' },
      { key: 'out', label: 'Out for delivery', hint: 'With a driver now', count: hasStatus ? sc('OUT_FOR_DELIVERY') : null, to: canOpen('/deliveries') ? '/deliveries?tab=out-for-delivery' : null, dot: '#f9cf72' },
      { key: 'done', label: 'Delivered', hint: 'Handed to the customer', count: hasStatus ? sc('DELIVERED') : (ops?.delivered ?? null), to: canOpen('/deliveries') ? '/deliveries?tab=delivered' : null, dot: '#74e3bd' },
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusCount, hasStatus, data?.operations, canOpen])

  const airCount = analytics?.shipments?.byMethod.find((m) => m.method === 'AIR')?.count ?? null
  const seaCount = analytics?.shipments?.byMethod.find((m) => m.method === 'SEA')?.count ?? null

  const moneyCurrencies = analytics?.money?.currencies ?? []
  const activeCurrency =
    moneyCurrencies.find((c) => c.code === currency) ??
    [...moneyCurrencies].sort((a, b) => Number(b.totalIn) + Number(b.totalCosts) - (Number(a.totalIn) + Number(a.totalCosts)))[0] ??
    null

  const perDay = analytics?.shipments?.perDay ?? []
  const deliveredInRange = perDay.reduce((s, d) => s + d.delivered, 0)
  const receivedInRange = perDay.reduce((s, d) => s + d.received, 0)

  const mixSlices: DonutSlice[] = [
    { key: 'tr', label: 'Turkey warehouse', value: sc('RECEIVED', 'WAITING_FOR_LOAD'), color: colors['chart-1'] },
    { key: 'move', label: 'Loading & in transit', value: sc('LOADING', 'ON_THE_WAY'), color: colors['chart-2'] },
    { key: 'lb', label: 'Arrived & at depot', value: sc('ARRIVED', 'READY_FOR_DELIVERY', 'ASSIGNED'), color: colors['chart-3'] },
    { key: 'out', label: 'Out for delivery', value: sc('OUT_FOR_DELIVERY'), color: colors['chart-5'] },
    { key: 'done', label: 'Delivered', value: sc('DELIVERED'), color: colors['chart-4'] },
  ]
  const mixTotal = mixSlices.reduce((s, x) => s + x.value, 0)

  if (dashboardQuery.isLoading) {
    return (
      <div className="page-container flex flex-col gap-5">
        <div className="skeleton-pulse h-[340px] rounded-[var(--radius-2xl)]" />
        <TableSkeleton rows={4} cols={4} />
      </div>
    )
  }

  if (dashboardQuery.isError) {
    return (
      <div className="page-container flex flex-col items-center justify-center gap-4 py-16">
        <p className="text-[14px] text-[var(--color-danger)]">
          {apiErrorMessage(dashboardQuery.error, 'Unable to load dashboard.')}
        </p>
        <Button variant="secondary" icon={<RefreshCw className="size-3.5" />} onClick={() => dashboardQuery.refetch()}>
          Retry
        </Button>
      </div>
    )
  }

  const summary = data?.summary
  const firstName = user?.name?.split(' ')[0] ?? ''
  const headline = summary
    ? `${summary.activeShipments} shipments are moving between Turkey and Lebanon, on ${summary.activeLoads} active load${summary.activeLoads === 1 ? '' : 's'}. ${summary.readyDeliveries} are ready for delivery.`
    : 'Your shipping, delivery and money at a glance.'

  const deliveredShare = mixTotal > 0 ? sc('DELIVERED') / mixTotal : 0
  const airShare = (airCount ?? 0) + (seaCount ?? 0) > 0 ? (airCount ?? 0) / ((airCount ?? 0) + (seaCount ?? 0)) : 0
  const margin = activeCurrency && Number(activeCurrency.totalIn) > 0
    ? (Number(activeCurrency.totalIn) - Number(activeCurrency.totalCosts)) / Number(activeCurrency.totalIn)
    : null

  return (
    <>
      <h1 className="sr-only">Home</h1>
      <div className="page-container ct-rise flex flex-col gap-5 sm:gap-6">
        {/* 1 — Control tower band ------------------------------------------ */}
        <ControlTowerHero
          firstName={firstName}
          headline={headline}
          dateLabel={formatTodayLong()}
          air={airCount}
          sea={seaCount}
          stations={stations}
          actions={roleQuickActions.map((a) => ({
            id: a.id,
            label: a.label,
            hint: a.hint,
            icon: a.icon,
            onClick: () => navigate(a.to, a.intent ? { state: { quick: a.intent } } : undefined),
          }))}
        />

        {/* 1b — My work: the role's queues, each opening the exact records in its workspace ---------- */}
        <MyWorkPanel />

        {/* 2 — Headline numbers ---------------------------------------------- */}
        {summary && (
          <div className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 sm:gap-4 xl:grid-cols-4" data-testid="home-glance" aria-label="At a glance">
            {can('shipments:read') && (
              <KpiCard
                label="Active shipments"
                value={summary.activeShipments}
                icon={Package}
                accent="ops"
                to="/shipments"
                visual={hasStatus ? (
                  <RingGauge value={deliveredShare} size={58} stroke={6} label={`${Math.round(deliveredShare * 100)}% of shipments delivered`}>
                    <span className="text-[11px] font-bold text-[var(--color-text-primary)] tabular-nums">{Math.round(deliveredShare * 100)}%</span>
                  </RingGauge>
                ) : null}
                foot={hasStatus ? <><b className="text-[var(--color-text-secondary)]">{sc('DELIVERED')}</b> of {mixTotal} shipments delivered</> : 'Not yet delivered'}
              />
            )}
            {can('loads:read') && (
              <KpiCard
                label="Active loads"
                value={summary.activeLoads}
                icon={PlaneTakeoff}
                accent="transport"
                to="/loads"
                visual={airCount !== null || seaCount !== null ? (
                  <RingGauge value={airShare} size={58} stroke={6} from="var(--chart-2)" to="var(--chart-1)" label={`${Math.round(airShare * 100)}% of open shipments go by air`}>
                    <PlaneTakeoff className="size-4 text-[var(--accent-transport-fg)]" aria-hidden />
                  </RingGauge>
                ) : null}
                foot={airCount !== null || seaCount !== null ? <>Open shipments: <b className="text-[var(--color-text-secondary)]">{airCount ?? 0} air</b> · <b className="text-[var(--color-text-secondary)]">{seaCount ?? 0} sea</b></> : 'Not closed yet'}
              />
            )}
            {can('deliveries:read') && (
              <KpiCard
                label="Ready for delivery"
                value={summary.readyDeliveries}
                icon={PackageCheck}
                accent="delivery"
                to="/deliveries?tab=ready"
                visual={perDay.length ? <div className="w-[96px]"><MiniTrend values={perDay.map((d) => d.delivered)} color={colors['chart-3']} /></div> : null}
                foot={perDay.length ? <><b className="text-[var(--color-text-secondary)]">{deliveredInRange}</b> delivered in the last {range} days</> : 'Waiting at the depot'}
              />
            )}
            {can('customers:read') && (
              <KpiCard
                label="Customers"
                value={summary.totalCustomers}
                icon={Users}
                accent="finance"
                to="/customers"
                visual={perDay.length ? <div className="w-[96px]"><MiniTrend values={perDay.map((d) => d.received)} color={colors['chart-4']} /></div> : null}
                foot={<><b className="text-[var(--color-text-secondary)]">{summary.outstandingAccountsCount}</b> customer account{summary.outstandingAccountsCount === 1 ? '' : 's'} with a balance due</>}
              />
            )}
          </div>
        )}

        {/* 3 — Analytics row -------------------------------------------------- */}
        {analytics && (analytics.money || analytics.shipments) ? (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            {analytics.money && activeCurrency ? (
              <Panel
                className="xl:col-span-8"
                title="Money flow"
                subtitle={`Shipping money received vs costs · last ${range} days · ${activeCurrency.code}`}
                icon={TrendingUp}
                accent="finance"
                testId="money-flow"
                action={
                  <>
                    {moneyCurrencies.length > 1 ? (
                      <Segmented<string>
                        label="Currency"
                        value={activeCurrency.code}
                        onChange={setCurrency}
                        options={moneyCurrencies.map((c) => ({ value: c.code, label: c.code }))}
                      />
                    ) : null}
                    <Segmented<string>
                      label="Period"
                      value={String(range)}
                      onChange={(v) => setRange(Number(v) as Range)}
                      options={[
                        { value: '7', label: '7D' },
                        { value: '30', label: '30D' },
                        { value: '90', label: '90D' },
                      ]}
                    />
                  </>
                }
                bodyClassName="px-3 pb-4 sm:px-5"
              >
                <div className="mb-3 grid grid-cols-3 gap-2 px-2 sm:gap-4 sm:px-0">
                  {[
                    { label: 'Money in', value: formatMoney(activeCurrency.totalIn, activeCurrency.code), color: 'var(--chart-in)' },
                    { label: 'Costs', value: formatMoney(activeCurrency.totalCosts, activeCurrency.code), color: 'var(--chart-cost)' },
                    {
                      label: 'Difference',
                      value: formatMoney((Number(activeCurrency.totalIn) - Number(activeCurrency.totalCosts)).toFixed(2), activeCurrency.code),
                      color: 'var(--chart-4)',
                    },
                  ].map((k) => (
                    <div key={k.label} className="min-w-0 rounded-[var(--radius-md)] bg-[var(--color-surface-inset)] px-3 py-2.5 ring-1 ring-[var(--color-border-soft)]">
                      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--color-text-muted)]">
                        <span className="ct-legend-dot" style={{ background: k.color }} /> {k.label}
                      </p>
                      <p className="font-display mt-1 truncate text-[15px] font-extrabold tracking-[-0.02em] text-[var(--color-text-primary)] tabular-nums sm:text-[18px]">
                        {k.value}
                      </p>
                    </div>
                  ))}
                </div>
                <MoneyFlowChart days={activeCurrency.days} currency={activeCurrency.code} />
              </Panel>
            ) : analytics.money ? (
              <Panel
                className="xl:col-span-8"
                title="Money flow"
                subtitle={`Shipping money received vs costs · last ${range} days`}
                icon={TrendingUp}
                accent="finance"
                testId="money-flow"
                bodyClassName="flex items-center justify-center px-5 pb-6"
              >
                <EmptyState accent="finance" icon={TrendingUp} title="No money recorded yet" message="Payments received and costs will draw here, day by day, per currency." />
              </Panel>
            ) : analytics.shipments ? (
              <Panel
                className="xl:col-span-8"
                title="Shipment flow"
                subtitle={`Received in Turkey vs delivered in Lebanon · last ${range} days`}
                icon={Activity}
                accent="ops"
                action={
                  <Segmented<string>
                    label="Period"
                    value={String(range)}
                    onChange={(v) => setRange(Number(v) as Range)}
                    options={[
                      { value: '7', label: '7D' },
                      { value: '30', label: '30D' },
                      { value: '90', label: '90D' },
                    ]}
                  />
                }
                bodyClassName="px-3 pb-4 sm:px-5"
              >
                <ShipmentFlowChart perDay={perDay} height={300} />
              </Panel>
            ) : null}

            {analytics.shipments ? (
              <Panel
                className={analytics.money && activeCurrency ? 'xl:col-span-4' : 'xl:col-span-4'}
                title="Where shipments are"
                subtitle="Every open and delivered shipment, by stage"
                icon={Scale}
                accent="transport"
                bodyClassName="flex flex-col items-center gap-4 px-5 pb-5 sm:flex-row xl:flex-col"
              >
                <DonutChart slices={mixSlices} centerLabel="shipments" size={190} />
                <ul className="flex w-full min-w-0 flex-col gap-1.5">
                  {mixSlices.map((s) => (
                    <li key={s.key} className="flex items-center gap-2.5 rounded-[var(--radius-sm)] px-2 py-1.5 text-[12.5px] hover:bg-[var(--color-surface-hover)]">
                      <span className="ct-legend-dot" style={{ background: s.color }} />
                      <span className="min-w-0 flex-1 truncate text-[var(--color-text-secondary)]">{s.label}</span>
                      <span className="font-bold text-[var(--color-text-primary)] tabular-nums">{s.value}</span>
                      <span className="w-10 text-right text-[11px] text-[var(--color-text-faint)] tabular-nums">
                        {mixTotal ? `${Math.round((s.value / mixTotal) * 100)}%` : '—'}
                      </span>
                    </li>
                  ))}
                </ul>
              </Panel>
            ) : null}

            {analytics.money && analytics.shipments ? (
              <Panel
                className="xl:col-span-8"
                title="Shipment flow"
                subtitle={`Received in Turkey (${receivedInRange}) vs delivered in Lebanon (${deliveredInRange}) · last ${range} days`}
                icon={Activity}
                accent="ops"
                action={
                  <span className="flex items-center gap-3 text-[11.5px] font-semibold text-[var(--color-text-muted)]">
                    <span className="flex items-center gap-1.5"><span className="ct-legend-dot" style={{ background: 'var(--chart-1)' }} />Received</span>
                    <span className="flex items-center gap-1.5"><span className="ct-legend-dot" style={{ background: 'var(--chart-2)' }} />Delivered</span>
                  </span>
                }
                bodyClassName="px-3 pb-4 sm:px-5"
              >
                <ShipmentFlowChart perDay={perDay} />
              </Panel>
            ) : null}

            {today?.money ? (
              <Panel
                className="xl:col-span-4"
                title="Cash position"
                subtitle="Balance in each cashbox now"
                icon={Landmark}
                accent="finance"
                action={canOpen('/cashboxes') ? <PanelLink label="Cash" onClick={() => navigate('/cashboxes')} /> : null}
                bodyClassName="flex flex-col gap-4 px-5 pb-5"
              >
                {today.money.cashboxes.length === 0 ? (
                  <p className="text-[12.5px] text-[var(--color-text-muted)]">No cashboxes yet.</p>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {(() => {
                      const sorted = [...today.money.cashboxes].sort((a, b) => Math.abs(Number(b.balance)) - Math.abs(Number(a.balance)))
                      const top = sorted.slice(0, 6)
                      const max = Math.max(...top.map((b) => Math.abs(Number(b.balance))), 1)
                      return [...top.map((b) => (
                        <li key={b.id} className="min-w-0">
                          <div className="mb-1 flex items-baseline justify-between gap-3 text-[12.5px]">
                            <span className="truncate font-semibold text-[var(--color-text-secondary)]">{b.name}</span>
                            <span className={cn('font-bold tabular-nums', Number(b.balance) < 0 ? 'text-[var(--color-negative)]' : 'text-[var(--color-text-primary)]')}>
                              {formatMoney(b.balance, b.currency)}
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-[var(--chart-track)]">
                            <span
                              className="step-bar block h-full rounded-full"
                              style={{
                                width: `${(Math.abs(Number(b.balance)) / max) * 100}%`,
                                background: Number(b.balance) < 0 ? 'var(--color-danger-dot)' : 'var(--accent-finance-grad)',
                              }}
                            />
                          </div>
                        </li>
                      )), sorted.length > top.length ? (
                        <li key="more" className="text-[12px] text-[var(--color-text-muted)]">
                          Showing the 6 largest of {sorted.length} cashboxes.
                        </li>
                      ) : null]
                    })()}
                  </ul>
                )}
                <div className="grid grid-cols-1 gap-2 border-t border-[var(--color-border-soft)] pt-4">
                  {[
                    { label: 'Customers owe us', value: lines(today.money.customersOweUs), tone: 'warning' as const, to: '/debts' },
                    { label: 'We owe merchants', value: lines(today.money.weOweMerchants), tone: 'neutral' as const, to: '/debts' },
                    { label: 'Advances owed to us', value: lines(today.money.advancesOwedToUs), tone: 'neutral' as const, to: '/hand-over' },
                  ].map((r) => (
                    <button
                      key={r.label}
                      type="button"
                      disabled={!canOpen(r.to)}
                      onClick={() => navigate(r.to)}
                      className="flex items-center justify-between gap-3 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] hover:bg-[var(--color-surface-hover)] disabled:pointer-events-none"
                    >
                      <span className="text-[var(--color-text-muted)]">{r.label}</span>
                      <span className={cn('truncate font-bold tabular-nums', r.tone === 'warning' && r.value !== 'None' ? 'text-[var(--color-warning-text)]' : 'text-[var(--color-text-primary)]')}>
                        {r.value}
                      </span>
                    </button>
                  ))}
                </div>
              </Panel>
            ) : null}
          </div>
        ) : null}

        {/* 4 — This month: finances --------------------------------------- */}
        {financialMetrics.length > 0 && (
          <section aria-label="Financial overview" className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="section-eyebrow" style={cardAccentVars('finance')}>This month — finances</span>
              {canOpen('/money') ? <PanelLink label="Financial overview" onClick={() => navigate('/money')} /> : null}
            </div>
            <div className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 sm:gap-4 xl:grid-cols-4">
              {financialMetrics.map((m, i) => {
                const icons = [DollarSign, TrendingDown, TrendingUp, AlertCircle]
                const accents: AccentFamily[] = ['finance', 'warning', 'ops', 'danger']
                const Icon = icons[i] ?? DollarSign
                const hero = i === 2
                return (
                  <div
                    key={m.label}
                    className={cn('min-w-0 p-4 sm:p-5', hero ? 'ui-card-dark text-white' : 'ui-card')}
                    style={cardAccentVars(accents[i] ?? 'finance')}
                  >
                    <div className="flex items-center gap-2.5">
                      <IconChip icon={Icon} family={accents[i] ?? 'finance'} size="sm" motion="none" solid />
                      <p className={cn('text-[12.5px] font-semibold', hero ? 'text-[#c7d6f5]' : 'text-[var(--color-text-secondary)]')}>{m.label}</p>
                    </div>
                    <p className={cn('font-display mt-3 text-[1.3rem] leading-tight font-extrabold tracking-[-0.025em] tabular-nums break-words', hero ? 'text-white' : 'text-[var(--color-text-primary)]')}>
                      {m.value}
                    </p>
                    <p className={cn('mt-1 text-[11.5px]', hero ? 'text-[#a9bce4]' : 'text-[var(--color-text-muted)]')}>{m.change}</p>
                    {i === 0 && margin !== null ? (
                      <p className="mt-2 inline-flex rounded-full bg-[var(--color-success-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--color-success-text)]">
                        {Math.round(margin * 100)}% kept after costs · last {range}d
                      </p>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* 5 — Work queues per office --------------------------------------- */}
        <TodayPanel hideTrend={Boolean(analytics?.money)} />

        {/* 6 — Loads board -------------------------------------------------- */}
        {can('loads:read') || loads.length > 0 ? (
          <Panel
            title="Loads now"
            subtitle="Loads that are being prepared, on the way or just arrived."
            icon={PlaneTakeoff}
            accent="transport"
            action={<PanelLink label="View All Loads" onClick={() => navigate('/loads')} />}
            bodyClassName="px-4 pb-4 sm:px-5 sm:pb-5"
          >
            {loads.length === 0 ? (
              <EmptyState accent="transport" icon={PlaneTakeoff} title="No active loads" message="Loads that are being prepared, on the way or just arrived will show here." />
            ) : (
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {loads.map((load) => {
                  const status = loadStatusMapLocal[load.status as keyof typeof loadStatusMapLocal] ?? loadStatusMapLocal.arrived
                  const isAir = load.method === 'Air'
                  return (
                    <li key={load.id} className="min-w-0">
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setDrawer({ type: 'load', load })}
                        onKeyDown={(e) => e.key === 'Enter' && setDrawer({ type: 'load', load })}
                        className="group ct-load-card ui-card ui-card-interactive flex h-full cursor-pointer flex-col gap-3 p-4"
                        style={{ ...cardAccentVars('transport'), ['--card-accent-glow' as string]: isAir ? 'var(--accent-ops-glow)' : 'var(--accent-transport-glow)' }}
                      >
                        <span className="ct-load-glow" aria-hidden />
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <IconChip icon={isAir ? PlaneTakeoff : Ship} family={isAir ? 'ops' : 'transport'} size="md" motion="tilt" solid />
                            <div className="min-w-0">
                              <p className="truncate font-mono text-[13px] font-semibold text-[var(--color-text-primary)]">{load.loadNumber}</p>
                              <p className="text-[11px] text-[var(--color-text-muted)]">
                                {load.departure ? `Departs ${formatDate(load.departure)}` : 'No departure date'}
                              </p>
                            </div>
                          </div>
                          <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                            <ActionMenu
                              open={openLoadMenuId === load.id}
                              onClose={() => setOpenLoadMenuId(null)}
                              items={[
                                { label: 'View Details', onClick: () => navigate(`/loads/${load.id}`) },
                                { label: 'Mark On the Way', onClick: () => handleLoadStatus(load.id, 'on-the-way') },
                                { label: 'Mark Loading', onClick: () => handleLoadStatus(load.id, 'loading') },
                                { label: 'Mark Arrived', onClick: () => handleLoadStatus(load.id, 'arrived') },
                              ]}
                              trigger={
                                <IconButton label="Load actions" tooltip={false} onClick={() => setOpenLoadMenuId(openLoadMenuId === load.id ? null : load.id)}>
                                  <MoreHorizontal className="size-4" />
                                </IconButton>
                              }
                            />
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <StatusBadge label={status.label} variant={status.variant} animateChange />
                          <MethodChip method={load.method} />
                        </div>
                        <LifecycleRail steps={LOAD_LIFECYCLE} current={load.status} accent="transport" label={`Load stage: ${status.label}`} />
                        <dl className="grid grid-cols-3 gap-2 border-t border-[var(--color-border-soft)] pt-3 text-center">
                          {[
                            ['Customers', String(load.customers)],
                            ['Parcels', String(load.parcels)],
                            ['Weight', `${load.weightKg} KG`],
                          ].map(([k, v]) => (
                            <div key={k} className="min-w-0">
                              <dt className="text-[10.5px] font-semibold tracking-[0.04em] text-[var(--color-text-faint)] uppercase">{k}</dt>
                              <dd className="mt-0.5 truncate text-[13px] font-bold text-[var(--color-text-primary)] tabular-nums">{v}</dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>
        ) : null}

        {/* 7 — Balances & feed --------------------------------------------- */}
        <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {accounts.length > 0 && (
            <Panel
              title="Outstanding accounts"
              subtitle="Customers with unpaid balances."
              icon={AlertCircle}
              accent="warning"
              action={<PanelLink label="View All" onClick={() => navigate('/customers?balance=outstanding')} />}
            >
              <ul className="flex flex-col pb-2">
                {(() => {
                  const max = Math.max(...accounts.map((a) => Number(a.balance)), 1)
                  return accounts.map((account) => (
                    <li key={account.accountId}>
                      <button
                        type="button"
                        onClick={() => setDrawer({ type: 'account', account })}
                        className="group flex w-full flex-col gap-1.5 px-5 py-2.5 text-left transition-colors hover:bg-[var(--color-surface-hover)]"
                      >
                        <span className="flex w-full items-center gap-3">
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-warning-bg)] text-[11px] font-extrabold text-[var(--color-warning-text)]">
                            {account.name.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('')}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="cell-primary block truncate text-[13px]">{account.name}</span>
                            <span className="cell-secondary block truncate font-mono">{account.code}</span>
                          </span>
                          <span className="shrink-0 text-[13px] font-bold text-[var(--color-warning-text)] tabular-nums">
                            {formatMoney(account.balance, account.currencyCode)}
                          </span>
                        </span>
                        <span className="ml-11 h-1.5 overflow-hidden rounded-full bg-[var(--chart-track)]">
                          <span className="step-bar block h-full rounded-full bg-[image:var(--accent-warning-grad)]" style={{ width: `${(Number(account.balance) / max) * 100}%` }} />
                        </span>
                      </button>
                    </li>
                  ))
                })()}
              </ul>
            </Panel>
          )}

          <Panel
            title={feedTab === 'payments' ? 'Recent payments received' : 'Recent activity'}
            subtitle={feedTab === 'payments' ? 'Latest money collected from customers.' : 'Latest actions across the system.'}
            icon={feedTab === 'payments' ? Wallet : Activity}
            accent={feedTab === 'payments' ? 'delivery' : 'system'}
            className={accounts.length > 0 ? '' : 'lg:col-span-2'}
            action={
              <Segmented<'activity' | 'payments'>
                label="Feed"
                value={feedTab}
                onChange={setFeedTab}
                options={[
                  { value: 'payments', label: 'Payments' },
                  { value: 'activity', label: 'Activity' },
                ]}
              />
            }
          >
            {feedTab === 'payments' ? (
              collections.length === 0 ? (
                <EmptyState accent="delivery" icon={Wallet} title="No payments yet" message="Payments will appear here when customers pay." />
              ) : (
                <ul className="flex flex-col pb-2">
                  {collections.map((row) => {
                    const status = collectionStatusMap[row.paymentStatus as keyof typeof collectionStatusMap] ?? collectionStatusMap.PAID
                    return (
                      <li key={row.id}>
                        <button
                          type="button"
                          onClick={() => setDrawer({ type: 'collection', collection: row })}
                          className="group flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-[var(--color-surface-hover)]"
                        >
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-delivery-bg)] text-[var(--accent-delivery-fg)]">
                            <Wallet className="size-4" aria-hidden />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="cell-primary truncate text-[13px] group-hover:text-[var(--accent-delivery-fg)]">{row.customerName}</p>
                            <p className="cell-secondary truncate">{row.driverName ?? 'Unassigned driver'} · {formatDate(row.collectedAt)}</p>
                          </div>
                          <Money value={formatMoney(row.amount, row.currencyCode)} size="md" className="shrink-0" />
                          <StatusBadge label={status.label} variant={status.variant} className="hidden shrink-0 sm:inline-flex" />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )
            ) : recentActivity.length === 0 ? (
              <EmptyState accent="system" icon={Activity} title="No activity yet" message="Actions people take will show here." />
            ) : (
              <ol className="relative flex flex-col px-5 pb-4">
                <span className="absolute top-2 bottom-6 left-[29px] w-px bg-[var(--color-border)]" aria-hidden />
                {recentActivity.slice(0, 7).map((item) => {
                  const entityAccent: AccentFamily =
                    item.entityType === 'load' ? 'transport'
                    : item.entityType === 'shipment' ? 'ops'
                    : item.entityType === 'delivery' || item.entityType === 'collection' ? 'delivery'
                    : item.entityType === 'payment' || item.entityType === 'expense' || item.entityType === 'cashbox' ? 'finance'
                    : 'system'
                  return (
                    <li key={item.id} className="relative flex items-start gap-3 py-2">
                      <span
                        className="relative z-[1] mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-full border-2 bg-[var(--color-surface)]"
                        style={{ borderColor: `var(--accent-${entityAccent}-solid)` }}
                      >
                        <span className="size-1.5 rounded-full" style={{ backgroundColor: `var(--accent-${entityAccent}-solid)` }} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-semibold text-[var(--color-text-primary)]">{item.action}</p>
                        <p className="truncate text-[11px] text-[var(--color-text-muted)]">
                          {item.userName} · {formatDateTime(item.createdAt)}
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </Panel>
        </section>
      </div>

      <RightDrawer
        open={drawer !== null}
        onClose={() => setDrawer(null)}
        title={
          drawer?.type === 'load'
            ? drawer.load.loadNumber
            : drawer?.type === 'collection'
              ? drawer.collection.collectionNumber
              : drawer?.type === 'account'
                ? drawer.account.name
                : ''
        }
        subtitle={
          drawer?.type === 'load'
            ? `${drawer.load.method} · ${drawer.load.departure ? formatDate(drawer.load.departure) : '—'}`
            : drawer?.type === 'collection'
              ? `Collection · ${formatMoney(drawer.collection.amount, drawer.collection.currencyCode)}`
              : drawer?.type === 'account'
                ? `Outstanding: ${formatMoney(drawer.account.balance, drawer.account.currencyCode)}`
                : undefined
        }
        footer={
          drawer?.type === 'load' ? (
            <div className="flex flex-wrap gap-2">
              {(['on-the-way', 'loading', 'arrived'] as const).map((s) => (
                <Button key={s} variant="secondary" size="sm" onClick={() => handleLoadStatus(drawer.load.id, s)}>
                  {loadStatusMapLocal[s]?.label ?? s}
                </Button>
              ))}
            </div>
          ) : undefined
        }
      >
        {drawer?.type === 'load' && (
          <div className="flex flex-col gap-4">
            <div className="ui-inset flex items-center justify-between gap-3 p-3">
              <MethodChip method={drawer.load.method} />
              <LifecycleRail steps={LOAD_LIFECYCLE} current={drawer.load.status} accent="transport" />
            </div>
            <dl className="flex flex-col gap-2.5 text-[13px]">
              {[
                ['Method', drawer.load.method],
                ['Customers', String(drawer.load.customers)],
                ['Parcels', String(drawer.load.parcels)],
                ['Weight', `${drawer.load.weightKg} KG`],
                ['Departure', drawer.load.departure ? formatDate(drawer.load.departure) : '—'],
                ['Status', loadStatusMapLocal[drawer.load.status as keyof typeof loadStatusMapLocal]?.label ?? drawer.load.status],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between border-b border-[var(--color-border-soft)] pb-2">
                  <dt className="text-[var(--color-text-muted)]">{k}</dt>
                  <dd className="font-semibold text-[var(--color-text-primary)]">{v}</dd>
                </div>
              ))}
            </dl>
            <Button className="w-full" icon={<ArrowRight className="size-3.5" />} onClick={() => navigate(`/loads/${drawer.load.id}`)}>
              Open Load Detail
            </Button>
          </div>
        )}
        {drawer?.type === 'collection' && (
          <dl className="flex flex-col gap-2.5 text-[13px]">
            {[
              ['Reference', drawer.collection.collectionNumber],
              ['Customer', drawer.collection.customerName],
              ['Driver', drawer.collection.driverName ?? '—'],
              ['Amount', formatMoney(drawer.collection.amount, drawer.collection.currencyCode)],
              ['Date', formatDate(drawer.collection.collectedAt)],
              ['Shipment', drawer.collection.shipmentNumber],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between border-b border-[var(--color-border-soft)] pb-2">
                <dt className="text-[var(--color-text-muted)]">{k}</dt>
                <dd className="font-semibold text-[var(--color-text-primary)]">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {drawer?.type === 'account' && (
          <div className="flex flex-col gap-4">
            <dl className="flex flex-col gap-2.5 text-[13px]">
              {[
                ['Name', drawer.account.name],
                ['Code', drawer.account.code],
                ['Outstanding', formatMoney(drawer.account.balance, drawer.account.currencyCode)],
                ['Currency', drawer.account.currencyCode],
                ['Last Activity', drawer.account.lastActivityAt ? formatDate(drawer.account.lastActivityAt) : '—'],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between border-b border-[var(--color-border-soft)] pb-2">
                  <dt className="text-[var(--color-text-muted)]">{k}</dt>
                  <dd className={cn('font-semibold', k === 'Outstanding' ? 'text-[var(--color-warning)]' : 'text-[var(--color-text-primary)]')}>{v}</dd>
                </div>
              ))}
            </dl>
            <Button className="w-full" icon={<ArrowRight className="size-3.5" />} onClick={() => navigate(`/customers`)}>
              View Customer Profile
            </Button>
          </div>
        )}
      </RightDrawer>
    </>
  )
}
