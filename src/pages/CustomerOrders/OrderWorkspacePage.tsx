import { CustomerMoneyStrip } from '../../components/customers/CustomerMoneyStrip'
import { AlertTriangle, ArrowLeft, Check, CircleDot, Clock, ExternalLink, Info, PackageOpen, Truck, Wallet, ListTree } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { OrderWorkspace } from '../../api/customerOrders'
import { useAuth } from '../../app/providers/AuthProvider'
import { useApp } from '../../app/providers/AppProvider'
import { apiErrorMessage } from '../../api/client'
import { useUrlParam } from '../../hooks/useUrlState'
import { useAssignShipmentsToLoad } from '../../hooks/queries/useShipments'
import { AddToLoadModal } from '../Shipments/AddToLoadModal'
import { AssignDriverModal } from '../../components/shared/AssignDriverModal'
import { OrderDepositsList } from '../../components/orders/OrderDepositsList'
import { Button } from '../../components/ui/Button'
import { PageSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { Tabs } from '../../components/ui/Tabs'
import { useCustomerOrder, useIssueOrderInvoice, useOrderWorkspace } from '../../hooks/queries/useCustomerOrders'
import {
  apiDeliveryStatusMap,
  apiLoadStatusMap,
  apiPaymentStatusMap,
  apiReceivingStatusMap,
  apiShipmentStatusMap,
  mapApiStatus,
} from '../../lib/apiStatusMaps'
import { cn } from '../../lib/cn'
import { formatDate, formatMoney, formatWeightKg } from '../../lib/formatters'
import { ORDER_STAGES, orderProgress, type WorkspaceAction } from '../../lib/orderNextStep'
import { ReceivingDetailDrawer } from '../TurkeyReceiving/ReceivingDetailDrawer'
import { CustomerOrderStatusBadge, MerchantOrderStatusBadge } from './CustomerOrderStatusBadge'
import { NewMerchantOrderDrawer } from './NewMerchantOrderDrawer'

type Tab = 'goods' | 'transport' | 'money' | 'activity'

const PAYMENT_RULE_LABEL: Record<string, string> = {
  PAY_ON_DELIVERY: 'pays on delivery',
  PAY_BEFORE_RELEASE: 'must pay before release',
  PAY_LATER: 'pays later (credit)',
  PARTIAL_ALLOWED: 'may pay part at delivery',
}

/**
 * Order Workspace — PREVIEW (for the owner's approval before the redesign goes further).
 *
 * One page per order that answers: where is it, what is done, what is next, who does it, and can I do it here.
 * It is read-only except for actions that open the SAME drawers and pages the system already has (so every
 * permission, approval and audit rule stays exactly as it is). The classic order page is unchanged.
 */
export function OrderWorkspacePage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { can } = useAuth()
  const query = useOrderWorkspace(id)
  const ws = query.data
  // The tab and the open goods entry are in the URL (Back keeps them; links can open the Money tab directly).
  const [tabParam, setTabParam] = useUrlParam('tab')
  const tab = (['goods', 'transport', 'money', 'activity'].includes(tabParam) ? tabParam : 'goods') as Tab
  const setTab = (t: Tab) => setTabParam(t === 'goods' ? null : t)
  const [receivingId, setReceivingId] = useUrlParam('receiving')
  const [addMerchantOpen, setAddMerchantOpen] = useState(false)
  const [loadTarget, setLoadTarget] = useState<{ shipmentIds: string[]; method: 'AIR' | 'SEA' | 'LAND'; weightKg: string } | null>(null)
  const [driverTarget, setDriverTarget] = useState<{ deliveryIds: string[]; plannedDriverId?: string | null } | null>(null)
  const assignToLoad = useAssignShipmentsToLoad()
  const { showToast } = useApp()

  const progress = useMemo(() => (ws ? orderProgress(ws, can) : null), [ws, can])

  if (query.isLoading) return <PageSkeleton />
  if (!ws || !progress) {
    return (
      <div className="page-container">
        <p className="text-[13px] text-[var(--color-text-muted)]">This order could not be loaded.</p>
      </div>
    )
  }

  const run = (action: WorkspaceAction) => {
    switch (action.kind) {
      case 'add-merchant': setAddMerchantOpen(true); return
      case 'open-receiving': setReceivingId(action.receivingId, { push: true }); return
      case 'add-to-load': setLoadTarget({ shipmentIds: action.shipmentIds, method: action.method, weightKg: action.weightKg }); return
      case 'assign-driver': setDriverTarget({ deliveryIds: action.deliveryIds, plannedDriverId: action.plannedDriverId }); return
      case 'create-shipment': navigate('/shipments/new', { state: { receivingId: action.receivingId, customerId: action.customerId } }); return
      case 'receive-goods': navigate('/turkey-receiving', { state: { customerId: action.customerId, merchantId: action.merchantId, merchantName: action.merchantName, merchantOrderId: action.merchantOrderId, customerOrderId: action.customerOrderId } }); return
      case 'link': navigate(action.to); return
    }
  }

  const receivingCount = ws.merchantOrders.reduce((n, mo) => n + mo.receivings.length, 0)

  return (
    <div className="page-container flex flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to={`/customer-orders/${ws.order.id}`} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)]">
            <ArrowLeft className="size-3.5" aria-hidden /> Classic order page (edit details, WhatsApp, deposits form)
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-[1.35rem] font-bold tracking-tight text-[var(--color-text-primary)]">{ws.order.orderNumber}</h1>
            <CustomerOrderStatusBadge status={ws.order.status as never} />
            <span className="rounded-full border border-dashed border-[var(--color-border-strong,var(--color-border))] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
              Order workspace
            </span>
          </div>
          <p className="mt-0.5 text-[13px] text-[var(--color-text-secondary)]">
            <Link to={`/customers/${ws.order.customer.id}`} className="font-semibold text-[var(--color-brand-link)] hover:underline">
              {ws.order.customer.code} · {ws.order.customer.name}
            </Link>
            <span className="text-[var(--color-text-muted)]"> · opened {formatDate(ws.order.createdAt)} · {PAYMENT_RULE_LABEL[ws.order.customer.paymentRule] ?? ws.order.customer.paymentRule.toLowerCase().replace(/_/g, ' ')}</span>
          </p>
        </div>
      </div>

      <CustomerMoneyStrip customerId={ws.order.customer.id} title="Money of this customer" />

      {/* Stage tracker */}
      <ol className="ui-card flex gap-1 overflow-x-auto p-3" aria-label="Order progress">
        {ORDER_STAGES.map((s, i) => {
          const done = i < progress.stageIndex
          const current = i === progress.stageIndex
          return (
            <li key={s.key} className="flex min-w-[92px] flex-1 flex-col items-center gap-1.5 text-center" aria-current={current ? 'step' : undefined}>
              <span
                className={cn(
                  'flex size-7 items-center justify-center rounded-full text-[11px] font-bold',
                  done && 'bg-[var(--color-success-bg)] text-[var(--color-success-text)]',
                  current && 'bg-[var(--color-action)] text-[var(--color-text-inverse)]',
                  !done && !current && 'bg-[var(--color-surface-muted)] text-[var(--color-text-muted)]',
                )}
              >
                {done ? <Check className="size-3.5" aria-hidden /> : i + 1}
              </span>
              <span className={cn('text-[11.5px] leading-tight', current ? 'font-semibold text-[var(--color-text-primary)]' : 'text-[var(--color-text-muted)]')}>
                {s.label}
              </span>
            </li>
          )
        })}
      </ol>

      {/* Next step */}
      <section
        className={cn(
          'ui-card flex flex-col gap-3 border-l-4 p-4 sm:flex-row sm:items-center sm:justify-between',
          progress.next.tone === 'todo' && 'border-l-[var(--color-action)]',
          progress.next.tone === 'waiting' && 'border-l-[var(--color-border-strong,var(--color-border))]',
          progress.next.tone === 'done' && 'border-l-[var(--color-success-text)]',
          progress.next.tone === 'problem' && 'border-l-[var(--color-danger-text)]',
        )}
        aria-label="Next step"
      >
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Next step</p>
          <p className="mt-0.5 text-[15px] font-semibold text-[var(--color-text-primary)]">{progress.next.title}</p>
          <p className="mt-0.5 text-[13px] text-[var(--color-text-secondary)]">{progress.next.text}</p>
          {progress.next.owner ? (
            <p className="mt-1 text-[12px] text-[var(--color-text-muted)]">Done by: <span className="font-semibold">{progress.next.owner}</span></p>
          ) : null}
        </div>
        <div className="shrink-0">
          {progress.next.action ? (
            <Button size="sm" onClick={() => run(progress.next.action!)}>{progress.next.action.label}</Button>
          ) : progress.next.owner && progress.next.tone !== 'done' ? (
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--color-text-secondary)]">
              <Clock className="size-3.5" aria-hidden /> Waiting on {progress.next.owner}
            </span>
          ) : null}
        </div>
      </section>

      {/* Needs attention */}
      {progress.attention.length > 0 ? (
        <ul className="flex flex-col gap-1.5" aria-label="Needs attention">
          {progress.attention.map((a, i) => (
            <li
              key={i}
              className={cn(
                'flex items-start justify-between gap-3 rounded-[var(--radius-md)] px-3 py-2 text-[12.5px]',
                a.tone === 'problem' && 'bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]',
                a.tone === 'warning' && 'bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]',
                a.tone === 'info' && 'bg-[var(--color-info-bg)] text-[var(--color-info-text)]',
              )}
            >
              <span className="flex items-start gap-2">
                {a.tone === 'info' ? <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
                {a.text}
              </span>
              {a.action ? (
                <button type="button" className="shrink-0 font-semibold underline" onClick={() => run(a.action!)}>{a.action.label}</button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        items={[
          { value: 'goods', label: 'Goods', count: receivingCount },
          { value: 'transport', label: 'Transport', count: ws.shipments.length },
          { value: 'money', label: 'Money' },
          { value: 'activity', label: 'Activity' },
        ]}
      />

      {tab === 'goods' ? <GoodsTab ws={ws} onReceive={can('receiving:write') ? (mo) => run({ kind: 'receive-goods', customerId: ws.order.customer.id, merchantId: mo.merchant.id, merchantName: mo.merchant.name, ...(mo.id.startsWith('direct:') ? { customerOrderId: ws.order.id } : { merchantOrderId: mo.id }) }) : undefined} onOpenReceiving={(rid) => setReceivingId(rid, { push: true })} onAddMerchant={can('orders:write') ? () => setAddMerchantOpen(true) : undefined} /> : null}
      {tab === 'transport' ? <TransportTab ws={ws} /> : null}
      {tab === 'money' ? <MoneyTab ws={ws} /> : null}
      {tab === 'activity' ? <ActivityTab ws={ws} /> : null}

      <ReceivingDetailDrawer receivingId={receivingId || null} onClose={() => { setReceivingId(null); void query.refetch() }} />
      {loadTarget ? (
        <AddToLoadModal
          open
          onClose={() => setLoadTarget(null)}
          shipmentIds={loadTarget.shipmentIds}
          primaryMethod={loadTarget.method}
          totalWeightKg={loadTarget.weightKg}
          assigning={assignToLoad.isPending}
          onAssign={async (loadId, loadNumber) => {
            try {
              await assignToLoad.mutateAsync({ shipmentIds: loadTarget.shipmentIds, loadId })
              showToast(`${loadTarget.shipmentIds.length} shipment(s) put on ${loadNumber}.`, 'success')
              setLoadTarget(null)
              void query.refetch()
            } catch (error) {
              showToast(apiErrorMessage(error, 'Could not put the shipment on the load.'), 'error')
            }
          }}
        />
      ) : null}
      <AssignDriverModal
        open={driverTarget !== null}
        onClose={() => setDriverTarget(null)}
        deliveryIds={driverTarget?.deliveryIds ?? []}
        plannedDriverId={driverTarget?.plannedDriverId}
        onAssigned={() => { showToast('Driver assigned.', 'success'); void query.refetch() }}
      />
      <NewMerchantOrderDrawer
        open={addMerchantOpen}
        onClose={() => setAddMerchantOpen(false)}
        customerOrderId={ws.order.id}
        onSuccess={() => { setAddMerchantOpen(false); void query.refetch() }}
      />
    </div>
  )
}

function SectionTitle({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return <h2 className="flex items-center gap-2 text-[13px] font-semibold text-[var(--color-text-primary)]">{icon}{children}</h2>
}

function GoodsTab({ ws, onOpenReceiving, onAddMerchant, onReceive }: { ws: OrderWorkspace; onOpenReceiving: (id: string) => void; onAddMerchant?: () => void; onReceive?: (mo: OrderWorkspace['merchantOrders'][number]) => void }) {
  const shipmentNumber = new Map(ws.shipments.map((s) => [s.id, s.shipmentNumber]))
  return (
    <div className="flex flex-col gap-3">
      {ws.merchantOrders.length === 0 ? (
        <p className="ui-card p-4 text-[13px] text-[var(--color-text-muted)]">No merchant on this order yet.</p>
      ) : null}
      {ws.merchantOrders.map((mo) => (
        <section key={mo.id} className="ui-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SectionTitle icon={<PackageOpen className="size-4 text-[var(--color-text-muted)]" aria-hidden />}>
              <Link to={`/merchants/${mo.merchant.id}`} className="hover:underline">{mo.merchant.name}</Link>
              <span className="font-normal text-[var(--color-text-muted)]">· {mo.merchantOrderNumber}</span>
            </SectionTitle>
            <span className="flex items-center gap-2">
              {onReceive && mo.status !== 'SHIPPED' ? <Button size="sm" variant="secondary" onClick={() => onReceive(mo)}>Receive goods</Button> : null}
              <MerchantOrderStatusBadge status={mo.status as never} />
            </span>
          </div>
          {mo.receivings.length === 0 ? (
            <p className="mt-2 text-[12.5px] text-[var(--color-text-muted)]">Nothing received yet.</p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[560px] text-[12.5px]">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
                    <th className="py-1.5 pr-3 font-semibold">Goods entry</th>
                    <th className="py-1.5 pr-3 font-semibold">Status</th>
                    <th className="py-1.5 pr-3 font-semibold">Weight</th>
                    <th className="py-1.5 pr-3 font-semibold">Who pays merchant</th>
                    <th className="py-1.5 font-semibold">Shipment</th>
                  </tr>
                </thead>
                <tbody>
                  {mo.receivings.map((r) => {
                    const st = mapApiStatus(apiReceivingStatusMap, r.status)
                    const lineWeight = r.lines.reduce((n, l) => n + (l.weightKg ? Number(l.weightKg) : 0), 0)
                    return (
                      <tr key={r.id} className="border-t border-[var(--color-border)]">
                        <td className="py-2 pr-3">
                          <button type="button" className="font-semibold text-[var(--color-brand-link)] hover:underline" onClick={() => onOpenReceiving(r.id)}>
                            {r.receivingNumber}
                          </button>
                          {r.shared ? <span className="ml-1.5 rounded bg-[var(--color-surface-muted)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--color-text-muted)]">shared</span> : null}
                          <span className="block text-[11.5px] text-[var(--color-text-muted)]">{formatDate(r.receivedAt)}</span>
                        </td>
                        <td className="py-2 pr-3"><StatusBadge label={st.label} variant={st.variant} /></td>
                        <td className="py-2 pr-3 tabular-nums">{r.status === 'INCOMPLETE' ? '—' : `${formatWeightKg(r.shared ? String(lineWeight) : r.weightKg)} kg`}</td>
                        <td className="py-2 pr-3">
                          {r.goodsConfirmed
                            ? (r.goodsResponsibility === 'COMPANY_ADVANCES' ? 'We pay, customer owes us' : r.goodsResponsibility === 'CUSTOMER_DIRECT' ? 'Customer pays directly' : 'No goods value')
                            : <span className="font-semibold text-[var(--color-warning-text)]">Not confirmed</span>}
                        </td>
                        <td className="py-2">
                          {r.lines.map((l) => l.shipmentId ? (
                            <Link key={l.id} to={`/shipments/${l.shipmentId}`} className="mr-2 font-semibold text-[var(--color-brand-link)] hover:underline">
                              {shipmentNumber.get(l.shipmentId) ?? 'Shipment'}
                            </Link>
                          ) : (
                            <span key={l.id} className="mr-2 text-[var(--color-text-muted)]">None yet</span>
                          ))}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
      {onAddMerchant ? (
        <div><Button size="sm" variant="secondary" onClick={onAddMerchant}>Add merchant</Button></div>
      ) : null}
    </div>
  )
}

function TransportTab({ ws }: { ws: OrderWorkspace }) {
  if (ws.hidden.shipments) return <p className="ui-card p-4 text-[13px] text-[var(--color-text-muted)]">Shipments are not visible to your role.</p>
  if (ws.shipments.length === 0) return <p className="ui-card p-4 text-[13px] text-[var(--color-text-muted)]">No shipment for this order yet.</p>
  return (
    <div className="flex flex-col gap-3">
      {ws.shipments.map((s) => {
        const st = mapApiStatus(apiShipmentStatusMap, s.status)
        const ls = s.load ? mapApiStatus(apiLoadStatusMap, s.load.status) : null
        const ds = s.delivery ? mapApiStatus(apiDeliveryStatusMap, s.delivery.deliveryStatus) : null
        return (
          <section key={s.id} className="ui-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SectionTitle icon={<Truck className="size-4 text-[var(--color-text-muted)]" aria-hidden />}>
                <Link to={`/shipments/${s.id}`} className="hover:underline">{s.shipmentNumber}</Link>
                <span className="font-normal text-[var(--color-text-muted)]">· {s.method} · {formatWeightKg(s.weightKg)} kg · {formatMoney(s.finalShippingCharge, s.shippingCurrency.code)}</span>
              </SectionTitle>
              <StatusBadge label={st.label} variant={st.variant} />
            </div>
            <dl className="mt-3 grid grid-cols-1 gap-3 text-[12.5px] sm:grid-cols-3">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Load</dt>
                <dd className="mt-0.5">
                  {ws.hidden.loads ? <span className="text-[var(--color-text-muted)]">Not visible to your role</span>
                    : s.load ? (
                      <span className="flex flex-wrap items-center gap-2">
                        <Link to={`/loads/${s.load.id}`} className="font-semibold text-[var(--color-brand-link)] hover:underline">{s.load.loadNumber}</Link>
                        {ls ? <StatusBadge label={ls.label} variant={ls.variant} /> : null}
                        {s.load.arrivalProcessedAt ? <span className="text-[var(--color-text-muted)]">checked in {formatDate(s.load.arrivalProcessedAt)}</span> : null}
                      </span>
                    ) : <span className="text-[var(--color-text-muted)]">Not on a load</span>}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Delivery</dt>
                <dd className="mt-0.5">
                  {ws.hidden.deliveries ? <span className="text-[var(--color-text-muted)]">Not visible to your role</span>
                    : s.delivery ? (
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{s.delivery.deliveryNumber}</span>
                        {ds ? <StatusBadge label={ds.label} variant={ds.variant} /> : null}
                      </span>
                    ) : <span className="text-[var(--color-text-muted)]">Made when the load is checked in</span>}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Driver</dt>
                <dd className="mt-0.5">
                  {s.delivery?.driver ? s.delivery.driver.name
                    : s.delivery?.plannedDriver ? <span>{s.delivery.plannedDriver.name} <span className="text-[var(--color-text-muted)]">(planned)</span></span>
                    : s.plannedDriver ? <span>{s.plannedDriver.name} <span className="text-[var(--color-text-muted)]">(planned)</span></span>
                    : <span className="text-[var(--color-text-muted)]">None yet</span>}
                </dd>
              </div>
            </dl>
          </section>
        )
      })}
    </div>
  )
}

function MoneyTab({ ws }: { ws: OrderWorkspace }) {
  const ps = mapApiStatus(apiPaymentStatusMap, ws.order.paymentStatus)
  const deliveries = ws.shipments.filter((s) => s.delivery)
  const { can } = useAuth()
  const { showToast } = useApp()
  const orderQuery = useCustomerOrder(ws.order.id)
  const issueInvoice = useIssueOrderInvoice(ws.order.id)
  const lines = orderQuery.data?.payment?.byCurrency ?? []
  const officeTotal = deliveries.reduce((n, s) => n + Number(s.delivery?.officeCredit ?? 0), 0)
  return (
    <div className="flex flex-col gap-3">
      <section className="ui-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionTitle icon={<Wallet className="size-4 text-[var(--color-text-muted)]" aria-hidden />}>This order’s charges and payments</SectionTitle>
          {/* Same right as the API (invoices:write); the order is invoiced with the existing rule. */}
          {can('invoices:write') ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={issueInvoice.isPending}
              onClick={async () => {
                try {
                  const inv = await issueInvoice.mutateAsync()
                  showToast(`Invoice ${inv.invoiceNumber} created.`, 'success')
                } catch (err) {
                  showToast(apiErrorMessage(err, 'Could not create the invoice.'), 'error')
                }
              }}
            >
              {issueInvoice.isPending ? 'Creating…' : 'Create invoice'}
            </Button>
          ) : null}
        </div>
        {lines.length === 0 ? (
          <p className="mt-2 text-[12.5px] text-[var(--color-text-muted)]">Nothing charged on this order yet.</p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[520px] text-[12.5px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
                  <th className="py-1.5 pr-3 font-semibold">Currency</th>
                  <th className="py-1.5 pr-3 text-right font-semibold">Goods</th>
                  <th className="py-1.5 pr-3 text-right font-semibold">Commission</th>
                  <th className="py-1.5 pr-3 text-right font-semibold">Transfer fee</th>
                  <th className="py-1.5 pr-3 text-right font-semibold">Shipping</th>
                  <th className="py-1.5 pr-3 text-right font-semibold">Paid</th>
                  <th className="py-1.5 text-right font-semibold">Remaining</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.currencyId} className="border-t border-[var(--color-border)] tabular-nums">
                    <td className="py-2 pr-3 font-semibold">{l.code}</td>
                    <td className="py-2 pr-3 text-right">{l.goods}</td>
                    <td className="py-2 pr-3 text-right">{l.commission}</td>
                    <td className="py-2 pr-3 text-right">{l.transferFee ?? '0.00'}</td>
                    <td className="py-2 pr-3 text-right">{l.shipping}</td>
                    <td className="py-2 pr-3 text-right">{l.paid}</td>
                    <td className="py-2 text-right font-semibold">{l.remaining}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-[11.5px] text-[var(--color-text-muted)]">From the ledger: charges posted for this order minus its deposits and door collections (reversed entries excluded).</p>
        {officeTotal > 0 ? (
          <p className="mt-1.5 rounded-[var(--radius-sm)] bg-[var(--color-info-bg)] px-2.5 py-1.5 text-[11.5px] text-[var(--color-info-text)]">
            {officeTotal.toFixed(2)} of this order’s shipping was paid at the office. That payment is on the customer’s account (not linked to an
            order), so it is not in “Paid” above, but it is not collected again at the door.
          </p>
        ) : null}
      </section>
      <section className="ui-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionTitle icon={<Wallet className="size-4 text-[var(--color-text-muted)]" aria-hidden />}>Shipping at the door</SectionTitle>
          <span className="flex items-center gap-2 text-[12.5px] text-[var(--color-text-muted)]">Order payment <StatusBadge label={ps.label} variant={ps.variant} /></span>
        </div>
        {ws.hidden.deliveries ? (
          <p className="mt-2 text-[12.5px] text-[var(--color-text-muted)]">Deliveries are not visible to your role.</p>
        ) : deliveries.length === 0 ? (
          <p className="mt-2 text-[12.5px] text-[var(--color-text-muted)]">Nothing to collect yet: deliveries are made when the load is checked in.</p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[520px] text-[12.5px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
                  <th className="py-1.5 pr-3 font-semibold">Delivery</th>
                  <th className="py-1.5 pr-3 text-right font-semibold">Due</th>
                  <th className="py-1.5 pr-3 text-right font-semibold">Collected</th>
                  <th className="py-1.5 pr-3 text-right font-semibold">Paid at office</th>
                  <th className="py-1.5 text-right font-semibold">Left at door</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((s) => {
                  const dl = s.delivery!
                  const c = s.shippingCurrency.code
                  return (
                    <tr key={dl.id} className="border-t border-[var(--color-border)]">
                      <td className="py-2 pr-3 font-semibold">{dl.deliveryNumber} <span className="font-normal text-[var(--color-text-muted)]">· {s.shipmentNumber}</span></td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatMoney(dl.amountDue, c)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatMoney(dl.amountCollected, c)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {Number(dl.officeCredit) > 0 ? formatMoney(dl.officeCredit, c) : '—'}
                        {Number(dl.depositCredit ?? 0) > 0 ? <span className="block text-[11px] text-[var(--color-text-muted)]">+{formatMoney(dl.depositCredit!, c)} from deposit</span> : null}
                      </td>
                      <td className="py-2 text-right font-semibold tabular-nums">{formatMoney(dl.remainingAtDoor, c)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="ui-card p-4">
        <OrderDepositsList orderId={ws.order.id} />
        <p className="mt-2 text-[12px] text-[var(--color-text-muted)]">
          Invoices list and the customer statement are on the{' '}
          <Link to={`/customer-orders/${ws.order.id}`} className="inline-flex items-center gap-0.5 font-semibold text-[var(--color-brand-link)] hover:underline">
            classic order page <ExternalLink className="size-3" aria-hidden />
          </Link>.
        </p>
      </section>
    </div>
  )
}

function ActivityTab({ ws }: { ws: OrderWorkspace }) {
  type Ev = { at: string; text: string }
  const events: Ev[] = [{ at: ws.order.createdAt, text: `Order ${ws.order.orderNumber} opened` }]
  for (const mo of ws.merchantOrders) {
    events.push({ at: mo.createdAt, text: `Merchant order ${mo.merchantOrderNumber} added (${mo.merchant.name})` })
    for (const r of mo.receivings) events.push({ at: r.receivedAt, text: `Goods received: ${r.receivingNumber}` })
  }
  for (const s of ws.shipments) {
    events.push({ at: s.createdAt, text: `Shipment ${s.shipmentNumber} created` })
    if (s.load?.arrivalProcessedAt) events.push({ at: s.load.arrivalProcessedAt, text: `${s.load.loadNumber} checked in (${s.shipmentNumber})` })
    if (s.load?.readyForDeliveryAt) events.push({ at: s.load.readyForDeliveryAt, text: `${s.load.loadNumber} ready for delivery` })
    if (s.delivery?.deliveredAt) events.push({ at: s.delivery.deliveredAt, text: `${s.delivery.deliveryNumber} delivered` })
  }
  events.sort((a, b) => (a.at < b.at ? 1 : -1))
  return (
    <section className="ui-card p-4">
      <SectionTitle icon={<ListTree className="size-4 text-[var(--color-text-muted)]" aria-hidden />}>What happened, newest first</SectionTitle>
      <ol className="mt-3 flex flex-col gap-2">
        {events.map((e, i) => (
          <li key={i} className="flex items-start gap-2 text-[12.5px]">
            <CircleDot className="mt-0.5 size-3.5 shrink-0 text-[var(--color-text-muted)]" aria-hidden />
            <span className="w-24 shrink-0 tabular-nums text-[var(--color-text-muted)]">{formatDate(e.at)}</span>
            <span>{e.text}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[11.5px] text-[var(--color-text-muted)]">Built from the records&apos; own dates. The full audit history stays in the Audit screen (Admin).</p>
    </section>
  )
}
