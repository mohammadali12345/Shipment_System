import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Boxes, Check, ChevronDown, Link2, PackageCheck, RotateCw, Scale, Search, Ship, Truck, Users } from 'lucide-react'
import { apiErrorMessage } from '../../api/client'
import type {
  GoodsStage,
  MerchantOrderStage,
  ReceivingContextGoods,
  ReceivingContextMerchantOrder,
  ReceivingContextOrder,
} from '../../api/customers'
import { receivingsApi } from '../../api/receivings'
import { useApp } from '../../app/providers/AppProvider'
import { StatusBadge, type StatusBadgeVariant } from '../../components/ui/StatusBadge'
import { useCustomerReceivingContext } from '../../hooks/queries/useCustomers'
import { queryKeys } from '../../hooks/queries/keys'
import { cn } from '../../lib/cn'
import { parseWeightInput, weightInputError } from '../../lib/weightInput'

/** A merchant order the employee chose to link the new receiving to. */
export interface LinkedMerchantOrder {
  id: string
  merchantOrderNumber: string
  orderNumber: string
  stage: MerchantOrderStage
  merchant: { id: string; code: string; name: string }
}

export const MO_STAGE: Record<MerchantOrderStage, { label: string; variant: StatusBadgeVariant; hint: string }> = {
  PENDING: { label: 'Pending', variant: 'neutral', hint: 'Nothing received yet' },
  PARTIALLY_RECEIVED: { label: 'Partially received', variant: 'partial', hint: 'Some goods arrived, more expected' },
  RECEIVED: { label: 'Received', variant: 'success', hint: 'All goods already received' },
  SHIPPED: { label: 'Shipped', variant: 'info', hint: 'Already shipped' },
}

export const GOODS_STAGE: Record<GoodsStage, { label: string; variant: StatusBadgeVariant }> = {
  INCOMPLETE: { label: 'Weight missing', variant: 'warning' },
  WAITING: { label: 'Waiting for shipment', variant: 'info' },
  IN_SHIPMENT: { label: 'In shipment', variant: 'partial' },
  SHIPPED: { label: 'Shipped', variant: 'success' },
}

type Tab = 'orders' | 'goods' | 'shipments'
const PAGE = 8

const fmtKg = (v: string | null) => (v == null ? null : `${Number(v).toLocaleString(undefined, { maximumFractionDigits: 3 })} kg`)
const fmtDate = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : null)
const has = (q: string, ...parts: Array<string | null | undefined>) => parts.some((p) => p && p.toLowerCase().includes(q))

/** A customer order the goods are linked to directly, without a merchant order. */
export interface LinkedCustomerOrder { id: string; orderNumber: string }

interface Props {
  customerId: string
  linkedMerchantOrderId: string
  /** The customer order linked directly (no merchant order); empty when none. */
  linkedOrderId: string
  onLink: (mo: LinkedMerchantOrder) => void
  onLinkOrder: (order: LinkedCustomerOrder) => void
  onUnlink: () => void
  canConfirmWeight: boolean
}

/**
 * Everything already recorded for the chosen customer, inside the Add Goods form: orders and what each has
 * received, the goods in Turkey and their shipments. The employee links the new receiving to the exact merchant
 * order from here. No money is shown, so Turkey staff can use it.
 */
export function CustomerGoodsContext({ customerId, linkedMerchantOrderId, linkedOrderId, onLink, onLinkOrder, onUnlink, canConfirmWeight }: Props) {
  const ctx = useCustomerReceivingContext(customerId)
  const [tab, setTab] = useState<Tab>('orders')
  const [search, setSearch] = useState('')
  const [moStage, setMoStage] = useState<'OPEN' | MerchantOrderStage | 'ALL'>('OPEN')
  const [goodsStage, setGoodsStage] = useState<'ALL' | GoodsStage>('ALL')
  const [limit, setLimit] = useState(PAGE)
  const [collapsed, setCollapsed] = useState(false)

  const q = search.trim().toLowerCase()
  const data = ctx.data

  const orders = useMemo(() => {
    if (!data) return [] as Array<ReceivingContextOrder & { rows: ReceivingContextMerchantOrder[] }>
    return data.orders
      .map((o) => ({
        ...o,
        rows: o.merchantOrders.filter((mo) =>
          (moStage === 'ALL' || (moStage === 'OPEN' ? !o.closed && mo.stage !== 'SHIPPED' : mo.stage === moStage))
          && (!q || has(q, o.orderNumber, o.description, mo.merchantOrderNumber, mo.description, mo.merchant.name, mo.merchant.code, ...mo.receivingNumbers))),
      }))
      // An order needs no merchant order: open orders always show (the goods can be linked to the order itself).
      .filter((o) => o.rows.length > 0 || ((moStage === 'ALL' || (moStage === 'OPEN' && !o.closed)) && (!q || has(q, o.orderNumber, o.description, ...o.direct.receivingNumbers))))
  }, [data, moStage, q])
  const moCount = orders.reduce((t, o) => t + Math.max(o.rows.length, 1), 0)

  const goods = useMemo(() => (data?.goods ?? []).filter((g) =>
    (goodsStage === 'ALL' || g.stage === goodsStage)
    && (!q || has(q, g.receivingNumber, g.description, g.merchant?.name, g.packageBagNumber, g.externalDocumentNumber, g.goodsType, ...g.shipments.map((s) => s.shipmentNumber)))), [data, goodsStage, q])

  const shipments = useMemo(() => (data?.shipments ?? []).filter((s) => !q || has(q, s.shipmentNumber, s.packageBagNumber, s.loadNumber)), [data, q])

  if (ctx.isPending) {
    return (
      <section aria-busy aria-label="Customer goods loading" className="cgc-shell flex flex-col gap-3 p-3">
        <div className="flex gap-2">{[0, 1, 2, 3].map((i) => <span key={i} className="skeleton-pulse h-12 flex-1 rounded-[var(--radius-md)]" />)}</div>
        {[0, 1, 2].map((i) => <span key={i} className="skeleton-pulse h-16 rounded-[var(--radius-md)]" />)}
      </section>
    )
  }
  if (ctx.isError || !data) {
    return (
      <section role="alert" className="cgc-shell flex items-center gap-2 p-3 text-[13px] text-[var(--color-danger-text)]">
        <AlertTriangle className="size-4 shrink-0" aria-hidden />
        <span className="flex-1">{apiErrorMessage(ctx.error, 'The customer’s orders and goods could not be loaded.')}</span>
        <button type="button" onClick={() => ctx.refetch()} className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-semibold text-[var(--color-brand-link)] hover:bg-[var(--color-surface-muted)]">
          <RotateCw className="size-3.5" aria-hidden /> Try again
        </button>
      </section>
    )
  }

  const s = data.summary
  const chips: Array<{ key: string; label: string; value: number; tone: string; go: () => void }> = [
    { key: 'open', label: 'Open orders', value: s.openOrders, tone: 'text-[var(--color-text-primary)]', go: () => { setTab('orders'); setMoStage('OPEN') } },
    { key: 'pending', label: 'Pending', value: s.pendingMerchantOrders, tone: 'text-[var(--color-text-primary)]', go: () => { setTab('orders'); setMoStage('PENDING') } },
    { key: 'partial', label: 'Partly received', value: s.partiallyReceived, tone: 'text-[var(--color-partial-text)]', go: () => { setTab('orders'); setMoStage('PARTIALLY_RECEIVED') } },
    { key: 'weight', label: 'Weight missing', value: s.missingWeight, tone: 'text-[var(--color-warning-text)]', go: () => { setTab('goods'); setGoodsStage('INCOMPLETE') } },
    { key: 'waiting', label: 'Waiting', value: s.goodsWaiting, tone: 'text-[var(--color-info-text)]', go: () => { setTab('goods'); setGoodsStage('WAITING') } },
    { key: 'shipped', label: 'Shipped', value: s.shipped + s.inShipment, tone: 'text-[var(--color-success-text)]', go: () => { setTab('goods'); setGoodsStage('ALL') } },
  ]

  return (
    <section className="cgc-shell flex flex-col" aria-label={`${data.customer.name}: orders and goods`}>
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        className="flex items-center justify-between gap-2 px-3 pt-2.5 pb-2 text-left"
      >
        <span className="text-[12px] font-bold tracking-wide text-[var(--color-text-secondary)] uppercase">Customer’s orders and goods</span>
        <ChevronDown className={cn('size-4 text-[var(--color-text-muted)] transition-transform', collapsed && '-rotate-90')} aria-hidden />
      </button>
      {collapsed ? null : (
        <>
          <div className="grid grid-cols-3 gap-1.5 px-3 sm:grid-cols-6">
            {chips.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => { c.go(); setLimit(PAGE) }}
                className="flex flex-col items-start rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 text-left transition-[border-color,transform] hover:border-[var(--accent-ops-border)] active:scale-[0.98]"
              >
                <span className={cn('text-[16px] leading-5 font-bold tabular-nums', c.value === 0 ? 'text-[var(--color-text-faint)]' : c.tone)}>{c.value}</span>
                <span className="truncate text-[10.5px] font-medium text-[var(--color-text-muted)]">{c.label}</span>
              </button>
            ))}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-2 border-y border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2">
            <div role="tablist" aria-label="Customer records" className="flex rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] p-0.5">
              {([['orders', 'Orders', data.orders.filter((o) => !o.closed).length], ['goods', 'Goods', data.goods.length], ['shipments', 'Shipments', data.shipments.length]] as const).map(([k, label, n]) => (
                <button
                  key={k}
                  role="tab"
                  type="button"
                  aria-selected={tab === k}
                  onClick={() => { setTab(k); setLimit(PAGE) }}
                  className={cn(
                    'rounded-[calc(var(--radius-md)-2px)] px-2.5 py-1 text-[12px] font-semibold transition-colors',
                    tab === k ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-card)]' : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]',
                  )}
                >
                  {label} <span className="tabular-nums opacity-70">{n}</span>
                </button>
              ))}
            </div>
            <div className="relative min-w-[140px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--color-text-faint)]" aria-hidden />
              <input
                type="search"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setLimit(PAGE) }}
                placeholder="Order, merchant, reference, bag…"
                aria-label="Filter the customer’s records"
                className="h-8 w-full rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] pr-2 pl-8 text-[12.5px] focus:border-[var(--color-brand-primary)] focus:shadow-[var(--shadow-focus)] focus:outline-none"
              />
            </div>
            {tab === 'orders' ? (
              <select aria-label="Order stage" value={moStage} onChange={(e) => { setMoStage(e.target.value as typeof moStage); setLimit(PAGE) }} className="h-8 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[12.5px]">
                <option value="OPEN">Open (not shipped)</option>
                <option value="PENDING">Pending</option>
                <option value="PARTIALLY_RECEIVED">Partially received</option>
                <option value="RECEIVED">Received</option>
                <option value="SHIPPED">Shipped</option>
                <option value="ALL">All, including closed</option>
              </select>
            ) : tab === 'goods' ? (
              <select aria-label="Goods stage" value={goodsStage} onChange={(e) => { setGoodsStage(e.target.value as typeof goodsStage); setLimit(PAGE) }} className="h-8 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[12.5px]">
                <option value="ALL">All goods</option>
                <option value="INCOMPLETE">Weight missing</option>
                <option value="WAITING">Waiting for shipment</option>
                <option value="IN_SHIPMENT">In shipment</option>
                <option value="SHIPPED">Shipped</option>
              </select>
            ) : null}
          </div>

          <div className="flex max-h-[420px] flex-col gap-2 overflow-y-auto overscroll-contain p-3">
            {tab === 'orders' ? (
              moCount === 0 ? (
                <Empty icon={<Boxes className="size-5" />} title={q || moStage !== 'OPEN' ? 'No order matches this filter' : 'No open orders'} text={q || moStage !== 'OPEN' ? 'Clear the search or choose another stage.' : 'This receiving will be saved without an order link. Choose “All, including closed” to see older orders.'} />
              ) : (
                <>
                  {orders.slice(0, limit).map((o) => (
                    <OrderGroup key={o.id} order={o} linkedId={linkedMerchantOrderId} linkedOrderId={linkedOrderId} onLink={onLink} onLinkOrder={onLinkOrder} onUnlink={onUnlink} query={q} />
                  ))}
                  <More shown={Math.min(limit, orders.length)} total={orders.length} noun="orders" onMore={() => setLimit((l) => l + PAGE)} />
                </>
              )
            ) : tab === 'goods' ? (
              goods.length === 0 ? (
                <Empty icon={<PackageCheck className="size-5" />} title={q || goodsStage !== 'ALL' ? 'No goods match this filter' : 'No goods received yet'} text={q || goodsStage !== 'ALL' ? 'Clear the search or choose another stage.' : 'Goods you save now will appear here.'} />
              ) : (
                <>
                  {goods.slice(0, limit).map((g) => <GoodsRow key={g.id} g={g} customerId={customerId} canConfirmWeight={canConfirmWeight} linked={(Boolean(linkedMerchantOrderId) && g.merchantOrderId === linkedMerchantOrderId) || (Boolean(linkedOrderId) && g.customerOrderId === linkedOrderId)} />)}
                  <More shown={Math.min(limit, goods.length)} total={goods.length} noun="goods" onMore={() => setLimit((l) => l + PAGE)} />
                </>
              )
            ) : shipments.length === 0 ? (
              <Empty icon={<Ship className="size-5" />} title={q ? 'No shipment matches' : 'No shipments yet'} text={q ? 'Clear the search.' : 'Shipments created from this customer’s goods appear here.'} />
            ) : (
              <>
                {shipments.slice(0, limit).map((sh) => (
                  <div key={sh.id} className="cgc-row flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-[var(--font-mono)] text-[12.5px] font-semibold">{sh.shipmentNumber}</span>
                    <StatusBadge label={sh.status.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())} variant={sh.status === 'DELIVERED' ? 'success' : sh.status === 'CANCELLED' ? 'neutral' : 'info'} />
                    <span className="text-[12px] text-[var(--color-text-secondary)]">{sh.method} · {sh.parcels} {sh.parcels === 1 ? 'carton' : 'cartons'}{sh.weightKg ? ` · ${fmtKg(sh.weightKg)}` : ''}{sh.packageBagNumber ? ` · Bag ${sh.packageBagNumber}` : ''}</span>
                    {sh.loadNumber ? <span className="inline-flex items-center gap-1 text-[12px] text-[var(--color-text-muted)]"><Truck className="size-3" aria-hidden />{sh.loadNumber}</span> : null}
                    <span className="ml-auto text-[11.5px] text-[var(--color-text-muted)]">{fmtDate(sh.createdAt)}</span>
                  </div>
                ))}
                <More shown={Math.min(limit, shipments.length)} total={shipments.length} noun="shipments" onMore={() => setLimit((l) => l + PAGE)} />
              </>
            )}
          </div>
        </>
      )}
    </section>
  )
}

function Empty({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-1 py-6 text-center">
      <span className="text-[var(--color-text-faint)]" aria-hidden>{icon}</span>
      <span className="text-[13px] font-semibold text-[var(--color-text-primary)]">{title}</span>
      <span className="max-w-[340px] text-[12px] text-[var(--color-text-muted)]">{text}</span>
    </div>
  )
}

function More({ shown, total, noun, onMore }: { shown: number; total: number; noun: string; onMore: () => void }) {
  if (shown >= total) return null
  return (
    <button type="button" onClick={onMore} className="mx-auto rounded-[var(--radius-md)] px-3 py-1.5 text-[12px] font-semibold text-[var(--color-brand-link)] hover:bg-[var(--color-surface-muted)]">
      Show more {noun} ({total - shown} more)
    </button>
  )
}

function OrderGroup({ order, linkedId, linkedOrderId, onLink, onLinkOrder, onUnlink, query }: {
  order: ReceivingContextOrder & { rows: ReceivingContextMerchantOrder[] }
  linkedId: string
  linkedOrderId: string
  onLink: Props['onLink']
  onLinkOrder: Props['onLinkOrder']
  onUnlink: () => void
  query: string
}) {
  const linked = linkedOrderId === order.id
  const d = order.direct
  return (
    <div className={cn('rounded-[var(--radius-md)] border bg-[var(--color-surface)]', linked ? 'border-[var(--color-brand-primary)]' : 'border-[var(--color-border)]')} data-testid={`order-${order.orderNumber}`}>
      <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--color-border)] px-3 py-1.5', linked && 'bg-[var(--accent-ops-bg)]')}>
        <span className="font-[var(--font-mono)] text-[12px] font-bold">{order.orderNumber}</span>
        {order.closed ? <StatusBadge label={order.status === 'CANCELLED' ? 'Cancelled' : 'Completed'} variant="neutral" /> : null}
        {order.description ? <span className="min-w-0 truncate text-[12px] text-[var(--color-text-secondary)]">{order.description}</span> : null}
        {order.expectedCompletionDate ? <span className="text-[11px] text-[var(--color-text-muted)]">Due {fmtDate(order.expectedCompletionDate)}</span> : null}
        {order.closed ? null : (
          <span className="ml-auto flex items-center gap-1.5">
            {linked ? (
              <>
                <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--color-brand-link)]"><Check className="size-3.5" aria-hidden />Linked to this order</span>
                <button type="button" onClick={onUnlink} className="rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-semibold text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">Unlink</button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onLinkOrder({ id: order.id, orderNumber: order.orderNumber })}
                data-testid={`link-order-${order.orderNumber}`}
                className="inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-[var(--accent-ops-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[12px] font-semibold text-[var(--color-brand-link)] transition-[background-color,transform] hover:bg-[var(--accent-ops-bg)] active:scale-[0.97]"
              >
                <Link2 className="size-3.5" aria-hidden /> Use this order
              </button>
            )}
          </span>
        )}
      </div>
      {d.receivings > 0 ? (
        <p className="px-3 py-1.5 text-[11.5px] tabular-nums text-[var(--color-text-secondary)]">
          Received for this order: {d.receivings} {d.receivings === 1 ? 'entry' : 'entries'} · {d.parcels} {d.parcels === 1 ? 'parcel' : 'parcels'} · {d.pieces} pcs{d.weightKg ? ` · ${fmtKg(d.weightKg)}` : ''}
          {d.missingWeight > 0 ? <b className="text-[var(--color-warning-text)]"> · {d.missingWeight} without weight</b> : null}
          <span className="ml-2 font-[var(--font-mono)] text-[var(--color-text-muted)]">{d.receivingNumbers.slice(0, 3).join(', ')}{d.receivingNumbers.length > 3 ? ` +${d.receivingNumbers.length - 3}` : ''}</span>
        </p>
      ) : null}
      {order.rows.length === 0 ? (
        d.receivings > 0 ? null : <p className="px-3 py-2 text-[12px] text-[var(--color-text-muted)]">Nothing received yet. A merchant is not needed: use this order for the goods.</p>
      ) : (
        <ul className="divide-y divide-[var(--color-border)]">
          {order.rows.map((mo) => <MerchantOrderRow key={mo.id} mo={mo} orderNumber={order.orderNumber} closed={order.closed} linked={mo.id === linkedId} onLink={onLink} onUnlink={onUnlink} query={query} />)}
        </ul>
      )}
    </div>
  )
}

function MerchantOrderRow({ mo, orderNumber, closed, linked, onLink, onUnlink }: {
  mo: ReceivingContextMerchantOrder
  orderNumber: string
  closed: boolean
  linked: boolean
  onLink: Props['onLink']
  onUnlink: () => void
  query: string
}) {
  const [confirming, setConfirming] = useState(false)
  const st = MO_STAGE[mo.stage]
  // Already received or shipped: linking again would count the goods twice, so it needs a second, explicit click.
  const risky = mo.stage === 'RECEIVED' || mo.stage === 'SHIPPED' || closed
  const r = mo.received
  const link = () => onLink({ id: mo.id, merchantOrderNumber: mo.merchantOrderNumber, orderNumber, stage: mo.stage, merchant: mo.merchant })
  return (
    <li className={cn('relative flex flex-col gap-1.5 px-3 py-2 transition-colors sm:flex-row sm:items-center', linked && 'bg-[var(--accent-ops-bg)]')} data-testid={`mo-${mo.merchantOrderNumber}`}>
      {linked ? <span aria-hidden className="absolute inset-y-1 left-0 w-[3px] rounded-r bg-[var(--color-brand-primary)]" /> : null}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge label={st.label} variant={st.variant} />
          <span className="font-[var(--font-mono)] text-[12.5px] font-semibold">{mo.merchantOrderNumber}</span>
          <span className="min-w-0 truncate text-[12.5px] font-medium text-[var(--color-text-primary)]">{mo.merchant.name}</span>
        </div>
        <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11.5px] text-[var(--color-text-secondary)]">
          {mo.description ? <span className="min-w-0 truncate">{mo.description}</span> : null}
          {r.receivings > 0 ? (
            <span className="tabular-nums">
              Received {r.receivings} {r.receivings === 1 ? 'entry' : 'entries'} · {r.pieces} pcs{r.weightKg ? ` · ${fmtKg(r.weightKg)}` : ''}
              {r.missingWeight > 0 ? <b className="text-[var(--color-warning-text)]"> · {r.missingWeight} without weight</b> : null}
            </span>
          ) : <span>{st.hint}</span>}
          {mo.expectedArrivalDate && mo.stage === 'PENDING' ? <span>Expected {fmtDate(mo.expectedArrivalDate)}</span> : null}
          {mo.receivingNumbers.length ? <span className="font-[var(--font-mono)] text-[var(--color-text-muted)]">{mo.receivingNumbers.slice(0, 3).join(', ')}{mo.receivingNumbers.length > 3 ? ` +${mo.receivingNumbers.length - 3}` : ''}</span> : null}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {linked ? (
          <>
            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--color-brand-link)]"><Check className="size-3.5" aria-hidden />Linked</span>
            <button type="button" onClick={onUnlink} className="rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-semibold text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">Unlink</button>
          </>
        ) : confirming ? (
          <>
            <span className="text-[11.5px] font-medium text-[var(--color-warning-text)]">{mo.stage === 'SHIPPED' ? 'Already shipped.' : closed ? 'Order is closed.' : 'Already received.'} Extra delivery?</span>
            <button type="button" onClick={() => { link(); setConfirming(false) }} className="rounded-[var(--radius-sm)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-2 py-1 text-[12px] font-semibold text-[var(--color-warning-text)]">Link anyway</button>
            <button type="button" onClick={() => setConfirming(false)} className="rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-semibold text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">Cancel</button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => (risky ? setConfirming(true) : link())}
            className={cn(
              'inline-flex items-center gap-1 rounded-[var(--radius-md)] border px-2.5 py-1 text-[12px] font-semibold transition-[background-color,border-color,transform] active:scale-[0.97]',
              risky
                ? 'border-[var(--color-border)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]'
                : 'border-[var(--accent-ops-border)] bg-[var(--color-surface)] text-[var(--color-brand-link)] hover:bg-[var(--accent-ops-bg)]',
            )}
          >
            <Link2 className="size-3.5" aria-hidden /> Use this order
          </button>
        )}
      </div>
    </li>
  )
}

function GoodsRow({ g, customerId, canConfirmWeight, linked }: { g: ReceivingContextGoods; customerId: string; canConfirmWeight: boolean; linked: boolean }) {
  const st = GOODS_STAGE[g.stage]
  const [editing, setEditing] = useState(false)
  const [weight, setWeight] = useState('')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const { showToast } = useApp()

  const save = async () => {
    const e = weightInputError(weight)
    const parsed = parseWeightInput(weight)
    if (e || !parsed) { setErr(e ?? 'Enter the weight.'); return }
    setSaving(true)
    try {
      await receivingsApi.confirmWeight(g.id, parsed)
      showToast(`Weight saved on ${g.receivingNumber}.`, 'success')
      setEditing(false)
      setWeight('')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.receivingContext(customerId) }),
        queryClient.invalidateQueries({ queryKey: ['receivings'] }),
      ])
    } catch (error) {
      setErr(apiErrorMessage(error, 'The weight could not be saved.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={cn('cgc-row', linked && 'border-[var(--accent-ops-border)]')} data-testid={`goods-${g.receivingNumber}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge label={st.label} variant={st.variant} />
        <span className="font-[var(--font-mono)] text-[12.5px] font-semibold">{g.receivingNumber}</span>
        {g.shared ? <span className="inline-flex h-5 items-center gap-1 rounded-full border border-[var(--color-border)] px-2 text-[10.5px] font-semibold text-[var(--color-text-secondary)]"><Users className="size-3" aria-hidden />Shared carton · own lines only</span> : null}
        {g.merchant ? <span className="min-w-0 truncate text-[12.5px] font-medium">{g.merchant.name}</span> : null}
        <span className="ml-auto text-[11.5px] text-[var(--color-text-muted)]">{fmtDate(g.receivedAt)}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11.5px] text-[var(--color-text-secondary)]">
        {g.description ? <span className="min-w-0 truncate">{g.description}</span> : null}
        {g.goodsType ? <span>{g.goodsType}</span> : null}
        <span className="tabular-nums">{g.parcels != null ? `${g.parcels} ${g.parcels === 1 ? 'carton' : 'cartons'} · ` : ''}{g.pieces} pcs</span>
        {g.parcelNumbers ? <span className="font-semibold tabular-nums">Parcel {g.parcelNumbers.from === g.parcelNumbers.to ? `#${g.parcelNumbers.from}` : `#${g.parcelNumbers.from}–#${g.parcelNumbers.to}`}</span> : null}
        {g.weightKg ? <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-[var(--color-text-primary)]"><Scale className="size-3" aria-hidden />{fmtKg(g.weightKg)}</span> : <span className="font-semibold text-[var(--color-warning-text)]">No weight yet</span>}
        {g.packageBagNumber ? <span>Bag {g.packageBagNumber}</span> : null}
        {g.externalDocumentNumber ? <span>Doc {g.externalDocumentNumber}</span> : null}
        {g.shipments.map((s) => <span key={s.id} className="inline-flex items-center gap-1 font-[var(--font-mono)]"><Ship className="size-3" aria-hidden />{s.shipmentNumber}{s.loadNumber ? ` · ${s.loadNumber}` : ''}</span>)}
      </div>
      {g.canConfirmWeight && canConfirmWeight ? (
        editing ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              autoFocus
              inputMode="decimal"
              aria-label={`Weight in kg for ${g.receivingNumber}`}
              value={weight}
              onChange={(e) => { setWeight(e.target.value); setErr(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void save() } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditing(false) } }}
              placeholder="kg"
              className="h-8 w-28 rounded-[var(--radius-md)] border border-[var(--color-border)] px-2 text-[12.5px] tabular-nums focus:border-[var(--color-brand-primary)] focus:outline-none"
            />
            <button type="button" disabled={saving} onClick={() => void save()} className="h-8 rounded-[var(--radius-md)] bg-[var(--color-brand-primary)] px-3 text-[12px] font-semibold text-white disabled:opacity-60">{saving ? 'Saving…' : 'Save weight'}</button>
            <button type="button" onClick={() => setEditing(false)} className="h-8 rounded-[var(--radius-md)] px-2 text-[12px] font-semibold text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">Cancel</button>
            {err ? <span className="text-[11.5px] text-[var(--color-danger-text)]">{err}</span> : null}
          </div>
        ) : (
          <button type="button" onClick={() => setEditing(true)} className="mt-1.5 inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--color-brand-link)] hover:underline">
            <Scale className="size-3.5" aria-hidden /> Record weight for this entry
          </button>
        )
      ) : null}
    </div>
  )
}
