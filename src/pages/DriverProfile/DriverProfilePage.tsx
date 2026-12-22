import { CustomerText } from '../../components/shared/CustomerText'
import { DriverMoneyHistory, DriverMoneyTotals } from '../../components/drivers/DriverMoneyHistory'
import { useDriverMoneyHistory } from '../../hooks/queries/useDriverMoney'
import { DriverShortagePanel } from './DriverShortagePanel'
import { EntityLink } from '../../components/shared/EntityLink'
import {
  ArrowLeft,
  Banknote,
  ClipboardList,
  MapPin,
  PackageCheck,
  Truck,
  Wallet,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useGoBack } from '../../hooks/useGoBack'
import { useOpenEditFromNavigation } from '../../lib/useOpenEditFromNavigation'
import { EditDriverDrawer } from '../Drivers/EditDriverDrawer'
import { Button } from '../../components/ui/Button'
import { useAuth } from '../../app/providers/AuthProvider'
import { useApp } from '../../app/providers/AppProvider'
import { useDriver, useUpdateDriver } from '../../hooks/queries/useDrivers'
import { ApiError, apiErrorMessage } from '../../api/client'
import type { ApiDeliveryListItem } from '../../api/types'
import { Card, CardHeader, SectionHeading } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { IconChip } from '../../components/ui/IconChip'
import { Money } from '../../components/ui/Money'
import { DetailsSkeleton } from '../../components/ui/Skeleton'
import { StatCard } from '../../components/ui/StatCard'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { cardAccentVars, type AccentFamily } from '../../lib/accents'
import {
  apiDeliveryStatusMap,
  apiDriverStatusMap,
  apiPaymentStatusMap,
  mapApiStatus,
} from '../../lib/apiStatusMaps'
import { shownPaymentStatus } from '../../lib/collectionAmounts'
import { formatDate, formatDateTime, formatMoney, formatWeight } from '../../lib/formatters'

/**
 * `formatMoney` bakes the currency code into its output. Presentation-only
 * split so the code can render as its own chip next to the figure.
 */
function amountOnly(amount: string | number | null | undefined, code: string): string {
  const formatted = formatMoney(amount, code)
  const negative = formatted.startsWith('-')
  const body = negative ? formatted.slice(1) : formatted
  const stripped = body.startsWith(`${code} `) ? body.slice(code.length + 1) : body
  return `${negative ? '-' : ''}${stripped}`
}

/** Metric tile for figures that exist per currency — currencies are never merged. */
function CurrencyMetricCard({
  label,
  items,
  icon,
  accent,
}: {
  label: string
  items: Array<{ code: string; amount: string }>
  icon: LucideIcon
  accent: AccentFamily
}) {
  const stacked = items.length > 1
  return (
    <div
      className="group ui-card ui-card-metric ui-card-accent flex flex-1 items-center gap-4 p-4 sm:p-[1.125rem]"
      style={cardAccentVars(accent)}
    >
      <IconChip icon={icon} family={accent} size="lg" motion="lift" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="metric-label truncate">{label}</p>
        {items.length === 0 ? (
          <p className="metric-value">—</p>
        ) : (
          <div className="flex min-w-0 flex-col gap-1">
            {items.map((item) => (
              <Money
                key={item.code}
                value={amountOnly(item.amount, item.code)}
                currency={item.code}
                size={stacked ? 'lg' : 'xl'}
                className="min-w-0"
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function DeliveryTable({
  deliveries,
  emptyMessage,
  emptyTitle,
  accent = 'delivery',
}: {
  deliveries: ApiDeliveryListItem[]
  emptyMessage: string
  emptyTitle: string
  accent?: AccentFamily
}) {
  if (deliveries.length === 0) {
    return <EmptyState accent={accent} icon={Truck} title={emptyTitle} message={emptyMessage} />
  }

  return (
    <DataTable>
      <table className="ui-table min-w-[860px]" style={cardAccentVars(accent)}>
        <thead>
          <tr>
            <th className="text-left">Shipment</th>
            <th className="text-left">Customer</th>
            <th className="text-left">Goods</th>
            <th className="text-left">Area</th>
            <th className="col-numeric">To collect</th>
            <th className="col-numeric">Collected</th>
            <th className="text-left">Delivery</th>
            <th className="text-left">Payment</th>
          </tr>
        </thead>
        <tbody>
          {deliveries.map((d) => {
            const ds = mapApiStatus(apiDeliveryStatusMap, d.deliveryStatus)
            const ps = mapApiStatus(apiPaymentStatusMap, shownPaymentStatus(d))
            const currencyCode = d.currency.code
            return (
              <tr key={d.id}>
                <td>
                  {d.shipmentId ? (
                    <Link to={`/shipments/${d.shipmentId}`} className="cell-primary text-[var(--color-brand-link)] hover:underline">
                      {d.shipment?.shipmentNumber ?? '—'}
                    </Link>
                  ) : (
                    <span className="cell-primary">{d.shipment?.shipmentNumber ?? '—'}</span>
                  )}
                </td>
                <td>
                  <EntityLink kind="customer" id={d.customer?.id} className="cell-primary"><CustomerText customer={d.customer} /></EntityLink>
                </td>
                <td className="whitespace-nowrap tabular-nums">{d.shipment?.parcels ?? '—'} carton(s)<span className="block text-[11.5px] text-[var(--color-text-muted)]">{formatWeight(d.shipment?.weightKg)}</span></td>
                <td className="text-[var(--color-text-secondary)]">{d.area?.name ?? '—'}</td>
                <td className="col-numeric">
                  <Money
                    value={amountOnly(d.remaining, currencyCode)}
                    currency={currencyCode}
                    size="md"
                  />
                </td>
                <td className="col-numeric">
                  <Money
                    value={amountOnly(d.collection?.collectedTotal ?? d.amountCollected, currencyCode)}
                    currency={currencyCode}
                    size="md"
                    polarity="positive"
                  />
                </td>
                <td>
                  <StatusBadge label={ds.label} variant={ds.variant} />
                </td>
                <td>
                  <StatusBadge label={ps.label} variant={ps.variant} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </DataTable>
  )
}

/** All of the driver's money: totals over all time, and everything that happened one by one. */
function DriverMoneyCard({ driverId }: { driverId: string }) {
  const { data } = useDriverMoneyHistory(driverId, 50)
  return (
    <Card accent="finance" className="flex flex-col gap-4 p-4 sm:p-5">
      <CardHeader title="All money" subtitle="Collected, handed over, earned and advances" icon={Wallet} accent="finance" />
      {data ? <DriverMoneyTotals totals={data.totals} /> : null}
      <details><summary className="cursor-pointer text-[13px] font-semibold">Everything, one by one</summary><DriverMoneyHistory driverId={driverId} /></details>
    </Card>
  )
}

/** Shared framing for the "not found" / failed states. */
function ProfileFallback({ message }: { message: string }) {
  return (
    <div className="page-container">
      <Card accent="delivery" accentEdge className="overflow-hidden">
        <EmptyState
          accent="delivery"
          icon={Truck}
          title={message}
          message="Pick a driver from the list to open their profile."
          action={
            <Link
              to="/drivers"
              className="group inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-1.5 py-1 text-[13px] font-semibold text-[var(--color-brand-link)] hover:bg-[var(--color-info-bg)]"
            >
              <ArrowLeft className="size-4 transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:-translate-x-1 motion-reduce:transform-none" />
              Back to Drivers
            </Link>
          }
        />
      </Card>
    </div>
  )
}

export function DriverProfilePage() {
  const { id } = useParams<{ id: string }>()
  const back = useGoBack('/drivers', 'Back to Drivers')
  const { showToast } = useApp()
  const { can } = useAuth()
  const canWrite = can('drivers:write')
  const [editOpen, setEditOpen] = useState(false)
  useOpenEditFromNavigation(useCallback(() => setEditOpen(true), []))
  const driverQuery = useDriver(id)
  const updateDriver = useUpdateDriver(id ?? '')

  if (driverQuery.isLoading && !driverQuery.data) {
    return <DetailsSkeleton />
  }

  if (driverQuery.isError) {
    const error = driverQuery.error
    if (error instanceof ApiError && error.status === 404) {
      return <ProfileFallback message="Driver not found." />
    }

    return <ProfileFallback message={apiErrorMessage(error, 'Failed to load driver.')} />
  }

  const driver = driverQuery.data
  if (!driver) {
    return <ProfileFallback message="Driver not found." />
  }

  const status = mapApiStatus(apiDriverStatusMap, driver.status)
  const summary = driver.summary
  const areaNames = driver.areas?.map((a) => a.area.name).join(' / ') ?? '—'
  const accountBalance = summary.accountBalance

  return (
    <div className="page-container flex flex-col gap-5">
      <button
        type="button"
        onClick={back.go}
        className="group flex w-fit items-center gap-1 text-[13px] text-[var(--color-brand-link)] hover:underline"
      >
        <ArrowLeft className="size-4 transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:-translate-x-1 motion-reduce:transform-none" />
        {back.label}
      </button>

      {/* Identity ------------------------------------------------------- */}
      <Card accent="delivery" accentEdge className="group p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3.5 sm:gap-4">
            <IconChip icon={Truck} family="delivery" size="xl" motion="lift" strokeWidth={1.9} />
            <div className="min-w-0">
              <h2 className="truncate text-[20px] leading-[var(--leading-tight)] font-bold tracking-[var(--type-tracking-tight)] text-[var(--color-text-primary)] sm:text-[22px]">
                {driver.name}
              </h2>
              {/* Single text node — the meta line is rendered verbatim. */}
              <p className="mt-2 flex items-start gap-1.5 text-[13px] leading-[var(--leading-snug)] text-[var(--color-text-secondary)]">
                <MapPin
                  className="mt-0.5 size-3.5 shrink-0 text-[var(--color-text-faint)]"
                  aria-hidden
                />
                <span className="min-w-0">
                  Driver ID: {driver.code} · {driver.phone} · {areaNames} · Created {formatDate(driver.createdAt)}
                </span>
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:pt-1">
            {canWrite ? (
              <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
                Edit
              </Button>
            ) : null}
            <StatusBadge label={status.label} variant={status.variant} animateChange />
          </div>
        </div>
      </Card>

      {/* Duty metrics --------------------------------------------------- */}
      <section>
        <SectionHeading label="Summary" accent="delivery" />
        <div className="stagger-in grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3 2xl:grid-cols-5">
          <StatCard
            label="Assigned"
            value={summary.assignedCount}
            icon={ClipboardList}
            accent="delivery"
          />
          <StatCard
            label="Out for Delivery"
            value={summary.outForDelivery}
            icon={Truck}
            accent="delivery"
          />
          <StatCard
            label="Completed Today"
            value={summary.completedToday}
            icon={PackageCheck}
            accent="delivery"
          />
          <CurrencyMetricCard
            label="To Collect"
            items={summary.toCollectByCurrency}
            icon={Wallet}
            accent="finance"
          />
          <CurrencyMetricCard
            label="Money Taken for Company"
            items={summary.collectedByCurrency}
            icon={Banknote}
            accent="finance"
          />
        </div>
      </section>

      {/* Delivery workload --------------------------------------------- */}
      <section>
        <SectionHeading label="Delivery Jobs" accent="delivery" />
        <div className="flex flex-col gap-5">
          <Card accent="delivery" className="overflow-hidden">
            <CardHeader
              bordered
              title="Current Deliveries"
              subtitle={`${driver.activeDeliveries.length} active`}
              icon={Truck}
              accent="delivery"
            />
            <DeliveryTable
              deliveries={driver.activeDeliveries}
              emptyTitle="No active deliveries"
              emptyMessage="No deliveries assigned."
            />
          </Card>

          <Card accent="delivery" className="overflow-hidden">
            <CardHeader
              bordered
              title="Delivery History"
              subtitle={`${driver.deliveryHistory.length} finished: delivered, returned or cancelled`}
              icon={PackageCheck}
              accent="delivery"
            />
            <DeliveryTable
              deliveries={driver.deliveryHistory}
              emptyTitle="No delivery history"
              emptyMessage="No delivery history yet."
            />
          </Card>
        </div>
      </section>

      {/* Financial position -------------------------------------------- */}
      <section className="flex flex-col gap-4">
        <SectionHeading label="Driver Money" accent="finance" />
        {id ? <DriverShortagePanel driverId={id} driverName={driver.name} /> : null}
        {id && can('handovers:read') ? <DriverMoneyCard driverId={id} /> : null}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <Card accent="finance" className="overflow-hidden xl:col-span-2">
            <CardHeader
              bordered
              title="Payments Collected"
              subtitle={`${driver.collections.length} collection${driver.collections.length !== 1 ? 's' : ''}`}
              icon={Banknote}
              accent="finance"
            />
            {driver.collections.length === 0 ? (
              <EmptyState
                accent="finance"
                icon={Banknote}
                title="No payments collected"
                message="This driver has not collected any payments yet."
              />
            ) : (
              <DataTable>
                <table className="ui-table min-w-[720px]" style={cardAccentVars('finance')}>
                  <thead>
                    <tr>
                      <th className="text-left">Payment</th>
                      <th className="text-left">Shipment</th>
                      <th className="text-left">Customer</th>
                      <th className="col-numeric">Amount</th>
                      <th className="text-left">Method</th>
                      <th className="text-left">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {driver.collections.map((c) => (
                      <tr key={c.id} className={c.reversedAt ? 'opacity-60' : undefined}>
                        <td>
                          <span className="cell-primary">{c.collectionNumber}</span>{c.reversedAt ? <span className="block text-[11.5px] text-[var(--color-text-muted)]">Reversed, not counted</span> : null}
                        </td>
                        <td>
                          <EntityLink kind="shipment" id={c.shipment?.id}>{c.shipment?.shipmentNumber ?? '—'}</EntityLink>
                        </td>
                        <td className="text-[var(--color-text-secondary)]">
                          <EntityLink kind="customer" id={c.customer?.id}><CustomerText customer={c.customer} /></EntityLink>
                        </td>
                        <td className="col-numeric">
                          <Money
                            value={amountOnly(c.amount, c.currency.code)}
                            currency={c.currency.code}
                            size="md"
                            polarity="positive"
                          />
                        </td>
                        <td className="cell-secondary">{c.paymentMethod}</td>
                        <td className="cell-secondary whitespace-nowrap">
                          {formatDateTime(c.collectedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DataTable>
            )}
          </Card>

          {accountBalance ? (
            /* Single navy feature surface on the page --------------- */
            <div
              className="group ui-card-dark flex flex-col justify-between gap-4 p-4 sm:p-5"
              style={cardAccentVars('finance')}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className="inline-flex size-[26px] shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-white/10 text-[var(--color-brand-accent)] ring-1 ring-white/15 ring-inset transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:scale-110 motion-reduce:transform-none"
                  aria-hidden
                >
                  <Wallet className="size-3.5" strokeWidth={2.25} />
                </span>
                <h3 className="text-[15px] font-bold text-[var(--color-brand-accent)]">
                  Driver Account Balance
                </h3>
              </div>
              <div>
                <span className="flex items-baseline gap-2">
                  <span className="text-[length:var(--type-kpi)] leading-none font-bold tabular-nums tracking-[-0.03em] text-[var(--color-text-inverse)]">
                    {amountOnly(accountBalance.balance, accountBalance.currency.code)}
                  </span>
                  <span className="inline-flex h-4 shrink-0 items-center rounded-[var(--radius-xs)] bg-white/10 px-[5px] text-[9.5px] font-bold tracking-[0.06em] text-[var(--color-brand-accent)] uppercase">
                    {accountBalance.currency.code}
                  </span>
                </span>
                <p className="mt-2 text-[12px] leading-[var(--leading-snug)] text-[var(--color-text-sidebar)]">
                  Cash collected from customers held on the driver account — not driver earnings.
                </p>
              </div>
            </div>
          ) : (
            <Card accent="finance" className="p-4 sm:p-5">
              <CardHeader title="Cash Held By This Driver" icon={Wallet} accent="finance" />
              <p className="ui-inset px-3 py-2.5 text-[13px] text-[var(--color-text-muted)]">
                No driver account on file.
              </p>
            </Card>
          )}
        </div>
        {driver.defaultDeliveryEarning ? (
          <Card accent="finance" className="p-4 sm:p-5">
            <CardHeader title="Default delivery earning" icon={Banknote} accent="finance" />
            <p className="mt-2 text-[20px] font-bold tabular-nums">
              {formatMoney(driver.defaultDeliveryEarning, accountBalance?.currency.code ?? 'USD')}
            </p>
            <p className="mt-1 text-[12px] text-[var(--color-text-muted)]">
              Company cost posted as a DRIVER_COST expense when a delivery is marked delivered. This is not customer cash.
            </p>
          </Card>
        ) : null}
      </section>

      <EditDriverDrawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        driver={driver}
        submitting={updateDriver.isPending}
        onSubmit={async (payload) => {
          try {
            await updateDriver.mutateAsync(payload)
            showToast('Driver updated.', 'success')
            setEditOpen(false)
          } catch (error) {
            showToast(apiErrorMessage(error, 'Failed to update driver.'), 'error')
            throw error
          }
        }}
      />
    </div>
  )
}
