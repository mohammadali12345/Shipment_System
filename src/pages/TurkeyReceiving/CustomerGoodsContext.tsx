import { useMemo, useState, type ReactNode } from 'react'
import { useHref } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowUpRight, Boxes, Check, ChevronDown, PackageCheck, Plane, RotateCw, Scale, Search, Ship, Truck, Users } from 'lucide-react'
import { apiErrorMessage } from '../../api/client'
import type { GoodsStage, MerchantOrderStage, ReceivingContextGoods, ReceivingContextMerchantOrder, ReceivingContextOrder, ReceivingContextShipment } from '../../api/customers'
import { receivingsApi } from '../../api/receivings'
import type { ApiCustomerOrderListItem } from '../../api/customerOrders'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { queryKeys } from '../../hooks/queries/keys'
import { useCustomerReceivingContext } from '../../hooks/queries/useCustomers'
import { useCustomerOrdersList } from '../../hooks/queries/useCustomerOrders'
import { cn } from '../../lib/cn'
import { formatDate, formatMoney } from '../../lib/formatters'
import { goodsToConfirm, orderMoneyRows } from '../../lib/orderMoney'
import { parseWeightInput, weightInputError } from '../../lib/weightInput'
import { fmtKg, GOODS_STAGE, merchantOrderChoice, MO_STAGE, orderChoice } from './orderChoices'
import type { OrderChoice } from './receivingForm'

type Tab = 'orders' | 'goods' | 'shipments'
type OrderFilter = 'OPEN' | MerchantOrderStage | 'COMPLETED' | 'ALL'
type ShipmentFilter = 'ALL' | 'PREPARING' | 'ON_THE_WAY' | 'ARRIVED' | 'DELIVERED'

const PAGE = 8
const ORDER_FILTERS: Array<[OrderFilter, string]> = [['ALL', 'All'], ['OPEN', 'Open'], ['PENDING', 'Pending'], ['PARTIALLY_RECEIVED', 'Partly received'], ['RECEIVED', 'Received'], ['SHIPPED', 'Shipped'], ['COMPLETED', 'Completed']]
const GOODS_FILTERS: Array<['ALL' | GoodsStage, string]> = [['ALL', 'All'], ['INCOMPLETE', 'Weight missing'], ['WAITING', 'Waiting for shipment'], ['IN_SHIPMENT', 'In shipment'], ['SHIPPED', 'Shipped']]
const SHIPMENT_FILTERS: Array<[ShipmentFilter, string]> = [['ALL', 'All'], ['PREPARING', 'Preparing'], ['ON_THE_WAY', 'On the way'], ['ARRIVED', 'Arrived'], ['DELIVERED', 'Completed']]
const METHOD_ICON = { AIR: Plane, SEA: Ship, LAND: Truck } as const

const shipmentGroup = (status: string): ShipmentFilter =>
  status === 'DELIVERED' ? 'DELIVERED' : status === 'ON_THE_WAY' ? 'ON_THE_WAY' : ['ARRIVED', 'READY_FOR_DELIVERY', 'ASSIGNED', 'OUT_FOR_DELIVERY'].includes(status) ? 'ARRIVED' : 'PREPARING'
const words = (status: string) => status.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())
const has = (q: string, ...parts: Array<string | null | undefined>) => parts.some((p) => p && p.toLowerCase().includes(q))
const cartons = (n: number) => `${n} ${n === 1 ? 'carton' : 'cartons'}`

interface Props {
  customerId: string
  chosen: OrderChoice | null
  onChoose: (order: OrderChoice) => void
  /** Opens the saved goods over the form; nothing typed is lost. */
  onOpenReceiving: (id: string) => void
  canConfirmWeight: boolean
}

/**
 * Everything already recorded for the chosen customer, inside the Add Goods form: orders and what each has received,
 * the goods in Turkey and their shipments. The employee chooses the exact order here, and can open any record.
 * All the customer's orders are listed, open ones first, with what each one cost, what was paid and what is left.
 */
export function CustomerGoodsContext({ customerId, chosen, onChoose, onOpenReceiving, canConfirmWeight }: Props) {
  const ctx = useCustomerReceivingContext(customerId)
  const [tab, setTab] = useState<Tab>('orders')
  const [search, setSearch] = useState('')
  const [orderFilter, setOrderFilter] = useState<OrderFilter>('ALL')
  const [goodsFilter, setGoodsFilter] = useState<'ALL' | GoodsStage>('ALL')
  const [shipmentFilter, setShipmentFilter] = useState<ShipmentFilter>('ALL')
  const [limit, setLimit] = useState(PAGE)

  const { can } = useAuth()
  const money = useCustomerOrdersList({ customerId, pageSize: 100 }, { enabled: can('orders:read') })
  const moneyOf = useMemo(() => new Map((money.data?.data ?? []).map((o) => [o.id, o])), [money.data])

  const q = search.trim().toLowerCase()
  const data = ctx.data

  const orders = useMemo(() => {
    const whole = (o: ReceivingContextOrder) =>
      orderFilter === 'ALL' || (orderFilter === 'OPEN' && !o.closed) || (orderFilter === 'COMPLETED' && o.status === 'COMPLETED')
      // An order without merchants has no stage of its own: pending while nothing arrived, received once something did.
      || (!o.closed && o.merchantOrders.length === 0 && ((orderFilter === 'PENDING' && o.direct.receivings === 0) || (orderFilter === 'RECEIVED' && o.direct.receivings > 0)))
    return (data?.orders ?? [])
      .map((o) => ({
        order: o,
        rows: o.merchantOrders.filter((mo) =>
          (whole(o) || mo.stage === orderFilter)
          && (!q || has(q, o.orderNumber, o.description, mo.merchantOrderNumber, mo.description, mo.merchant.name, mo.merchant.code, ...mo.receivingNumbers))),
      }))
      .filter(({ order: o, rows }) => rows.length > 0 || (whole(o) && (!q || has(q, o.orderNumber, o.description, ...o.direct.receivingNumbers))))
      .sort((a, b) => Number(a.order.closed) - Number(b.order.closed))
  }, [data, orderFilter, q])

  const goods = useMemo(() => (data?.goods ?? []).filter((g) =>
    (goodsFilter === 'ALL' || g.stage === goodsFilter)
    && (!q || has(q, g.receivingNumber, g.orderNumber, g.description, g.merchant?.name, g.packageBagNumber, g.externalDocumentNumber, g.goodsType, ...g.shipments.map((s) => s.shipmentNumber)))), [data, goodsFilter, q])

  const shipments = useMemo(() => (data?.shipments ?? []).filter((s) =>
    (shipmentFilter === 'ALL' || shipmentGroup(s.status) === shipmentFilter)
    && (!q || has(q, s.shipmentNumber, s.packageBagNumber, s.loadNumber, s.orderNumber, s.merchant, s.method, s.receivingNumber))), [data, shipmentFilter, q])

  if (ctx.isPending) {
    return (
      <section aria-busy aria-label="Customer goods loading" className="cgc-shell flex flex-col gap-3 p-4">
        {[0, 1, 2].map((i) => <span key={i} className="skeleton-pulse h-16 rounded-[var(--radius-md)]" />)}
      </section>
    )
  }
  if (ctx.isError || !data) {
    return (
      <section role="alert" className="cgc-shell flex items-center gap-2 p-4 text-[13px] text-[var(--color-danger-text)]">
        <AlertTriangle className="size-4 shrink-0" aria-hidden />
        <span className="flex-1">{apiErrorMessage(ctx.error, 'The customer’s orders and goods could not be loaded.')}</span>
        <button type="button" onClick={() => void ctx.refetch()} className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-semibold text-[var(--color-brand-link)] hover:bg-[var(--color-surface-muted)]">
          <RotateCw className="size-3.5" aria-hidden /> Try again
        </button>
      </section>
    )
  }

  const tabs: Array<[Tab, string, number]> = [['orders', 'Orders', data.orders.length], ['goods', 'Goods received', data.goods.length], ['shipments', 'Shipments', data.shipments.length]]
  const total = tab === 'orders' ? orders.length : tab === 'goods' ? goods.length : shipments.length
  const filtered = Boolean(q) || (tab === 'orders' ? orderFilter !== 'ALL' : tab === 'goods' ? goodsFilter !== 'ALL' : shipmentFilter !== 'ALL')

  return (
    <section className="cgc-shell flex flex-col" aria-label={`${data.customer.name}: orders and goods`}>
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border)] px-3 py-2.5">
        <div role="tablist" aria-label="Customer records" className="flex rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] p-0.5">
          {tabs.map(([k, label, n]) => (
            <button
              key={k}
              role="tab"
              type="button"
              aria-selected={tab === k}
              onClick={() => { setTab(k); setLimit(PAGE) }}
              className={cn(
                'rounded-[calc(var(--radius-md)-2px)] px-3 py-1.5 text-[12.5px] font-semibold transition-colors',
                tab === k ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-card)]' : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]',
              )}
            >
              {label} <span className="tabular-nums opacity-70">{n}</span>
            </button>
          ))}
        </div>
        <div className="relative min-w-[170px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--color-text-faint)]" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setLimit(PAGE) }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }}
            placeholder="Order, merchant, reference, bag…"
            aria-label="Filter the customer’s records"
            className="h-9 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] pr-2 pl-8 text-[13px] focus:border-[var(--color-brand-primary)] focus:shadow-[var(--shadow-focus)] focus:outline-none"
          />
        </div>
      </div>

      <div className="px-3 pt-3">
        {tab === 'orders' ? <Filters label="Order stage" options={ORDER_FILTERS} value={orderFilter} onChange={(v) => { setOrderFilter(v); setLimit(PAGE) }} />
          : tab === 'goods' ? <Filters label="Goods stage" options={GOODS_FILTERS} value={goodsFilter} onChange={(v) => { setGoodsFilter(v); setLimit(PAGE) }} />
            : <Filters label="Shipment stage" options={SHIPMENT_FILTERS} value={shipmentFilter} onChange={(v) => { setShipmentFilter(v); setLimit(PAGE) }} />}
      </div>

      <div className="flex max-h-[460px] flex-col gap-2 overflow-y-auto overscroll-contain p-3">
        {total === 0 ? (
          filtered ? <Empty icon={<Search className="size-5" />} title="Nothing matches" text="Clear the search or choose another filter." />
            : tab === 'orders' ? <Empty icon={<Boxes className="size-5" />} title="No orders yet" text="Choose “New order” above: it is made together with these goods." />
              : tab === 'goods' ? <Empty icon={<PackageCheck className="size-5" />} title="No goods received yet" text="Goods you save appear here." />
                : <Empty icon={<Ship className="size-5" />} title="No shipments yet" text="Shipments made from this customer’s goods appear here." />
        ) : tab === 'orders' ? orders.slice(0, limit).map(({ order, rows }) => (
          <OrderCard key={order.id} order={order} money={moneyOf.get(order.id)} rows={rows} goods={data.goods} chosen={chosen} onChoose={onChoose} onOpenReceiving={onOpenReceiving} />
        )) : tab === 'goods' ? goods.slice(0, limit).map((g) => (
          <GoodsRow key={g.id} g={g} customerId={customerId} canConfirmWeight={canConfirmWeight} onOpen={() => onOpenReceiving(g.id)} />
        )) : shipments.slice(0, limit).map((s) => <ShipmentRow key={s.id} s={s} />)}
        {limit < total ? (
          <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="mx-auto rounded-[var(--radius-md)] px-3 py-1.5 text-[12.5px] font-semibold text-[var(--color-brand-link)] hover:bg-[var(--color-surface-muted)]">
            Show more ({total - limit})
          </button>
        ) : null}
      </div>
    </section>
  )
}

function Filters<T extends string>({ label, options, value, onChange }: { label: string; options: Array<[T, string]>; value: T; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={cn('rg-chip', value === v && 'is-on')}>{text}</button>
      ))}
    </div>
  )
}

function Empty({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-1 py-8 text-center">
      <span className="text-[var(--color-text-faint)]" aria-hidden>{icon}</span>
      <span className="text-[13.5px] font-semibold text-[var(--color-text-primary)]">{title}</span>
      <span className="max-w-[340px] text-[12.5px] text-[var(--color-text-muted)]">{text}</span>
    </div>
  )
}

function OrderCard({ order, money, rows, goods, chosen, onChoose, onOpenReceiving }: {
  order: ReceivingContextOrder
  money?: ApiCustomerOrderListItem
  rows: ReceivingContextMerchantOrder[]
  goods: ReceivingContextGoods[]
  chosen: OrderChoice | null
  onChoose: Props['onChoose']
  onOpenReceiving: Props['onOpenReceiving']
}) {
  const [open, setOpen] = useState(false)
  const own = goods.filter((g) => g.customerOrderId === order.id)
  const d = order.direct
  const orderHref = useHref(`/customer-orders/${order.id}/workspace`)
  return (
    <article className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]" data-testid={`order-${order.orderNumber}`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 bg-[var(--color-surface-muted)] px-3 py-2 text-left transition-colors hover:bg-[var(--color-surface-hover)]">
        <ChevronDown className={cn('size-4 shrink-0 text-[var(--color-text-muted)] transition-transform', !open && '-rotate-90')} aria-hidden />
        <span className="font-[var(--font-mono)] text-[13px] font-bold">{order.orderNumber}</span>
        {order.closed ? <StatusBadge label={order.status === 'CANCELLED' ? 'Cancelled' : 'Completed'} variant={order.status === 'CANCELLED' ? 'neutral' : 'success'} /> : null}
        <span dir="auto" className="min-w-0 flex-1 truncate text-[12.5px] text-[var(--color-text-secondary)]">{order.description}</span>
        {order.expectedCompletionDate ? <span className="shrink-0 text-[12px] text-[var(--color-text-muted)]">Due {formatDate(order.expectedCompletionDate)}</span> : null}
      </button>
      {money ? <OrderMoneyLine order={money} /> : null}
      {open ? (
        <div className="rg-step-body flex flex-col gap-1.5 border-t border-[var(--color-border)] px-3 py-2.5 text-[12.5px]">
          {own.length === 0 ? <span className="text-[var(--color-text-muted)]">No goods received for this order yet.</span> : own.map((g) => (
            <button key={g.id} type="button" onClick={() => onOpenReceiving(g.id)} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[var(--radius-sm)] px-2 py-1.5 text-left hover:bg-[var(--color-surface-muted)]">
              <span className="font-[var(--font-mono)] font-semibold text-[var(--color-brand-link)]">{g.receivingNumber}</span>
              <span className="tabular-nums">{g.pieces} pieces · {fmtKg(g.weightKg) ?? 'no weight'}</span>
              <StatusBadge label={GOODS_STAGE[g.stage].label} variant={GOODS_STAGE[g.stage].variant} />
              {g.shipments.map((s) => <span key={s.id} className="text-[var(--color-text-muted)]">{s.shipmentNumber} · {s.method}</span>)}
            </button>
          ))}
          <a href={orderHref} target="_blank" rel="noreferrer" className="inline-flex w-fit items-center gap-1 px-2 font-semibold text-[var(--color-brand-link)] hover:underline">Open the order in a new tab <ArrowUpRight className="size-3.5" aria-hidden /></a>
        </div>
      ) : null}
      <ul className="divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">
        {rows.map((mo) => {
          const st = MO_STAGE[mo.stage]
          const r = mo.received
          return (
            <Choice
              key={mo.id}
              testId={`mo-${mo.merchantOrderNumber}`}
              chosen={chosen?.type === 'MERCHANT_ORDER' && chosen.id === mo.id}
              // Already received or shipped: choosing it again could count the goods twice, so it needs a second click.
              warning={order.status === 'CANCELLED' ? null : mo.stage === 'SHIPPED' ? 'Already shipped.' : mo.stage === 'RECEIVED' ? 'Already received.' : order.closed ? 'The order is completed.' : undefined}
              disabled={order.status === 'CANCELLED'}
              onChoose={() => onChoose(merchantOrderChoice(order, mo))}
            >
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span dir="auto" className="text-[13.5px] font-semibold">{mo.merchant.name}</span>
                <span className="font-[var(--font-mono)] text-[12px] text-[var(--color-text-muted)]">{mo.merchantOrderNumber}</span>
                <StatusBadge label={st.label} variant={st.variant} />
              </span>
              <span className="mt-0.5 block text-[12.5px] text-[var(--color-text-secondary)]">
                {[mo.description, r.receivings > 0 ? `Received ${r.pieces} pieces${r.weightKg ? `, ${fmtKg(r.weightKg)}` : ''}` : st.hint, mo.stage === 'PENDING' && mo.expectedArrivalDate ? `expected ${formatDate(mo.expectedArrivalDate)}` : null].filter(Boolean).join(' · ')}
                {r.missingWeight > 0 ? <b className="text-[var(--color-warning-text)]"> · {r.missingWeight} without weight</b> : null}
              </span>
            </Choice>
          )
        })}
        {order.closed ? null : (
          <Choice testId={`link-order-${order.orderNumber}`} chosen={chosen?.type === 'ORDER' && chosen.id === order.id} onChoose={() => onChoose(orderChoice(order))}>
            <span className="text-[13.5px] font-semibold">{order.merchantOrders.length ? 'Other goods of this order' : 'Goods of this order'}</span>
            <span className="mt-0.5 block text-[12.5px] text-[var(--color-text-secondary)]">
              {d.receivings > 0 ? `Received ${d.pieces} pieces${d.weightKg ? `, ${fmtKg(d.weightKg)}` : ''}` : 'Nothing received yet'}
              {d.missingWeight > 0 ? <b className="text-[var(--color-warning-text)]"> · {d.missingWeight} without weight</b> : null}
            </span>
          </Choice>
        )}
      </ul>
    </article>
  )
}

function OrderMoneyLine({ order }: { order: ApiCustomerOrderListItem }) {
  const rows = orderMoneyRows(order)
  const waiting = goodsToConfirm(order)
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-0.5 border-t border-[var(--color-border)] px-3 py-1.5 text-[12.5px] tabular-nums" data-testid="order-money">
      {rows.map((m) => (
        <span key={m.code} className="flex flex-wrap gap-x-4">
          <span>Total <b>{formatMoney(m.total, m.code)}</b></span>
          <span>Paid <b>{formatMoney(m.paid, m.code)}</b></span>
          <span className={Number(m.left) > 0 ? 'text-[var(--color-danger-text)]' : 'text-[var(--color-success-text)]'}>Left <b>{formatMoney(m.left, m.code)}</b></span>
        </span>
      ))}
      {waiting ? <span className="text-[var(--color-warning-text)]">Goods {waiting} not confirmed yet</span> : rows.length === 0 ? <span className="text-[var(--color-text-muted)]">Nothing charged yet</span> : null}
    </div>
  )
}

function Choice({ chosen, warning, disabled, onChoose, testId, children }: { chosen: boolean; warning?: string | null; disabled?: boolean; onChoose: () => void; testId: string; children: ReactNode }) {
  const [confirming, setConfirming] = useState(false)
  return (
    <li className={cn('flex flex-col gap-2 px-3 py-2.5 transition-colors sm:flex-row sm:items-center', chosen && 'bg-[var(--accent-ops-bg)]')} data-testid={testId}>
      <div className="min-w-0 flex-1">{children}</div>
      {disabled ? null : confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12.5px] font-medium text-[var(--color-warning-text)]">{warning} Is this an extra delivery?</span>
          <button type="button" className="rg-chip" onClick={onChoose}>Yes, use it</button>
          <button type="button" className="rg-chip" onClick={() => setConfirming(false)}>No</button>
        </div>
      ) : (
        <button type="button" aria-pressed={chosen} onClick={() => (warning && !chosen ? setConfirming(true) : onChoose())} className={cn('rg-use', chosen && 'is-on', warning && !chosen && 'is-quiet')}>
          {chosen ? <><Check className="size-3.5" aria-hidden />Chosen</> : 'Receive for this'}
        </button>
      )}
    </li>
  )
}

function GoodsRow({ g, customerId, canConfirmWeight, onOpen }: { g: ReceivingContextGoods; customerId: string; canConfirmWeight: boolean; onOpen: () => void }) {
  const st = GOODS_STAGE[g.stage]
  const [editing, setEditing] = useState(false)
  const [weight, setWeight] = useState('')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const { showToast } = useApp()

  const save = async () => {
    const parsed = parseWeightInput(weight)
    if (!parsed) { setErr(weightInputError(weight)); return }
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
    <div className="cgc-row" data-testid={`goods-${g.receivingNumber}`}>
      <button type="button" onClick={onOpen} className="block w-full text-left" aria-label={`Open ${g.receivingNumber}`}>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-[var(--font-mono)] text-[13px] font-semibold text-[var(--color-brand-link)]">{g.receivingNumber}</span>
          <StatusBadge label={st.label} variant={st.variant} />
          {g.shared ? <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--color-text-secondary)]"><Users className="size-3.5" aria-hidden />Shared carton</span> : null}
          <span className="ml-auto text-[12px] text-[var(--color-text-muted)]">{formatDate(g.receivedAt)}</span>
        </span>
        <span dir="auto" className="mt-1 block truncate text-[13px] text-[var(--color-text-primary)]">{[g.merchant?.name, g.description].filter(Boolean).join(' · ')}</span>
        <span className="mt-0.5 block text-[12.5px] tabular-nums text-[var(--color-text-secondary)]">
          {[
            g.orderNumber ?? 'No order',
            g.parcels != null ? cartons(g.parcels) : null,
            g.parcelNumbers ? (g.parcelNumbers.from === g.parcelNumbers.to ? `#${g.parcelNumbers.from}` : `#${g.parcelNumbers.from}–#${g.parcelNumbers.to}`) : null,
            `${g.pieces} pieces`, fmtKg(g.weightKg) ?? 'no weight yet',
            g.packageBagNumber ? `Bag ${g.packageBagNumber}` : null,
            g.externalDocumentNumber ? `Doc ${g.externalDocumentNumber}` : null,
            ...g.shipments.map((s) => [s.shipmentNumber, s.method, s.loadNumber].filter(Boolean).join(' ')),
          ].filter(Boolean).join(' · ')}
        </span>
      </button>
      {g.canConfirmWeight && canConfirmWeight ? (
        editing ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="w-32">
              <input
                autoFocus
                inputMode="decimal"
                aria-label={`Weight in kg for ${g.receivingNumber}`}
                value={weight}
                onChange={(e) => { setWeight(e.target.value); setErr(null) }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void save() } if (e.key === 'Escape') { e.preventDefault(); e.nativeEvent.stopImmediatePropagation(); setEditing(false) } }}
                placeholder="kg"
                className="h-9 rounded-[var(--radius-md)] border border-[var(--color-border)] px-2.5 text-[13px] tabular-nums focus:border-[var(--color-brand-primary)] focus:outline-none"
              />
            </span>
            <button type="button" disabled={saving} onClick={() => void save()} className="rg-use">{saving ? 'Saving…' : 'Save weight'}</button>
            <button type="button" onClick={() => setEditing(false)} className="rg-chip">Cancel</button>
            {err ? <span role="alert" className="text-[12px] text-[var(--color-danger-text)]">{err}</span> : null}
          </div>
        ) : (
          <button type="button" onClick={() => setEditing(true)} className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-semibold text-[var(--color-brand-link)] hover:underline">
            <Scale className="size-3.5" aria-hidden /> Record the weight
          </button>
        )
      ) : null}
    </div>
  )
}

function ShipmentRow({ s }: { s: ReceivingContextShipment }) {
  const [open, setOpen] = useState(false)
  const href = useHref(`/shipments/${s.id}`)
  const Icon = METHOD_ICON[s.method as keyof typeof METHOD_ICON] ?? Ship
  const facts: Array<[string, string | null]> = [
    ['Order', s.orderNumber], ['Goods', s.receivingNumber], ['Merchant', s.merchant], ['Load', s.loadNumber],
    ['Bag', s.packageBagNumber], ['Created', formatDate(s.createdAt)],
  ]
  return (
    <div className="cgc-row" data-testid={`shipment-${s.shipmentNumber}`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-left">
        <span className="font-[var(--font-mono)] text-[13px] font-semibold text-[var(--color-brand-link)]">{s.shipmentNumber}</span>
        <span className="inline-flex items-center gap-1 text-[12.5px] font-bold"><Icon className="size-3.5" aria-hidden />{s.method}</span>
        <StatusBadge label={words(s.status)} variant={s.status === 'DELIVERED' ? 'success' : 'info'} />
        <span className="text-[12.5px] tabular-nums text-[var(--color-text-secondary)]">{[cartons(s.parcels), fmtKg(s.weightKg), s.merchant, s.orderNumber].filter(Boolean).join(' · ')}</span>
        <ChevronDown className={cn('ml-auto size-4 text-[var(--color-text-muted)] transition-transform', !open && '-rotate-90')} aria-hidden />
      </button>
      {open ? (
        <div className="rg-step-body mt-2 border-t border-[var(--color-border)] pt-2 text-[12.5px]">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
            {facts.map(([k, v]) => <div key={k}><dt className="text-[var(--color-text-muted)]">{k}</dt><dd className="font-semibold">{v ?? '—'}</dd></div>)}
          </dl>
          <a href={href} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 font-semibold text-[var(--color-brand-link)] hover:underline">Open the shipment in a new tab <ArrowUpRight className="size-3.5" aria-hidden /></a>
        </div>
      ) : null}
    </div>
  )
}
