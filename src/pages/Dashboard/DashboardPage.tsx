import {
  ArrowRight,
  MoreHorizontal,
  PackageCheck,
  Package,
  PlaneTakeoff,
  Users,
  RefreshCw,
  Wallet,
  TrendingUp,
  TrendingDown,
  Activity,
  Truck,
  MapPin,
  Clock,
  CheckCircle2,
  AlertCircle,
  DollarSign,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { useApp } from '../../app/providers/AppProvider'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { Button, IconButton } from '../../components/ui/Button'
import { Card, CardHeader, SectionHeading } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { IconChip } from '../../components/ui/IconChip'
import { Money } from '../../components/ui/Money'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { LifecycleRail, LOAD_LIFECYCLE, MethodChip } from '../../components/ui/ShipmentVisuals'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { TodayPanel } from '../../components/dashboard/TodayPanel'
import { FinancialStatCard, StatCard } from '../../components/ui/StatCard'
import { useAuth } from '../../app/providers/AuthProvider'
import { quickActionsFor } from '../../lib/quickActions'
import { useUpdateDashboardLoadStatus } from '../../hooks/queries/useDashboard'
import { useDashboardState } from '../../hooks/useDashboardState'
import { cardAccentVars, type AccentFamily } from '../../lib/accents'
import { formatDate, formatMoney } from '../../lib/formatters'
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

function PanelLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-1 text-[12px] font-bold',
        'text-[var(--color-brand-link)] transition-[background-color,color] duration-[var(--motion-fast)]',
        'hover:bg-[var(--color-info-bg)]',
      )}
    >
      {label}
      <ArrowRight className="size-3.5 transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:translate-x-1 motion-reduce:transform-none" />
    </button>
  )
}

export function DashboardPage() {
  const navigate = useNavigate()
  const { can } = useAuth()
  // Only jobs this person may do. Jobs that need a name first (customer pays us, pay a merchant) are in Ctrl+K.
  const roleQuickActions = quickActionsFor(can).filter((a) => !a.pick)
  const { showToast } = useApp()
  const updateLoadStatus = useUpdateDashboardLoadStatus()
  const {
    dashboardQuery,
    operationalKpis,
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

  const handleLoadStatus = async (loadId: string, uiStatus: keyof typeof UI_TO_API_STATUS) => {
    const apiStatus = UI_TO_API_STATUS[uiStatus]
    try {
      await updateLoadStatus.mutateAsync({ id: loadId, status: apiStatus })
      showToast(`Load marked ${loadStatusMapLocal[uiStatus]?.label ?? uiStatus}`, 'success')
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to update load status.'), 'error')
    }
  }

  if (dashboardQuery.isLoading) {
    return (
      <div className="page-container flex flex-col gap-5">
        <TableSkeleton rows={4} cols={4} />
        <TableSkeleton rows={6} />
      </div>
    )
  }

  if (dashboardQuery.isError) {
    return (
      <div className="page-container flex flex-col items-center justify-center gap-4 py-16">
        <p className="text-[14px] text-[var(--color-danger)]">
          {apiErrorMessage(dashboardQuery.error, 'Unable to load dashboard.')}
        </p>
        <Button
          variant="secondary"
          icon={<RefreshCw className="size-3.5" />}
          onClick={() => dashboardQuery.refetch()}
        >
          Retry
        </Button>
      </div>
    )
  }

  return (
    <>
      <h1 className="sr-only">Home</h1>
      <div className="page-container flex flex-col gap-5 sm:gap-6">
        {/* What is waiting for this person today ------------------------- */}
        <TodayPanel>
            {/* At a glance: the totals people ask for first ----------------- */}
            {dashboardQuery.data ? (
              <section aria-label="At a glance" data-testid="home-glance">
                <SectionHeading label="At a glance" accent="ops" />
                <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
                  {can('customers:read') ? (
                    <button type="button" className="flex text-left" onClick={() => navigate('/customers')}>
                      <StatCard label="Customers" value={dashboardQuery.data.summary.totalCustomers} icon={Users} accent="ops" interactive />
                    </button>
                  ) : null}
                  {can('shipments:read') ? (
                    <button type="button" className="flex text-left" onClick={() => navigate('/shipments')}>
                      <StatCard label="Active Shipments" value={dashboardQuery.data.summary.activeShipments} icon={Package} accent="ops" interactive />
                    </button>
                  ) : null}
                  {can('loads:read') ? (
                    <button type="button" className="flex text-left" onClick={() => navigate('/loads')}>
                      <StatCard label="Active Loads" value={dashboardQuery.data.summary.activeLoads} icon={PlaneTakeoff} accent="transport" interactive />
                    </button>
                  ) : null}
                  {can('deliveries:read') ? (
                    <button type="button" className="flex text-left" onClick={() => navigate('/deliveries')}>
                      <StatCard label="Ready for Delivery" value={dashboardQuery.data.summary.readyDeliveries} icon={PackageCheck} accent="delivery" interactive />
                    </button>
                  ) : null}
                </div>
              </section>
            ) : null}

            {/* Quick actions ------------------------------------------------- */}
            <section>
              <SectionHeading label="Do something" accent="system" />
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
                {roleQuickActions.map((action) => {
                  const Icon = action.icon
                  const accent: AccentFamily = ['customer-pays', 'pay-merchant', 'handover', 'expense', 'advance', 'collect'].includes(action.id) ? 'finance' : 'ops'
                  return (
                    <button
                      key={action.id}
                      type="button"
                      title={action.hint}
                      onClick={() => navigate(action.to, action.pick ? undefined : action.intent ? { state: { quick: action.intent } } : undefined)}
                      className="group ui-card ui-card-interactive flex items-center gap-2.5 px-3 py-2.5 text-left"
                      style={cardAccentVars(accent)}
                    >
                      <IconChip icon={Icon} family={accent} size="md" motion="lift" />
                      <span className="min-w-0 truncate text-[12.5px] font-semibold text-[var(--color-text-primary)]">
                        {action.label}
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
        </TodayPanel>

        {/* Active loads -------------------------------------------------- */}
        <Card className="overflow-hidden" style={cardAccentVars('transport')}>
          <CardHeader
            bordered
            icon={PlaneTakeoff}
            accent="transport"
            title={
              <span className="flex items-center gap-2">
                Loads Now
              </span>
            }
            subtitle="Loads that are being prepared, on the way or just arrived."
            action={<PanelLink label="View All Loads" onClick={() => navigate('/loads')} />}
          />

          {loads.length === 0 ? (
            <EmptyState
              accent="transport"
              icon={PlaneTakeoff}
              title="No active loads"
              message="Loads that are being prepared, on the way or just arrived will show here."
            />
          ) : (
            <DataTable>
              <table className="ui-table min-w-[900px]">
                <thead>
                  <tr>
                    <th className="text-left">Load</th>
                    <th className="text-left">Method</th>
                    <th className="col-numeric">Customers</th>
                    <th className="col-numeric">Parcels</th>
                    <th className="col-numeric">Weight</th>
                    <th className="text-left">Departure</th>
                    <th className="text-left">Status</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loads.map((load) => {
                    const status =
                      loadStatusMapLocal[load.status as keyof typeof loadStatusMapLocal] ??
                      loadStatusMapLocal.arrived
                    return (
                      <tr
                        key={load.id}
                        className="is-clickable"
                        onClick={() => setDrawer({ type: 'load', load })}
                        onKeyDown={(e) => e.key === 'Enter' && setDrawer({ type: 'load', load })}
                        tabIndex={0}
                      >
                        <td>
                          <div className="flex flex-col">
                            <span className="cell-primary">{load.loadNumber}</span>
                            <LifecycleRail
                              steps={LOAD_LIFECYCLE}
                              current={load.status}
                              accent="transport"
                              className="mt-1"
                              label={`Load stage: ${status.label}`}
                            />
                          </div>
                        </td>
                        <td>
                          <MethodChip method={load.method} />
                        </td>
                        <td className="col-numeric text-[var(--color-text-secondary)]">
                          {load.customers}
                        </td>
                        <td className="col-numeric text-[var(--color-text-secondary)]">
                          {load.parcels}
                        </td>
                        <td className="col-numeric text-[var(--color-text-secondary)]">
                          {load.weightKg} KG
                        </td>
                        <td className="text-[var(--color-text-secondary)]">
                          {load.departure ? formatDate(load.departure) : '—'}
                        </td>
                        <td>
                          <StatusBadge label={status.label} variant={status.variant} animateChange />
                        </td>
                        <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                          <ActionMenu
                            open={openLoadMenuId === load.id}
                            onClose={() => setOpenLoadMenuId(null)}
                            className={cn('row-actions', openLoadMenuId === load.id && 'is-open')}
                            items={[
                              {
                                label: 'View Details',
                                onClick: () => navigate(`/loads/${load.id}`),
                              },
                              {
                                label: 'Mark On the Way',
                                onClick: () => handleLoadStatus(load.id, 'on-the-way'),
                              },
                              {
                                label: 'Mark Loading',
                                onClick: () => handleLoadStatus(load.id, 'loading'),
                              },
                              {
                                label: 'Mark Arrived',
                                onClick: () => handleLoadStatus(load.id, 'arrived'),
                              },
                            ]}
                            trigger={
                              <IconButton
                                label="Load actions"
                                tooltip={false}
                                onClick={() =>
                                  setOpenLoadMenuId(openLoadMenuId === load.id ? null : load.id)
                                }
                              >
                                <MoreHorizontal className="size-4" />
                              </IconButton>
                            }
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </DataTable>
          )}
        </Card>

        {/* Financial KPIs ------------------------------------------------ */}
        {financialMetrics.length > 0 && (
          <section aria-label="Financial overview">
            <SectionHeading label="This month — finances" accent="finance" />
            <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
              {financialMetrics.map((m, i) => {
                const icons = [DollarSign, TrendingDown, TrendingUp, AlertCircle]
                const changeVariants = ['positive', 'negative', 'neutral', 'neutral'] as const
                const Icon = icons[i] ?? DollarSign
                return (
                  <FinancialStatCard
                    key={m.label}
                    label={m.label}
                    value={m.value}
                    change={m.change}
                    changeVariant={changeVariants[i] ?? 'neutral'}
                    variant={i === 0 ? 'highlight' : 'default'}
                    icon={Icon}
                  />
                )
              })}
            </div>
          </section>
        )}

        {/* Operational pipeline ----------------------------------------- */}
        <section aria-label="Operational pipeline">
          <SectionHeading label="Shipment pipeline" accent="transport" />
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            {operationalKpis.map((kpi) => {
              const icons = { 'On the Way': Truck, Arrived: MapPin, 'Waiting for Delivery': Clock, Delivered: CheckCircle2 }
              const accents: Record<string, AccentFamily> = { 'On the Way': 'transport', Arrived: 'ops', 'Waiting for Delivery': 'warning', Delivered: 'delivery' }
              const Icon = icons[kpi.label as keyof typeof icons] ?? Package
              const accent = (accents[kpi.label] ?? 'ops') as AccentFamily
              return (
                <button
                  key={kpi.label}
                  type="button"
                  className="flex text-left"
                  onClick={() => navigate('/shipments')}
                >
                  <StatCard label={kpi.label} value={kpi.value} icon={Icon} accent={accent} interactive />
                </button>
              )
            })}
          </div>
        </section>

        {/* Outstanding accounts + activity ------------------------------- */}
        <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Outstanding accounts */}
          {accounts.length > 0 && (
            <Card className="overflow-hidden" style={cardAccentVars('warning')}>
              <CardHeader
                bordered
                icon={AlertCircle}
                accent="warning"
                title="Outstanding Accounts"
                subtitle="Customers with unpaid balances."
                action={<PanelLink label="View All" onClick={() => navigate('/customers?balanceFilter=positive')} />}
              />
              <ul className="flex flex-col">
                {accounts.map((account) => (
                  <li key={account.accountId}>
                    <button
                      type="button"
                      onClick={() => setDrawer({ type: 'account', account })}
                      className={cn(
                        'group flex w-full items-center gap-3 border-b border-[var(--color-border-soft)] px-4 py-2.5 text-left last:border-0',
                        'transition-[background-color,box-shadow] duration-[var(--motion-fast)] ease-[var(--ease-out)]',
                        'hover:bg-[var(--color-surface-hover)] hover:shadow-[inset_3px_0_0_var(--color-warning)]',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="cell-primary truncate text-[13px]">{account.name}</p>
                        <p className="cell-secondary truncate">{account.code}</p>
                      </div>
                      <span className="shrink-0 font-semibold text-[13px] text-[var(--color-warning)]">
                        {formatMoney(account.balance, account.currencyCode)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {/* Recent activity */}
          {recentActivity.length > 0 && (
            <Card className="overflow-hidden" style={cardAccentVars('system')}>
              <CardHeader
                bordered
                icon={Activity}
                accent="system"
                title="Recent Activity"
                subtitle="Latest actions across the system."
              />
              <ul className="flex flex-col">
                {recentActivity.slice(0, 6).map((item) => {
                  const entityAccent: AccentFamily =
                    item.entityType === 'load' ? 'transport'
                    : item.entityType === 'shipment' ? 'ops'
                    : item.entityType === 'delivery' || item.entityType === 'collection' ? 'delivery'
                    : item.entityType === 'payment' || item.entityType === 'expense' || item.entityType === 'cashbox' ? 'finance'
                    : 'system'
                  return (
                    <li key={item.id} className="flex items-start gap-3 border-b border-[var(--color-border-soft)] px-4 py-2.5 last:border-0">
                      <span
                        className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border"
                        style={{
                          backgroundColor: `var(--accent-${entityAccent}-bg)`,
                          borderColor: `var(--accent-${entityAccent}-border)`,
                        }}
                      >
                        <span
                          className="size-1.5 rounded-full"
                          style={{ backgroundColor: `var(--accent-${entityAccent}-solid)` }}
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-medium text-[var(--color-text-primary)]">
                          {item.action}
                        </p>
                        <p className="truncate text-[11px] text-[var(--color-text-muted)]">
                          {item.userName} · {formatDate(item.createdAt)}
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </Card>
          )}
        </section>

        {/* Delivery + finance detail panels ------------------------------ */}
        <section className="grid grid-cols-1 gap-5">
          <Card className="overflow-hidden" style={cardAccentVars('delivery')}>
            <CardHeader
              bordered
              icon={Wallet}
              accent="delivery"
              title="Recent Payments Received"
              action={
                <PanelLink label="View All" onClick={() => navigate('/collections')} />
              }
            />
            {collections.length === 0 ? (
              <EmptyState
                accent="delivery"
                icon={Wallet}
                title="No payments yet"
                message="Payments will appear here when customers pay."
              />
            ) : (
              <ul className="flex flex-col">
                {collections.map((row) => {
                  const status =
                    collectionStatusMap[row.paymentStatus as keyof typeof collectionStatusMap] ??
                    collectionStatusMap.PAID
                  return (
                    <li key={row.id}>
                      <button
                        type="button"
                        onClick={() => setDrawer({ type: 'collection', collection: row })}
                        className={cn(
                          'group flex w-full items-center gap-3 border-b border-[var(--color-border-soft)] px-4 py-2.5 text-left last:border-0',
                          'transition-[background-color,box-shadow] duration-[var(--motion-fast)] ease-[var(--ease-out)]',
                          'hover:bg-[var(--color-surface-hover)] hover:shadow-[inset_3px_0_0_var(--accent-delivery-solid)]',
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="cell-primary truncate text-[13px] group-hover:text-[var(--accent-delivery-fg)]">
                            {row.customerName}
                          </p>
                          <p className="cell-secondary truncate">
                            {row.driverName ?? 'Unassigned driver'}
                          </p>
                        </div>
                        <Money
                          value={formatMoney(row.amount, row.currencyCode)}
                          size="md"
                          className="shrink-0"
                        />
                        <StatusBadge
                          label={status.label}
                          variant={status.variant}
                          className="shrink-0"
                        />
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </Card>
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
                <Button
                  key={s}
                  variant="secondary"
                  size="sm"
                  onClick={() => handleLoadStatus(drawer.load.id, s)}
                >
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
                [
                  'Status',
                  loadStatusMapLocal[drawer.load.status as keyof typeof loadStatusMapLocal]?.label ??
                    drawer.load.status,
                ],
              ].map(([k, v]) => (
                <div
                  key={k}
                  className="flex justify-between border-b border-[var(--color-border-soft)] pb-2"
                >
                  <dt className="text-[var(--color-text-muted)]">{k}</dt>
                  <dd className="font-semibold text-[var(--color-text-primary)]">{v}</dd>
                </div>
              ))}
            </dl>
            <Button
              className="w-full"
              icon={<ArrowRight className="size-3.5" />}
              onClick={() => navigate(`/loads/${drawer.load.id}`)}
            >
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
              <div
                key={k}
                className="flex justify-between border-b border-[var(--color-border-soft)] pb-2"
              >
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
                <div
                  key={k}
                  className="flex justify-between border-b border-[var(--color-border-soft)] pb-2"
                >
                  <dt className="text-[var(--color-text-muted)]">{k}</dt>
                  <dd className={cn('font-semibold', k === 'Outstanding' ? 'text-[var(--color-warning)]' : 'text-[var(--color-text-primary)]')}>{v}</dd>
                </div>
              ))}
            </dl>
            <Button
              className="w-full"
              icon={<ArrowRight className="size-3.5" />}
              onClick={() => navigate(`/customers`)}
            >
              View Customer Profile
            </Button>
          </div>
        )}
      </RightDrawer>
    </>
  )
}
