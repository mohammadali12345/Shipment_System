import { totalMoney } from '../../lib/byCustomer'
import { splitCollection } from '../../lib/collectionAmounts'
import { CustomerText } from '../../components/shared/CustomerText'
import { customerLabel } from '../../lib/customerLabel'
import { useState } from 'react'
import { CheckCircle2, MapPin, Navigation, Package, Phone, Truck } from 'lucide-react'
import type { ApiDeliveryListItem } from '../../api/types'
import { Segmented } from '../../components/ui/Segmented'
import { cn } from '../../lib/cn'
import { formatCartons } from '../../lib/cartons'
import { compareDecimalStrings, formatDate, formatDateTime, formatMoney, formatWeight } from '../../lib/formatters'

interface DriverJobList {
  jobs: ApiDeliveryListItem[]
  /** How many there are in all (the count on the tab). */
  total: number
  /** Why the list may be missing something: not loaded, or a saved copy. */
  problem: string | null
}

interface DriverDeliveryCardsProps {
  todo: DriverJobList
  done: DriverJobList & { hasMore: boolean; onMore: () => void }
  onStatus: (id: string, status: 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED') => void
  onCollect: (delivery: ApiDeliveryListItem) => void
  onFailed: (id: string) => void
  onDelay: (delivery: ApiDeliveryListItem) => void
  busy?: boolean
}

type Tab = 'todo' | 'done'

/** Big, thumb-sized buttons. Every action a driver needs is one tap on the card. */
const BTN = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-[var(--radius-md)] px-4 text-[14px] font-bold transition-[transform,background-color] active:scale-[0.98] disabled:opacity-50 motion-reduce:transform-none'
const BTN_PRIMARY = `${BTN} w-full bg-[var(--color-action)] text-[var(--color-text-inverse)]`
const BTN_OUTLINE = `${BTN} flex-1 border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-primary)]`

const STEPS = [
  { key: 'ASSIGNED', label: 'Assigned' },
  { key: 'OUT_FOR_DELIVERY', label: 'On the way' },
  { key: 'DELIVERED', label: 'Delivered' },
] as const

function Steps({ status }: { status: string }) {
  const at = Math.max(0, STEPS.findIndex((s) => s.key === status))
  return (
    <ol className="flex items-center gap-1.5" aria-label="Delivery progress">
      {STEPS.map((s, i) => (
        <li key={s.key} className="flex flex-1 flex-col gap-1">
          <span
            className={cn(
              'h-1.5 rounded-full transition-colors duration-300',
              i <= at && 'step-bar',
              i <= at ? 'bg-[var(--color-brand-link)]' : 'bg-[var(--color-border)]',
            )}
          />
          <span className={cn('text-[10.5px] font-semibold', i === at ? 'text-[var(--color-text-primary)]' : 'text-[var(--color-text-faint)]')}>
            {s.label}
          </span>
        </li>
      ))}
    </ol>
  )
}

function directionsUrl(d: ApiDeliveryListItem): string {
  const q = [d.deliveryAddressSnapshot, d.area?.name, 'Lebanon'].filter(Boolean).join(', ')
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`
}

const hasMoney = (v: string | undefined) => compareDecimalStrings(v ?? '0', '0') > 0
const leftText = (left: string | undefined, code: string) => (hasMoney(left) ? `${formatMoney(left!, code)} left` : 'Paid')

/** What all open jobs ask the driver to collect, shipping and goods apart (shipping is paid first, as the server does). */
function ToCollect({ jobs }: { jobs: ApiDeliveryListItem[] }) {
  const parts = jobs.map((d) => ({ code: d.currency.code, total: d.driverCard?.toCollect ?? d.remainingAtDoor ?? d.remaining, ...splitCollection(d.driverCard?.toCollect ?? '0', d.driverCard?.shippingLeft ?? null, d.driverCard?.total ?? '0') }))
  const sum = (key: 'total' | 'shipping' | 'goods') => {
    const rows = totalMoney(parts.map((p) => ({ amount: p[key], currency: p.code })))
    return rows.length ? rows.map((r) => formatMoney(r.amount, r.currency)).join(' + ') : formatMoney('0')
  }
  const customers = new Set(jobs.map((d) => d.customer?.id)).size
  return (
    <dl className="ui-card grid grid-cols-2 gap-3 p-4 text-[12px] sm:grid-cols-4" aria-label="All open jobs">
      {[['Jobs to deliver', `${jobs.length} for ${customers} customer${customers === 1 ? '' : 's'}`], ['Collect in total', sum('total')], ['For shipping', sum('shipping')], ['For goods', sum('goods')]].map(([label, value]) => (
        <div key={label}><dt className="text-[var(--color-text-muted)]">{label}</dt><dd className="mt-0.5 text-[15px] font-bold tabular-nums">{value}</dd></div>
      ))}
    </dl>
  )
}

function JobCard({
  d, onStatus, onCollect, onFailed, onDelay, busy,
}: { d: ApiDeliveryListItem } & Omit<DriverDeliveryCardsProps, 'todo' | 'done'>) {
  const code = d.currency.code
  const phone = d.customerPhoneSnapshot ?? d.customer?.phone ?? ''
  const hasAddress = Boolean(d.deliveryAddressSnapshot || d.area?.name)
  // P0-2: shipping already paid at the office is not asked for again at the door.
  const atDoor = d.remainingAtDoor ?? d.remaining
  const officePaid = d.officeCredit && compareDecimalStrings(d.officeCredit, '0') > 0 ? d.officeCredit : null
  const depositPaid = d.depositCredit && compareDecimalStrings(d.depositCredit, '0') > 0 ? d.depositCredit : null
  const left = compareDecimalStrings(atDoor, '0') > 0
  const out = d.deliveryStatus === 'OUT_FOR_DELIVERY'
  const failed = d.deliveryStatus === 'FAILED'
  const held = d.deliveryStatus === 'DELAYED' || d.deliveryStatus === 'RESCHEDULED'
  const earning = d.driverEarningAmount ?? '0'
  // The office's collection decision: ONE amount for the driver (driverCard comes only on driver accounts).
  const card = d.driverCard
  const toCollect = card?.toCollect ?? atDoor
  const mustCollectFirst = Boolean(card?.mustCollect && compareDecimalStrings(toCollect, '0') > 0)
  // Goods leave the depot only through a handover: until then the job cannot be started.
  const goods = d.goods
  const waiting = Boolean(goods?.pickUpAtDepot) && !out
  const cartonText = !goods ? '' : goods.count < goods.cartons.length ? `${goods.count} of ${goods.cartons.length} cartons` : `${goods.count} carton${goods.count === 1 ? '' : 's'} (#${formatCartons(goods.cartons)})`
  const noCollect = card?.instruction === 'NONE_ON_ACCOUNT'

  return (
    <article className="ui-card panel-enter flex flex-col gap-3.5 p-4 shadow-[var(--shadow-card)]" aria-label={`Delivery for ${customerLabel(d.customer, 'customer')}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[17px] leading-snug font-bold text-[var(--color-text-primary)]"><CustomerText customer={d.customer} fallback="Customer" /></h3>
          <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-[var(--color-text-muted)]">
            <Package className="size-3.5 shrink-0" aria-hidden />
            {d.deliveryNumber ? `${d.deliveryNumber} · ` : ''}{d.shipment?.shipmentNumber ?? '—'}
            {d.shipment?.packageBagNumber ? ` · bag ${d.shipment.packageBagNumber}` : ''}
            {d.shipment?.parcels ? ` · ${d.shipment.parcels} carton${d.shipment.parcels === 1 ? '' : 's'}` : ''}
            {d.shipment && Number(d.shipment.weightKg) > 0 ? ` · ${formatWeight(d.shipment.weightKg)}` : ''}
          </p>
        </div>
        {failed ? (
          <span className="shrink-0 rounded-full bg-[var(--color-danger-bg)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--color-danger-text)]">Failed</span>
        ) : held ? (
          <span className="shrink-0 rounded-full bg-[var(--color-warning-bg)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--color-warning-text)]">
            {d.deliveryStatus === 'RESCHEDULED' ? 'Moved' : 'Delayed'}
          </span>
        ) : null}
      </div>

      {goods && !failed ? (
        <p className={cn('flex items-center gap-2 rounded-[var(--radius-md)] px-3 py-2 text-[13px] font-semibold', waiting ? 'bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]' : 'bg-[var(--color-surface-muted)]')} data-testid="driver-goods">
          <Package className="size-4 shrink-0" aria-hidden />
          {waiting ? `Pick up at the depot first: ${cartonText}` : goods.withDriver ? `With you: ${cartonText}` : cartonText}
        </p>
      ) : null}

      {!failed ? <Steps status={d.deliveryStatus} /> : null}

      <div className="flex gap-2">
        {phone ? (
          <a href={`tel:${phone}`} className={BTN_OUTLINE} aria-label={`Call ${customerLabel(d.customer, 'customer')}`}>
            <Phone className="size-4" aria-hidden /> Call
          </a>
        ) : null}
        {hasAddress ? (
          <a href={directionsUrl(d)} target="_blank" rel="noreferrer" className={BTN_OUTLINE} aria-label="Open directions in Maps">
            <Navigation className="size-4" aria-hidden /> Directions
          </a>
        ) : null}
      </div>

      <p className="flex items-start gap-2 text-[13px] text-[var(--color-text-secondary)]">
        <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>{[d.deliveryAddressSnapshot, d.area?.name].filter(Boolean).join(' · ') || 'No address saved. Call the customer.'}{d.customer?.locationNotes ? ` — ${d.customer.locationNotes}` : ''}</span>
      </p>
      {d.notes ? <p className="rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] px-3 py-2 text-[13px]">Note: {d.notes}</p> : null}

      {card ? (
        <div className={cn('rounded-[var(--radius-md)] px-3.5 py-3', compareDecimalStrings(toCollect, '0') > 0 ? 'bg-[var(--color-warning-bg)]' : 'bg-[var(--color-success-bg)]')}>
          <p className="text-[12px] font-semibold text-[var(--color-text-secondary)]">{noCollect ? 'Do not collect' : compareDecimalStrings(toCollect, '0') > 0 ? 'Collect now' : 'Nothing to collect'}</p>
          <p className="text-[1.8rem] leading-tight font-bold tabular-nums text-[var(--color-text-primary)]" data-testid="driver-to-collect">{formatMoney(toCollect, code)}</p>
          <dl className="mt-1 grid grid-cols-2 gap-x-3 text-[12px] text-[var(--color-text-secondary)]">
            {card.shipping != null ? <><dt>Shipping</dt><dd className="text-right tabular-nums">{leftText(card.shippingLeft, code)}</dd></> : null}
            {hasMoney(card.goodsPaid) || hasMoney(card.goodsLeft) ? <><dt>Goods</dt><dd className="text-right tabular-nums">{leftText(card.goodsLeft, code)}</dd></> : null}
            <dt>Total</dt><dd className="text-right tabular-nums">{formatMoney(card.total, code)}</dd>
            <dt>Already paid</dt><dd className="text-right tabular-nums">{formatMoney(card.alreadyPaid, code)}</dd>
          </dl>
          {hasMoney(card.goodsLeft) && !card.goodsAsked && !noCollect ? <p className="mt-1 text-[12px]" data-testid="goods-not-asked">The goods are not paid yet, but the office has not asked you to collect that money. Call the office if the customer wants to pay it.</p> : null}
          {card.note ? <p className="mt-1 text-[12px] font-semibold text-[var(--color-text-primary)]">{card.note}</p> : null}
          {Number.parseFloat(earning) > 0 ? <p className="mt-0.5 text-[12px] text-[var(--color-success-text)]">Your earning for this job: {formatMoney(earning, code)}</p> : null}
        </div>
      ) : (
      <div className={cn('rounded-[var(--radius-md)] px-3.5 py-3', left ? 'bg-[var(--color-warning-bg)]' : 'bg-[var(--color-success-bg)]')}>
        <p className="text-[12px] font-semibold text-[var(--color-text-secondary)]">{left ? 'Customer still owes' : 'Customer has paid'}</p>
        <p className="text-[1.6rem] leading-tight font-bold tabular-nums text-[var(--color-text-primary)]">
          {left ? formatMoney(atDoor, code) : formatMoney(d.amountDue, code)}
        </p>
        {officePaid ? <p className="mt-0.5 text-[12px] text-[var(--color-text-secondary)]">{formatMoney(officePaid, code)} already paid at the office. Do not collect it again.</p> : null}
        {depositPaid ? <p className="mt-0.5 text-[12px] text-[var(--color-text-secondary)]">{formatMoney(depositPaid, code)} paid from the customer's deposit. Do not collect it again.</p> : null}
        {Number.parseFloat(earning) > 0 ? <p className="mt-0.5 text-[12px] text-[var(--color-success-text)]">Your earning for this job: {formatMoney(earning, code)}</p> : null}
      </div>
      )}

      {held ? (
        <p className="rounded-[var(--radius-md)] bg-[var(--color-warning-bg)] px-3 py-2 text-[13px] text-[var(--color-warning-text)]">
          {d.deliveryStatus === 'RESCHEDULED' && d.rescheduledFor ? `Planned for ${formatDate(d.rescheduledFor)}. ` : ''}
          {d.exceptionReason ? `Reason: ${d.exceptionReason}.` : ''}
        </p>
      ) : null}

      {failed ? (
        <p className="rounded-[var(--radius-md)] bg-[var(--color-danger-bg)] px-3 py-2 text-[13px] text-[var(--color-danger-text)]">
          {d.failureReason ? `Reason: ${d.failureReason}. ` : ''}{goods?.withDriver ? `Bring ${cartonText} back to the depot. ` : ''}The office will choose what happens next.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {!out ? (
            <button type="button" className={BTN_PRIMARY} disabled={busy || waiting} onClick={() => onStatus(d.id, 'OUT_FOR_DELIVERY')}>
              <Truck className="size-5" aria-hidden /> {waiting ? 'Waiting for the depot' : 'Start delivery'}
            </button>
          ) : (card ? compareDecimalStrings(toCollect, '0') > 0 : left) ? (
            <>
              <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => onCollect(d)}>{card?.partialAllowed ? 'Collect (full or part)' : 'Collect payment'}</button>
              <button type="button" className={BTN_OUTLINE} disabled={busy || mustCollectFirst} title={mustCollectFirst ? 'Collect first, or call the office' : undefined} onClick={() => onStatus(d.id, 'DELIVERED')}>Mark delivered</button>
            </>
          ) : (
            <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => onStatus(d.id, 'DELIVERED')}>
              <CheckCircle2 className="size-5" aria-hidden /> Mark delivered
            </button>
          )}
          {out ? (
            <button type="button" className={cn(BTN, 'text-[var(--color-danger-text)]')} disabled={busy} onClick={() => onFailed(d.id)}>
              Could not deliver
            </button>
          ) : null}
          {d.deliveryStatus === 'ASSIGNED' || out ? (
            <button type="button" className={BTN_OUTLINE} disabled={busy} onClick={() => onDelay(d)}>
              Delay this job
            </button>
          ) : null}
        </div>
      )}
    </article>
  )
}

function DoneRow({ d, onCollect, busy }: { d: ApiDeliveryListItem } & Pick<DriverDeliveryCardsProps, 'onCollect' | 'busy'>) {
  const code = d.currency.code
  const left = d.driverCard?.toCollect ?? d.remainingAtDoor ?? d.remaining
  const collected = d.driverCard?.collected ?? d.amountCollected
  const closed = d.deliveryStatus !== 'DELIVERED'
  const paid = compareDecimalStrings(left, '0') <= 0
  const earning = d.driverEarningAmount ?? '0'
  return (
    <li className="ui-card flex items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="text-[14px] font-semibold text-[var(--color-text-primary)]"><CustomerText customer={d.customer} fallback="Customer" /></p>
        <p className="text-[12px] text-[var(--color-text-muted)]">
          {[d.shipment?.shipmentNumber, d.shipment ? `${d.shipment.parcels} carton${d.shipment.parcels === 1 ? '' : 's'}` : null, d.shipment && Number(d.shipment.weightKg) > 0 ? formatWeight(d.shipment.weightKg) : null].filter(Boolean).join(' · ')}
        </p>
        <p className="text-[12px] text-[var(--color-text-muted)]">{closed ? `${d.deliveryStatus === 'RETURNED' ? 'Returned' : 'Cancelled'}${d.exceptionReason ? `: ${d.exceptionReason}` : ''}` : d.deliveredAt ? `Delivered ${formatDateTime(d.deliveredAt)}` : 'Delivered'}</p>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-[11.5px] text-[var(--color-text-muted)]">Collected</p>
        <p className="text-[14px] font-bold tabular-nums">{formatMoney(collected, code)}</p>
        {closed ? null : (
          <p className={cn('text-[11.5px] font-semibold', paid ? 'text-[var(--color-success-text)]' : 'text-[var(--color-warning-text)]')}>
            {!paid ? `${formatMoney(left, code)} left` : d.driverCard?.instruction === 'NONE_ON_ACCOUNT' ? 'Not to collect' : 'Nothing left'}
          </p>
        )}
        {Number(earning) > 0 && !closed ? <p className="text-[11.5px] text-[var(--color-text-muted)]">Earned {formatMoney(earning, code)}</p> : null}
        {!closed && !paid && d.driverCard?.instruction !== 'NONE_ON_ACCOUNT' ? <button type="button" className={cn(BTN_OUTLINE, 'mt-1.5')} disabled={busy} onClick={() => onCollect(d)}>Collect the rest</button> : null}
      </div>
    </li>
  )
}

/** The driver's job list: what to do now, and what is finished. */
export function DriverDeliveryCards(props: DriverDeliveryCardsProps) {
  const [tab, setTab] = useState<Tab>('todo')
  const list = tab === 'todo' ? props.todo : props.done
  const shown = list.jobs

  return (
    <section className="flex flex-col gap-3" aria-label="My jobs">
      <Segmented<Tab>
        label="My jobs"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'todo', label: 'To do', count: props.todo.total },
          { value: 'done', label: 'Done', count: props.done.total },
        ]}
      />
      {list.problem ? <p role="alert" className="rounded-[var(--radius-md)] bg-[var(--color-warning-bg)] px-3 py-2 text-[13px] text-[var(--color-warning-text)]">{list.problem}</p> : null}
      {shown.length === 0 && list.problem ? null : shown.length === 0 ? (
        <p className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-8 text-center text-[14px] text-[var(--color-text-muted)]">
          {tab === 'todo' ? 'Nothing to deliver right now. New jobs appear here when the office gives them to you.' : 'No finished deliveries yet.'}
        </p>
      ) : tab === 'todo' ? (
        <div key="todo" className="stagger-in flex flex-col gap-4">
          <ToCollect jobs={shown} />
          {shown.map((d) => (
            <JobCard key={d.id} d={d} onStatus={props.onStatus} onCollect={props.onCollect} onFailed={props.onFailed} onDelay={props.onDelay} busy={props.busy} />
          ))}
        </div>
      ) : (
        <ul key="done" className="stagger-in flex flex-col gap-2">
          {shown.map((d) => <DoneRow key={d.id} d={d} onCollect={props.onCollect} busy={props.busy} />)}
          {props.done.hasMore ? <li><button type="button" className={cn(BTN_OUTLINE, 'w-full')} onClick={props.done.onMore}>Show older ({props.done.total - shown.length} more)</button></li> : null}
        </ul>
      )}
    </section>
  )
}
