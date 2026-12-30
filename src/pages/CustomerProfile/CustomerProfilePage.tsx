import { OrderFactsCells, OrderFactsHead } from '../../components/customers/MoneyCells'
import { CustomerMoneyStrip } from '../../components/customers/CustomerMoneyStrip'
import {
  Activity,
  ArrowLeft,
  Banknote,
  Archive,
  ArchiveRestore,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  Trash2,
  Receipt,
  Store,
  Truck,
  UserRound,
  Wallet,
  Weight,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useOpenEditFromNavigation } from '../../lib/useOpenEditFromNavigation'
import { useAuth } from '../../app/providers/AuthProvider'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useGoBack } from '../../hooks/useGoBack'
import { useApp } from '../../app/providers/AppProvider'
import { ApiError, apiErrorMessage } from '../../api/client'
import type { CustomerStatus, PaymentRule } from '../../api/types'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { Button } from '../../components/ui/Button'
import { Card, CardHeader, SectionHeading } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { InvoicesPanel } from './InvoicesPanel'
import { EmptyState } from '../../components/ui/EmptyState'
import { IconChip } from '../../components/ui/IconChip'
import { Modal } from '../../components/ui/Modal'
import { Money } from '../../components/ui/Money'
import { MethodChip } from '../../components/ui/ShipmentVisuals'
import { DetailsSkeleton } from '../../components/ui/Skeleton'
import { StatCard } from '../../components/ui/StatCard'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { customersApi } from '../../api/customers'
import { documentsApi } from '../../api/documents'
import { useCustomer, useDeleteCustomer, useUpdateCustomer } from '../../hooks/queries/useCustomers'
import { useRecordPayment } from '../../hooks/queries/useFinance'
import { useAreas } from '../../hooks/queries/useMasterData'
import { cardAccentVars, type AccentFamily } from '../../lib/accents'
import { cn } from '../../lib/cn'
import {
  apiCustomerStatusMap,
  apiDeliveryStatusMap,
  apiPaymentStatusMap,
  apiShipmentStatusMap,
  mapApiStatus,
  mapMethodLabel,
} from '../../lib/apiStatusMaps'
import {
  compareDecimalStrings,
  formatDate,
  formatDateTime,
  formatMoney,
  formatWeightKg,
  isPositiveDecimal,
} from '../../lib/formatters'
import { DetailCard } from '../../components/forms/SelectedEntityPreview'
import { goodsArrangementLabel, paymentRuleLabel, paymentTermsLabel } from '../Customers/customerFormTypes'
import { EditCustomerDrawer } from './EditCustomerDrawer'
import { RecordPaymentModal } from '../Accounts/RecordPaymentModal'
import { useQuickIntent } from '../../lib/useQuickIntent'
import { useUrlParam } from '../../hooks/useUrlState'
import { useCustomerOrdersList } from '../../hooks/queries/useCustomerOrders'
import { customerAttention, type CustomerAttentionAction } from '../../lib/customerAttention'
import { CustomerOrderStatusBadge } from '../CustomerOrders/CustomerOrderStatusBadge'
import { NewCustomerOrderDrawer } from '../CustomerOrders/NewCustomerOrderDrawer'
import { ReceivingDetailDrawer } from '../TurkeyReceiving/ReceivingDetailDrawer'
import { ReceiveGoodsDrawer } from '../TurkeyReceiving/ReceiveGoodsDrawer'
import { CustomerReturnsCreditsPanel } from './CustomerReturnsCreditsPanel'
import { PortalAccountPanel } from './PortalAccountPanel'
import { CustomerTimeline } from './CustomerTimeline'
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../../hooks/queries/keys'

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
  highlightPositive,
}: {
  label: string
  items: Array<{ code: string; amount: string }>
  icon: LucideIcon
  accent: AccentFamily
  highlightPositive?: boolean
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
                polarity={
                  highlightPositive && compareDecimalStrings(item.amount, '0') > 0
                    ? 'negative'
                    : 'none'
                }
                className="min-w-0"
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** Single navy feature surface on the page — the customer's live balance. */
function BalanceFeatureCard({
  items,
}: {
  items: Array<{ code: string; amount: string }>
}) {
  const stacked = items.length > 1
  return (
    <div className="group ui-card-dark flex flex-col justify-between gap-3 p-4 sm:p-[1.125rem]">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className="inline-flex size-[26px] shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-white/10 text-[var(--color-brand-accent)] ring-1 ring-white/15 ring-inset transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:scale-110 motion-reduce:transform-none"
          aria-hidden
        >
          <Banknote className="size-3.5" strokeWidth={2.25} />
        </span>
        <p className="metric-label truncate text-[var(--color-brand-accent)]">Current Balance</p>
      </div>
      {items.length === 0 ? (
        <p className="text-[1.5rem] leading-none font-bold tabular-nums tracking-[-0.03em] text-[var(--color-text-inverse)]">
          —
        </p>
      ) : (
        <div className="flex min-w-0 flex-col gap-1.5">
          {items.map((item) => {
            const outstanding = compareDecimalStrings(item.amount, '0') > 0
            return (
              <span key={item.code} className="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap">
                <span
                  className={cn(
                    'truncate leading-none font-bold tabular-nums tracking-[-0.03em]',
                    stacked ? 'text-[1.25rem]' : 'text-[1.5rem]',
                    outstanding
                      ? 'text-[var(--color-danger-bg)]'
                      : 'text-[var(--color-text-inverse)]',
                  )}
                >
                  {amountOnly(item.amount, item.code)}
                </span>
                <span className="inline-flex h-4 shrink-0 items-center rounded-[var(--radius-xs)] bg-white/10 px-[5px] text-[9.5px] font-bold tracking-[0.06em] text-[var(--color-brand-accent)] uppercase">
                  {item.code}
                </span>
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Shared framing for the "not found" / failed states. */
function ProfileFallback({ message }: { message: string }) {
  return (
    <div className="page-container">
      <Card accent="ops" accentEdge className="overflow-hidden">
        <EmptyState
          accent="ops"
          icon={UserRound}
          title={message}
          message="Pick a customer from the list to open their profile."
          action={
            <Link
              to="/customers"
              className="group inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-1.5 py-1 text-[13px] font-semibold text-[var(--color-brand-link)] hover:bg-[var(--color-info-bg)]"
            >
              <ArrowLeft className="size-4 transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:-translate-x-1 motion-reduce:transform-none" />
              Back to Customers
            </Link>
          }
        />
      </Card>
    </div>
  )
}

function getPrimaryAccountBalance(
  accountId: string | undefined,
  accountSummaries: Array<{ accountId: string; currency: { code: string }; balance: string }>,
  balancesByCurrency: Array<{ code: string; balance: string }>,
): { balance: string; code: string } {
  if (accountId) {
    const primary = accountSummaries.find((a) => a.accountId === accountId)
    if (primary) {
      return { balance: primary.balance, code: primary.currency.code }
    }
  }

  if (balancesByCurrency.length > 0) {
    return { balance: balancesByCurrency[0].balance, code: balancesByCurrency[0].code }
  }

  return { balance: '0', code: 'USD' }
}

export function CustomerProfilePage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const back = useGoBack('/customers', 'Back to Customers')
  const { showToast } = useApp()
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteBlockers, setDeleteBlockers] = useState<string[]>([])
  // Customer Workspace: the tab is in the URL (/customers/:id?tab=orders), so any page can open the right part.
  type ProfileTab = 'overview' | 'orders' | 'receivings' | 'shipments' | 'deliveries' | 'ledger' | 'invoices' | 'returns' | 'timeline' | 'activity'
  const [tabParam, setTabParam] = useUrlParam('tab')
  const profileTab = (tabParam || 'overview') as ProfileTab
  const setProfileTab = (t: ProfileTab) => setTabParam(t === 'overview' ? null : t)
  const [newOrderOpen, setNewOrderOpen] = useState(false)
  const [openReceivingId, setOpenReceivingId] = useState<string | null>(null)
  const [receiveOpen, setReceiveOpen] = useState(false)
  const queryClient = useQueryClient()
  // Customer 360: after any change made in a drawer, refresh the customer and everything shown under it.
  const refreshCustomer = useCallback(() => { if (id) void queryClient.invalidateQueries({ queryKey: queryKeys.customers.detail(id) }) }, [id, queryClient])
  const [actionsOpen, setActionsOpen] = useState(false)
  useOpenEditFromNavigation(useCallback(() => setEditOpen(true), []))
  const { canViewFinancialSensitive, can } = useAuth()
  const deleteCustomer = useDeleteCustomer()

  const customerQuery = useCustomer(id)
  const ordersQuery = useCustomerOrdersList({ customerId: id, pageSize: 50 }, { enabled: Boolean(id) && can('orders:read') })
  const orders = ordersQuery.data?.data ?? []
  const { data: areas = [] } = useAreas()
  const updateCustomer = useUpdateCustomer(id ?? '')
  const recordPayment = useRecordPayment()
  const customer = customerQuery.data
  // "Customer pays us" from the quick actions opens the payment form straight away.
  useQuickIntent('pay', () => setPaymentOpen(true), Boolean(customer?.account?.id))

  if (customerQuery.isLoading && !customer) {
    return <DetailsSkeleton />
  }

  if (customerQuery.isError) {
    const error = customerQuery.error
    if (error instanceof ApiError && error.status === 404) {
      return <ProfileFallback message="Customer not found." />
    }

    return <ProfileFallback message={apiErrorMessage(error, 'Failed to load customer.')} />
  }

  if (!customer) {
    return <ProfileFallback message="Customer not found." />
  }

  const status = mapApiStatus(apiCustomerStatusMap, customer.status)
  const summary = customer.summary ?? {
    activeShipments: 0,
    totalWeightKg: '0.000',
    shippingDueByCurrency: [],
    collectedByCurrency: [],
    balancesByCurrency: [],
  }
  const accountSummaries = customer.accountSummaries ?? []
  const balancesByCurrency = customer.balancesByCurrency ?? []
  const shipments = customer.shipments ?? []
  const deliveries = customer.deliveries ?? []
  const ledgerEntries = customer.ledgerEntries ?? []
  const merchantsUsed = customer.merchantsUsed ?? []
  const collections = customer.collections ?? []
  const activity = customer.activity ?? []
  const attention = customerAttention({
    customerId: customer.id,
    status: customer.status,
    creditLimit: customer.creditLimit,
    balances: (balancesByCurrency as Array<{ balance?: string; currency?: { code: string }; code?: string }>).map((b) => ({ code: b.currency?.code ?? b.code ?? '', balance: String(b.balance ?? '0') })),
    receivings: customer.receivings ?? [],
    pendingReceivings: customer.pendingReceivings ?? [],
    deliveries,
    orders: orders.map((o) => ({ id: o.id, orderNumber: o.orderNumber, status: o.status, merchantOrderCount: o.merchantOrders.length })),
  }, can)
  const runAttention = (a: CustomerAttentionAction) => {
    if (a.kind === 'open-receiving') setOpenReceivingId(a.receivingId)
    else if (a.kind === 'create-shipment') navigate('/shipments/new', { state: { receivingId: a.receivingId, customerId: customer.id } })
    else if (a.kind === 'tab') setProfileTab(a.tab as ProfileTab)
    else navigate(a.to)
  }
  const { balance: primaryBalance, code: primaryCurrencyCode } = getPrimaryAccountBalance(
    customer.account?.id,
    accountSummaries,
    balancesByCurrency,
  )
  const handlePayment = async (data: {
    amount: string
    method: string
    notes: string
    cashboxAccountId?: string
    appliesTo?: 'SHIPPING' | 'GOODS'
    allowCredit?: boolean
    transferFee?: string
    feeBorneBy?: 'CUSTOMER' | 'COMPANY'
    addFeePercent?: number
  }) => {
    if (!customer.account?.id) {
      showToast('This customer has no money account yet.', 'error')
      return
    }
    const owedWithFee = data.feeBorneBy === 'CUSTOMER' && data.transferFee ? (Number(primaryBalance) + Number(data.transferFee)).toFixed(2) : primaryBalance
    if (compareDecimalStrings(data.amount, owedWithFee) > 0 && !data.allowCredit) {
      showToast('Amount is more than the amount left to pay.', 'error')
      return
    }
    try {
      const saved = await recordPayment.mutateAsync({
        accountId: customer.account.id,
        amount: data.amount,
        paymentMethod: data.method,
        notes: data.notes || undefined,
        cashboxAccountId: data.cashboxAccountId,
        appliesTo: data.appliesTo,
        allowCredit: data.allowCredit,
        transferFee: data.transferFee,
        feeBorneBy: data.feeBorneBy,
        addFeePercent: data.addFeePercent,
      })
      showToast(`Payment of ${formatMoney(data.amount, primaryCurrencyCode)} recorded.`, 'success', [{ label: 'Receipt', onClick: () => { void documentsApi.paymentReceiptPdf(saved.id, true).catch((e) => showToast(apiErrorMessage(e, 'The receipt could not be opened.'), 'error')) } }])
      setPaymentOpen(false)
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to record payment.'), 'error')
      throw error
    }
  }

  const handleEditCustomer = async (input: {
    name: string
    phone: string
    address?: string
    areaId?: string
    paymentTerms?: string
    goodsPaymentArrangement?: 'FULL_PAYMENT' | 'DEPOSIT_PARTIAL' | 'CREDIT_DEBT'
    airShippingRatePerKg?: string | null
    seaShippingRatePerKg?: string | null
    landShippingRatePerKg?: string | null
    notes?: string
    status: CustomerStatus
    statusReason: string | null
    paymentRule: PaymentRule
    creditLimit: string | null
  }) => {
    try {
      await updateCustomer.mutateAsync(input)
      showToast('Customer updated successfully.', 'success')
      setEditOpen(false)
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to update customer.'), 'error')
      throw error
    }
  }

  const shippingDueItems = (summary.shippingDueByCurrency ?? []).map((item) => ({
    code: item.code,
    amount: item.amount,
  }))
  const collectedItems = (summary.collectedByCurrency ?? []).map((item) => ({
    code: item.code,
    amount: item.amount,
  }))
  const balanceItems = (summary.balancesByCurrency ?? []).map((item) => ({
    code: item.code,
    amount: item.balance,
  }))

  return (
    <div className="page-container flex flex-col gap-5">
      <button
        type="button"
        onClick={back.go}
        className="group flex w-fit items-center gap-1 text-[13px] font-medium text-[var(--color-brand-link)] hover:underline"
      >
        <ArrowLeft className="size-4 transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:-translate-x-1 motion-reduce:transform-none" />
        {back.label}
      </button>

      {/* Identity ------------------------------------------------------- */}
      <Card accent="ops" accentEdge className="group p-4 sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex min-w-0 items-start gap-3.5 sm:gap-4">
            <IconChip icon={UserRound} family="ops" size="xl" motion="lift" strokeWidth={1.9} />
            <div className="min-w-0">
              <p className="section-eyebrow" style={cardAccentVars('ops')}>
                {customer.code}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                <h2 className="min-w-0 truncate text-[20px] leading-[var(--leading-tight)] font-bold tracking-[var(--type-tracking-tight)] text-[var(--color-text-primary)] sm:text-[22px]">
                  {customer.name}
                </h2>
                <StatusBadge label={status.label} variant={status.variant} animateChange />
              </div>
              <p className="mt-1 text-[13px] text-[var(--color-text-secondary)]">
                {customer.phone}
                {customer.area?.name ? ` · ${customer.area.name}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 xl:shrink-0 xl:justify-end">
            {can('customers:write') ? (
              <ActionMenu
                open={actionsOpen}
                onClose={() => setActionsOpen(false)}
                trigger={
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<MoreHorizontal className="size-4" />}
                    onClick={() => setActionsOpen((v) => !v)}
                  >
                    Actions
                  </Button>
                }
                items={[
                  { label: 'Edit', icon: Pencil, onClick: () => setEditOpen(true) },
                  ...(customer.status !== 'INACTIVE'
                    ? [{ label: 'Archive', icon: Archive, onClick: () => setArchiveOpen(true) }]
                    : [{ label: 'Restore', icon: ArchiveRestore, onClick: () => setRestoreOpen(true) }]),
                  {
                    label: 'Delete',
                    icon: Trash2,
                    destructive: true,
                    separatorBefore: true,
                    onClick: async () => {
                      const elig = await customersApi.deleteEligibility(id!)
                      setDeleteBlockers(elig.canHardDelete ? [] : elig.blockers)
                      setDeleteOpen(true)
                    },
                  },
                ]}
              />
            ) : null}
            {can('orders:write') ? (
              <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setNewOrderOpen(true)}>
                New Order
              </Button>
            ) : null}
            {can('receiving:write') ? (
              <Button size="sm" variant={can('orders:write') ? 'secondary' : undefined} icon={<Plus className="size-4" />} onClick={() => setReceiveOpen(true)}>
                New Receiving
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => navigate('/shipments/new', { state: { customerId: id } })}>
              New Shipment
            </Button>
            {canViewFinancialSensitive && customer.account?.id ? (
              <Button size="sm" variant="secondary" icon={<Wallet className="size-4" />} onClick={() => setPaymentOpen(true)}>
                Customer Pays Us
              </Button>
            ) : null}
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-3 border-t border-[var(--color-border-soft)] pt-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ['Customer code', customer.code],
            ['Phone', customer.phone],
            ['Area', customer.area?.name ?? '—'],
            ['Address', customer.address ?? '—'],
            ['How they pay', paymentRuleLabel(customer.paymentRule)],
            ['Most they may owe us', customer.creditLimit ? formatMoney(customer.creditLimit, primaryCurrencyCode) : 'No limit'],
            ['Payment terms (old note)', paymentTermsLabel(customer.paymentTerms)],
            ['Goods arrangement', goodsArrangementLabel(customer.goodsPaymentArrangement)],
            ['Air rate / kg', customer.airShippingRatePerKg ?? 'Default rule'],
            ['Sea rate / kg', customer.seaShippingRatePerKg ?? 'Default rule'],
            ['Land rate / kg', customer.landShippingRatePerKg ?? 'Default rule'],
            ['Notes', customer.notes ?? '—'],
            ['Created', formatDateTime(customer.createdAt)],
          ].map(([label, value]) => (
            <div key={label} className="text-[13px]">
              <dt className="text-[var(--color-text-muted)]">{label}</dt>
              <dd className="mt-0.5 font-semibold text-[var(--color-text-primary)]">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {/* Customer Workspace: what needs doing for this customer, with the action in place when the person may do it. */}
      {attention.length > 0 ? (
        <ul className="flex flex-col gap-1.5" aria-label="Needs attention">
          {attention.map((a) => (
            <li
              key={a.id}
              className={cn(
                'flex items-start justify-between gap-3 rounded-[var(--radius-md)] px-3 py-2 text-[12.5px]',
                a.tone === 'problem' && 'bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]',
                a.tone === 'warning' && 'bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]',
                a.tone === 'info' && 'bg-[var(--color-info-bg)] text-[var(--color-info-text)]',
              )}
            >
              <span>{a.text}</span>
              {a.action ? (
                <button type="button" className="shrink-0 font-semibold underline" onClick={() => runAttention(a.action!)}>{a.action.label}</button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['overview', 'Overview'],
            ['orders', `Orders${orders.length ? ` (${orders.length})` : ''}`],
            ['receivings', 'Goods Received'],
            ['shipments', 'Shipments'],
            ['deliveries', 'Deliveries'],
            ['ledger', 'Payments'],
            ['invoices', 'Invoices'],
            ['returns', 'Returns & credits'],
            ['timeline', 'Timeline'],
            ['activity', 'Activity'],
          ] as const
        )
          .filter(([key]) => (key !== 'invoices' || can('invoices:read')) && (key !== 'orders' || can('orders:read')))
          .map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setProfileTab(key)}
            className={cn(
              'rounded-[var(--radius-md)] px-3 py-1.5 text-[13px] font-semibold',
              profileTab === key
                ? 'bg-[var(--color-action)] text-[var(--color-text-inverse)]'
                : 'border border-[var(--color-border)] text-[var(--color-text-secondary)]',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {profileTab === 'overview' || profileTab === 'orders' ? <CustomerMoneyStrip customerId={customer.id} title="Money of this customer" /> : null}

      {profileTab === 'orders' ? (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <SectionHeading label="Orders" accent="ops" />
            {can('orders:write') ? (
              <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setNewOrderOpen(true)}>New Order</Button>
            ) : null}
          </div>
          {orders.length === 0 ? (
            <DetailCard>
              <EmptyState title="No orders yet" message="Record an order before the goods reach Turkey, then follow it to delivery in its workspace." />
            </DetailCard>
          ) : (
            <DetailCard>
              <DataTable>
                <table className="ui-table min-w-[1000px]">
                  <thead>
                    <tr><th>Order</th><th>Description</th><th>Merchants</th><OrderFactsHead customer={false} /><th>Status</th><th>Payment</th><th>Opened</th></tr>
                  </thead>
                  <tbody>
                    {orders.map((o) => {
                      return (
                        <tr key={o.id} className="is-clickable" onClick={() => navigate(`/customer-orders/${o.id}/workspace`)}>
                          <td className="cell-primary"><Link to={`/customer-orders/${o.id}/workspace`} className="text-[var(--color-brand-link)] hover:underline" onClick={(e) => e.stopPropagation()}>{o.orderNumber}</Link></td>
                          <td className="max-w-[260px] truncate">{o.description}</td>
                          <td>{o.merchantOrders.length}</td>
                          <OrderFactsCells order={o} customer={false} />
                          <td><CustomerOrderStatusBadge status={o.status} /></td>
                          <td>{(o.payment?.paymentStatus ?? o.paymentStatus).toLowerCase()}</td>
                          <td>{formatDate(o.createdAt)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </DataTable>
            </DetailCard>
          )}
        </section>
      ) : null}

      {/* Key metrics ---------------------------------------------------- */}
      {canViewFinancialSensitive && profileTab === 'overview' ? (
      <section>
        <SectionHeading label="Money Overview" accent="ops" />
        <div className="stagger-in grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3 2xl:grid-cols-5">
          <StatCard
            label="Active Shipments"
            value={String(summary.activeShipments)}
            icon={Package}
            accent="ops"
          />
          <StatCard
            label="Total Weight"
            value={`${formatWeightKg(summary.totalWeightKg)} KG`}
            icon={Weight}
            accent="ops"
          />
          <CurrencyMetricCard
            label="Shipping Due"
            items={shippingDueItems}
            icon={Receipt}
            accent="finance"
          />
          <CurrencyMetricCard
            label="Total Collected"
            items={collectedItems}
            icon={Wallet}
            accent="finance"
          />
          <BalanceFeatureCard items={balanceItems} />
        </div>
        {(customer.unusedCredit ?? []).some((c) => Number(c.amount) > 0) ? (
          <p className="mt-3 rounded-[var(--radius-md)] bg-[var(--color-success-bg)] px-3 py-2 text-[13px] text-[var(--color-success-text)]">
            Credit available on the account (deposits, overpayments, credit notes or refunds not used yet):{' '}
            <span className="font-semibold tabular-nums">{(customer.unusedCredit ?? []).filter((c) => Number(c.amount) > 0).map((c) => formatMoney(c.amount, customer.accountSummaries?.find((a) => a.currency.id === c.currencyId)?.currency.code ?? primaryCurrencyCode)).join(' · ')}</span>
            . It pays the customer's next charges automatically.
          </p>
        ) : null}
      </section>
      ) : null}

      {/* Profile + shipment history ------------------------------------ */}
      {(profileTab === 'overview' || profileTab === 'shipments' || profileTab === 'receivings') ? (
      <section>
        <SectionHeading label={profileTab === 'receivings' ? 'Goods Received' : profileTab === 'shipments' ? 'Shipments' : 'Profile & History'} accent="ops" />
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          {(profileTab === 'overview' || profileTab === 'receivings') && (customer.receivings?.length ?? 0) > 0 ? (
          <Card accent="ops" className={cn('overflow-hidden', profileTab === 'overview' ? 'xl:col-span-2' : 'xl:col-span-3')}>
            <CardHeader bordered title="Goods Received" icon={Store} accent="ops" />
            <DataTable>
              <table className="ui-table min-w-[720px]">
                <thead>
                  <tr>
                    <th>Receiving #</th>
                    <th>Date</th>
                    <th>Merchant</th>
                    <th>Goods</th>
                    <th className="col-numeric">Weight</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(customer.receivings ?? []).map((r) => (
                    <tr key={r.id}>
                      <td className="cell-primary">
                        {can('receiving:read') ? (
                          <button type="button" onClick={() => setOpenReceivingId(r.id)} className="text-[var(--color-brand-link)] hover:underline">
                            {r.receivingNumber}
                          </button>
                        ) : r.receivingNumber}
                        {r.sharedCarton ? <span className="ml-2 rounded-full bg-[var(--color-info-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-info-text)]">Shared carton</span> : null}
                      </td>
                      <td>{formatDate(r.receivedAt)}</td>
                      <td>{r.merchant?.name ?? '—'}</td>
                      <td>{r.goodsType?.name ?? '—'}</td>
                      <td className="col-numeric">{formatWeightKg(r.weightKg)} KG</td>
                      <td>{r.status.replace(/_/g, ' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTable>
          </Card>
          ) : null}

          {(profileTab === 'overview' || profileTab === 'shipments') ? (
          <Card accent="ops" className={cn('overflow-hidden', profileTab === 'overview' ? 'xl:col-span-2' : 'xl:col-span-3')}>
            <CardHeader
              bordered
              title="Shipment History"
              subtitle={`${shipments.length} shipment${shipments.length !== 1 ? 's' : ''} on record`}
              icon={Package}
              accent="ops"
            />
            {shipments.length === 0 ? (
              <EmptyState
                accent="ops"
                icon={Package}
                title="No shipments found"
                message="Create a shipment to start tracking activity."
              />
            ) : (
              <DataTable>
                <table className="ui-table min-w-[920px]" style={cardAccentVars('ops')}>
                  <thead>
                    <tr>
                      <th className="text-left">Shipment #</th>
                      <th className="text-left">Method</th>
                      <th className="text-left">Goods</th>
                      <th className="col-numeric">Weight</th>
                      <th className="text-left">Load</th>
                      <th className="text-left">Status</th>
                      <th className="col-numeric">Shipping Charge</th>
                      <th className="text-left">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shipments.map((s) => {
                      const st = mapApiStatus(apiShipmentStatusMap, s.status)
                      const currencyCode = s.shippingCurrency?.code ?? 'USD'
                      return (
                        <tr key={s.id}>
                          <td>
                            <Link to={`/shipments/${s.id}`} className="cell-primary text-[var(--color-brand-link)] hover:underline">
                              {s.shipmentNumber}
                            </Link>
                          </td>
                          <td>
                            <MethodChip method={mapMethodLabel(s.method)} />
                          </td>
                          <td className="text-[var(--color-text-secondary)]">
                            {s.goodsType?.name ?? '—'}
                          </td>
                          <td className="col-numeric text-[var(--color-text-secondary)]">
                            {formatWeightKg(s.weightKg)} KG
                          </td>
                          <td className="text-[var(--color-text-secondary)]">
                            {s.load ? (
                              can('loads:read') ? <Link to={`/loads/${s.load.id}`} className="text-[var(--color-brand-link)] hover:underline">{s.load.loadNumber}</Link> : s.load.loadNumber
                            ) : '—'}
                          </td>
                          <td>
                            <StatusBadge label={st.label} variant={st.variant} />
                          </td>
                          <td className="col-numeric">
                            <Money
                              value={amountOnly(s.finalShippingCharge, currencyCode)}
                              currency={currencyCode}
                              size="md"
                            />
                          </td>
                          <td className="cell-secondary whitespace-nowrap">
                            {formatDate(s.receivedAt)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </DataTable>
            )}
          </Card>
          ) : null}
        </div>
      </section>
      ) : null}

      {/* Financial + delivery ledgers ---------------------------------- */}
      {(profileTab === 'overview' || profileTab === 'deliveries') && deliveries.length > 0 ? (
      <section>
        <SectionHeading label="Deliveries" accent="delivery" />
        <DetailCard>
          <DataTable>
            <table className="ui-table min-w-[720px]">
              <thead>
                <tr>
                  <th>Shipment</th>
                  <th>Driver</th>
                  <th>Status</th>
                  <th>Left at door</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((d) => (
                  <tr key={d.id} className="transition-colors duration-200 hover:bg-[var(--color-surface-muted)]">
                    <td>
                      {d.shipment?.shipmentNumber ? (
                        <Link to={`/deliveries?q=${encodeURIComponent(d.shipment.shipmentNumber)}`} className="text-[var(--color-brand-link)] hover:underline">
                          {d.shipment.shipmentNumber}
                        </Link>
                      ) : '—'}
                    </td>
                    <td>{d.driver?.name ?? '—'}</td>
                    <td>{d.deliveryStatus.replace(/_/g, ' ')}</td>
                    <td>
                      {d.remainingAtDoor ?? d.remaining}
                      {d.officeCredit && Number(d.officeCredit) > 0 ? (
                        <span className="block text-[11px] text-[var(--color-text-muted)]">{d.officeCredit} paid at office</span>
                      ) : null}
                      {d.depositCredit && Number(d.depositCredit) > 0 ? (
                        <span className="block text-[11px] text-[var(--color-text-muted)]">{d.depositCredit} from deposit</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTable>
        </DetailCard>
      </section>
      ) : null}

      {(profileTab === 'overview' || profileTab === 'ledger') && canViewFinancialSensitive ? (
      <section>
        <SectionHeading label="Payments & Deliveries" accent="finance" />
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <Card accent="finance" className="overflow-hidden">
            <CardHeader
              bordered
              title={profileTab === 'ledger' ? 'Statement' : 'Payment History'}
              icon={Receipt}
              accent="finance"
              action={ledgerEntries.length > 0 ? (
                <Button size="sm" variant="secondary" onClick={() => {
                  documentsApi.customerStatementPdf(customer.id, {}, true)
                    .catch((err: unknown) => showToast(apiErrorMessage(err, 'Could not open the statement.'), 'error'))
                }}>Statement PDF</Button>
              ) : undefined}
            />
            {ledgerEntries.length === 0 ? (
              <EmptyState
                accent="finance"
                icon={Receipt}
                title="No payments or charges yet"
                message="Charges and payments will appear here."
              />
            ) : (
              <DataTable>
                <table className="ui-table min-w-[820px]" style={cardAccentVars('finance')}>
                  <thead>
                    <tr>
                      <th className="text-left">Date</th>
                      <th className="text-left">Reference</th>
                      <th className="text-left">Type</th>
                      <th className="text-left">Description</th>
                      <th className="col-numeric">Charged</th>
                      <th className="col-numeric">Paid</th>
                      <th className="col-numeric">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* Overview shows the latest entries; the Ledger tab is the full statement, newest first. */}
                    {(profileTab === 'ledger' ? ledgerEntries : ledgerEntries.slice(0, 8)).map((entry) => {
                      const currencyCode = entry.currency?.code ?? 'USD'
                      return (
                        <tr key={entry.id}>
                          <td className="cell-secondary whitespace-nowrap">
                            {formatDate(entry.occurredAt)}
                          </td>
                          <td>
                            <span className="cell-primary">
                              {entry.reference ?? entry.entryNumber}
                            </span>
                          </td>
                          <td className="cell-secondary capitalize">
                            {entry.type.replace(/_/g, ' ')}
                          </td>
                          <td className="text-[var(--color-text-secondary)]">
                            {entry.description}
                          </td>
                          <td className="col-numeric text-[var(--color-text-secondary)]">
                            {isPositiveDecimal(entry.debit) ? (
                              <Money
                                value={amountOnly(entry.debit, currencyCode)}
                                currency={currencyCode}
                                size="sm"
                              />
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="col-numeric text-[var(--color-text-secondary)]">
                            {isPositiveDecimal(entry.credit) ? (
                              <Money
                                value={amountOnly(entry.credit, currencyCode)}
                                currency={currencyCode}
                                size="sm"
                                polarity="positive"
                              />
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="col-numeric">
                            <Money
                              value={amountOnly(entry.runningBalance, currencyCode)}
                              currency={currencyCode}
                              size="md"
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

          <Card accent="delivery" className="overflow-hidden">
            <CardHeader bordered title="Delivery Information" icon={Truck} accent="delivery" />
            {deliveries.length === 0 ? (
              <EmptyState
                accent="delivery"
                icon={Truck}
                title="No deliveries yet"
                message="Deliveries are created after load arrival in Lebanon."
              />
            ) : (
              <DataTable>
                <table className="ui-table min-w-[720px]" style={cardAccentVars('delivery')}>
                  <thead>
                    <tr>
                      <th className="text-left">Shipment</th>
                      <th className="text-left">Driver</th>
                      <th className="text-left">Delivery</th>
                      <th className="text-left">Payment</th>
                      <th className="col-numeric">Due</th>
                      <th className="col-numeric">Collected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deliveries.slice(0, 6).map((d) => {
                      const ds = mapApiStatus(apiDeliveryStatusMap, d.deliveryStatus)
                      const ps = mapApiStatus(apiPaymentStatusMap, d.paymentStatus)
                      const currencyCode = d.currency.code
                      return (
                        <tr key={d.id}>
                          <td>
                            <span className="cell-primary">
                              {d.shipment?.shipmentNumber ?? '—'}
                            </span>
                          </td>
                          <td className="text-[var(--color-text-secondary)]">
                            {d.driver?.name ?? 'Unassigned'}
                          </td>
                          <td>
                            <StatusBadge label={ds.label} variant={ds.variant} />
                          </td>
                          <td>
                            <StatusBadge label={ps.label} variant={ps.variant} />
                          </td>
                          <td className="col-numeric">
                            <Money
                              value={amountOnly(d.remaining, currencyCode)}
                              currency={currencyCode}
                              size="md"
                            />
                          </td>
                          <td className="col-numeric">
                            <Money
                              value={amountOnly(d.amountCollected, currencyCode)}
                              currency={currencyCode}
                              size="md"
                              polarity="positive"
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
        </div>
      </section>
      ) : null}

      {/* Relationships + activity -------------------------------------- */}
      {profileTab === 'invoices' && can('invoices:read') && id ? <InvoicesPanel customerId={id} /> : null}
      {profileTab === 'returns' && id ? <CustomerReturnsCreditsPanel customerId={id} onOpenReceiving={setOpenReceivingId} /> : null}
      {profileTab === 'timeline' && id ? <CustomerTimeline customerId={id} onOpenReceiving={setOpenReceivingId} onOpenInvoices={() => setProfileTab('invoices')} /> : null}

      {profileTab === 'overview' && id && customer ? <PortalAccountPanel customerId={id} phone={customer.phone} /> : null}

      {(profileTab === 'overview' || profileTab === 'activity') ? (
      <section>
        <SectionHeading label="Other Details" accent="system" />
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <Card accent="ops" className="p-4 sm:p-5">
            <CardHeader
              title="Merchants Used"
              subtitle={
                merchantsUsed.length > 0
                  ? `${merchantsUsed.length} linked`
                  : undefined
              }
              icon={Store}
              accent="ops"
            />
            {merchantsUsed.length === 0 ? (
              <div className="ui-inset px-4 py-6 text-center">
                <p className="text-[13px] text-[var(--color-text-muted)]">
                  No merchants linked from shipments yet.
                </p>
              </div>
            ) : (
              <ul className="flex flex-col gap-2">
                {merchantsUsed.map((m) => (
                  <li
                    key={m.id}
                    className={cn(
                      'group/row ui-inset flex items-center justify-between gap-3 px-3 py-2.5 text-[13px]',
                      'transition-[border-color,box-shadow,transform] duration-[var(--motion-fast)] ease-[var(--ease-hover)]',
                      'hover:-translate-y-px hover:border-[var(--accent-ops-border)] hover:shadow-[var(--shadow-sm)]',
                      'motion-reduce:hover:transform-none',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <IconChip icon={Store} family="ops" size="sm" motion="none" />
                      <span className="truncate font-semibold text-[var(--color-text-primary)]">
                        {m.name}
                      </span>
                    </span>
                    <span className="shrink-0 font-medium tabular-nums text-[var(--color-text-muted)]">
                      {m.code}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card accent="system" className="p-4 sm:p-5">
            <CardHeader title="Activity / Notes" icon={Activity} accent="system" />
            <div className="flex flex-col gap-2.5 text-[13px] text-[var(--color-text-secondary)]">
              <div className="group/row ui-inset flex items-center gap-2.5 px-3 py-2.5 transition-[border-color,box-shadow] duration-[var(--motion-fast)] ease-[var(--ease-hover)] hover:border-[var(--accent-finance-border)] hover:shadow-[var(--shadow-sm)]">
                <IconChip icon={Wallet} family="finance" size="sm" motion="none" />
                <p className="font-semibold text-[var(--color-text-primary)]">
                  {collections.length} collection{collections.length === 1 ? '' : 's'} recorded
                </p>
              </div>
              {customer.notes && (
                <p className="ui-inset px-3 py-2.5 leading-[var(--leading-snug)] text-[var(--color-text-primary)]">
                  {customer.notes}
                </p>
              )}
              {activity.length === 0 && !customer.notes ? (
                <p className="px-3 py-2 text-[var(--color-text-muted)]">No activity recorded yet.</p>
              ) : (
                <ul className="ui-inset flex flex-col px-3 py-1.5">
                  {activity.map((a, i) => (
                    <li key={a.id} className="group/act relative flex py-2 pl-5">
                      <span
                        className="absolute top-[13px] left-[2px] size-[7px] rounded-full bg-[var(--accent-system-solid)] ring-2 ring-[var(--color-surface-inset)] transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover/act:scale-125 motion-reduce:transform-none"
                        aria-hidden
                      />
                      {i < activity.length - 1 && (
                        <span
                          className="absolute top-[22px] left-[5px] h-[calc(100%-9px)] w-px bg-[var(--color-border)]"
                          aria-hidden
                        />
                      )}
                      <p className="min-w-0 leading-[var(--leading-snug)]">
                        {formatDateTime(a.createdAt)} — {a.action.replace(/_/g, ' ')}
                        {a.user ? ` by ${a.user.name}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>
      </section>
      ) : null}

      <RecordPaymentModal
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        submitting={recordPayment.isPending}
        account={
          customer.account
            ? {
                id: customer.account.id,
                type: 'CUSTOMER',
                status: 'ACTIVE',
                partyId: customer.id,
                partyType: 'CUSTOMER',
                code: customer.code,
                name: customer.name,
                phone: customer.phone,
                debit: '0',
                credit: '0',
                balance: primaryBalance,
                balanceStatus: 'open',
                lastActivityAt: null,
                currency: customer.account.currency,
              }
            : null
        }
        onSubmit={handlePayment}
      />

      <NewCustomerOrderDrawer
        open={newOrderOpen}
        onClose={() => setNewOrderOpen(false)}
        customerId={customer.id}
        onSuccess={(orderId) => { setNewOrderOpen(false); navigate(`/customer-orders/${orderId}/workspace`) }}
      />
      <ReceivingDetailDrawer receivingId={openReceivingId} onClose={() => { setOpenReceivingId(null); refreshCustomer() }} />
      {receiveOpen && id ? (
        <ReceiveGoodsDrawer open={receiveOpen} onClose={() => setReceiveOpen(false)} onSaved={() => { setReceiveOpen(false); refreshCustomer() }} initialCustomerId={id} />
      ) : null}
      <EditCustomerDrawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        customer={customer}
        areas={areas}
        submitting={updateCustomer.isPending}
        onSubmit={handleEditCustomer}
      />

      <Modal
        open={restoreOpen}
        onClose={() => setRestoreOpen(false)}
        title="Restore customer?"
        description="Historical records will remain available. The customer will appear in active selectors again."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRestoreOpen(false)}>Cancel</Button>
            <Button
              loading={updateCustomer.isPending}
              onClick={async () => {
                try {
                  await updateCustomer.mutateAsync({ status: 'ACTIVE' })
                  showToast('Customer restored to active.', 'success')
                  setRestoreOpen(false)
                } catch (error) {
                  showToast(apiErrorMessage(error, 'Restore failed.'), 'error')
                }
              }}
            >
              Restore
            </Button>
          </>
        }
      >
        <span className="sr-only">Confirm restore</span>
      </Modal>

      <Modal
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title="Archive customer?"
        description="Historical records will remain available. The customer will no longer appear in active selectors."
        footer={
          <>
            <Button variant="secondary" onClick={() => setArchiveOpen(false)}>Cancel</Button>
            <Button
              loading={updateCustomer.isPending}
              onClick={async () => {
                try {
                  await updateCustomer.mutateAsync({ status: 'INACTIVE' })
                  showToast('Customer archived.', 'success')
                  setArchiveOpen(false)
                } catch (error) {
                  showToast(apiErrorMessage(error, 'Archive failed.'), 'error')
                }
              }}
            >
              Archive
            </Button>
          </>
        }
      >
        <span className="sr-only">Confirm archive</span>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={deleteBlockers.length ? 'Cannot delete customer' : 'Delete customer?'}
        description={
          deleteBlockers.length
            ? `This customer has ${deleteBlockers.join(', ')}. Archive instead to hide them from active lists.`
            : 'This permanently removes the customer record. Only use when there is no operational or financial history.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>Cancel</Button>
            {deleteBlockers.length ? (
              <Button onClick={() => { setDeleteOpen(false); setArchiveOpen(true) }}>Archive instead</Button>
            ) : (
              <Button
                loading={deleteCustomer.isPending}
                onClick={async () => {
                  try {
                    await deleteCustomer.mutateAsync(id!)
                    showToast('Customer deleted.', 'success')
                    navigate('/customers')
                  } catch (error) {
                    showToast(apiErrorMessage(error, 'Delete failed.'), 'error')
                  }
                }}
              >
                Delete permanently
              </Button>
            )}
          </>
        }
      >
        <span className="sr-only">Confirm delete</span>
      </Modal>
    </div>
  )
}
