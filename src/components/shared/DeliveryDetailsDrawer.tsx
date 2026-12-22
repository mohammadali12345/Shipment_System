import { CustomerMoneyStrip } from '../customers/CustomerMoneyStrip'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { useDelivery } from '../../hooks/queries/useDeliveries'
import { apiDeliveryStatusMap, apiPaymentStatusMap, mapApiStatus } from '../../lib/apiStatusMaps'
import { formatCartons } from '../../lib/cartons'
import { collectionAmounts, shownPaymentStatus } from '../../lib/collectionAmounts'
import { customerLabel } from '../../lib/customerLabel'
import { formatDate, formatDateTime, formatMoney, formatWeight, isPositiveDecimal } from '../../lib/formatters'
import { RightDrawer } from '../ui/RightDrawer'
import { TableSkeleton } from '../ui/Skeleton'
import { StatusBadge } from '../ui/StatusBadge'
import { CustomerText } from './CustomerText'

const INSTRUCTION: Record<string, string> = { FULL: 'Collect in full', PARTIAL_ALLOWED: 'Part payment allowed', NONE_ON_ACCOUNT: 'Do not collect (on account)', SPECIAL_AMOUNT: 'Special amount' }

/** Everything about one delivery in one place: customer, goods, driver, dates, and every payment. Read only. */
export function DeliveryDetailsDrawer({ deliveryId, onClose }: { deliveryId: string | null; onClose: () => void }) {
  const { data: d, error } = useDelivery(deliveryId ?? undefined)
  return (
    <RightDrawer open={deliveryId !== null} onClose={onClose} width="wide" title={d ? customerLabel(d.customer, 'Delivery') : 'Delivery'} subtitle={d ? [d.deliveryNumber, d.shipment?.shipmentNumber, d.load?.loadNumber].filter(Boolean).join(' · ') : undefined}>
      {!d ? (error ? <p role="alert" className="text-[13px] text-[var(--color-danger-text)]">{apiErrorMessage(error, 'The delivery could not be loaded.')}</p> : <TableSkeleton rows={6} cols={2} />) : <Details d={d} />}
    </RightDrawer>
  )
}

function Details({ d }: { d: NonNullable<ReturnType<typeof useDelivery>['data']> }) {
  const code = d.currency.code
  const m = (v: string | null | undefined) => formatMoney(v ?? '0', code)
  const status = mapApiStatus(apiDeliveryStatusMap, d.deliveryStatus)
  const payment = mapApiStatus(apiPaymentStatusMap, shownPaymentStatus(d))
  const a = collectionAmounts(d)
  const c = d.collection
  const reason = d.exceptionReason ?? d.failureReason
  const collections = d.collections ?? []
  return (
    <div className="flex flex-col gap-5 text-[13px]">
      <div className="flex flex-wrap gap-2"><StatusBadge label={status.label} variant={status.variant} /><StatusBadge label={payment.label} variant={payment.variant} /></div>

      <Block title="Money">
        <Row label="Shipping cost">{m(d.amountDue)}</Row>
        <Row label="Collected at the door">{m(c?.collectedTotal ?? d.amountCollected)}</Row>
        {isPositiveDecimal(c?.goodsCollected) ? <Row label="of which for the goods">{m(c?.goodsCollected)}</Row> : null}
        {isPositiveDecimal(d.officeCredit) ? <Row label="Paid at the office">{m(d.officeCredit)}</Row> : null}
        {isPositiveDecimal(d.depositCredit) ? <Row label="From the customer's deposit">{m(d.depositCredit)}</Row> : null}
        <Row label="Shipping still unpaid">{m(a.shippingLeft)}</Row>
        {isPositiveDecimal(c?.goodsLeft) ? <Row label="Goods still unpaid">{m(c?.goodsLeft)}</Row> : null}
        <Row label="What the driver collects">{c?.instruction ? INSTRUCTION[c.instruction] : 'Shipping only'}{c?.reason ? ` · ${c.reason}` : ''}</Row>
        <Row label="To collect now" strong>{m(a.toCollect)}</Row>
        <Row label="Driver's earning">{d.driverEarningAmount ? m(d.driverEarningAmount) : 'Not set'}</Row>
      </Block>

      {d.customer ? <CustomerMoneyStrip customerId={d.customer.id} title="All money of this customer" /> : null}

      <section>
        <h3 className="mb-2 text-[14px] font-semibold">Payments ({collections.length})</h3>
        {collections.length === 0 ? <p className="text-[var(--color-text-muted)]">No payment was collected at the door.</p> : (
          <ul className="flex flex-col gap-2">
            {collections.map((p) => (
              <li key={p.id} className={`rounded border border-[var(--color-border)] p-3 ${p.reversedAt ? 'opacity-60' : ''}`}>
                <div className="flex justify-between gap-3"><b>{p.collectionNumber}{p.reversedAt ? ' · reversed, not counted' : ''}</b><b className={`tabular-nums ${p.reversedAt ? 'line-through' : ''}`}>{formatMoney(p.amount, p.currency.code)}</b></div>
                <p className="text-[12px] text-[var(--color-text-muted)]">{[formatDateTime(p.collectedAt), p.paymentMethod, p.createdBy?.name ? `recorded by ${p.createdBy.name}` : null, p.receivedInto?.kind === 'CASHBOX' ? `into ${p.receivedInto.name}` : p.receivedInto ? 'held by the driver until the hand over' : null].filter(Boolean).join(' · ')}</p>
                <p className="text-[12px]">{[isPositiveDecimal(p.forShipping) ? `Shipping ${m(p.forShipping)}` : null, isPositiveDecimal(p.forGoods) ? `Goods ${m(p.forGoods)}` : null, isPositiveDecimal(p.advance) ? `Customer's advance ${m(p.advance)}` : null].filter(Boolean).join(' · ')}</p>
                {p.notes || p.reference ? <p className="text-[12px]">{[p.reference, p.notes].filter(Boolean).join(' · ')}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Block title="Customer and goods">
        <Row label="Customer">{d.customer ? <Link className="text-[var(--color-brand-link)] hover:underline" to={`/customers/${d.customer.id}`}><CustomerText customer={d.customer} /></Link> : '—'}</Row>
        <Row label="Phone">{d.customerPhoneSnapshot ?? d.customer?.phone ?? '—'}</Row>
        <Row label="Address">{[d.deliveryAddressSnapshot, d.area?.name].filter(Boolean).join(' · ') || '—'}</Row>
        <Row label="Shipment">{d.shipment ? <Link className="text-[var(--color-brand-link)] hover:underline" to={`/shipments/${d.shipment.id}`}>{d.shipment.shipmentNumber}</Link> : '—'}</Row>
        <Row label="Cartons">{d.shipment?.parcels ?? '—'}</Row>
        <Row label="Weight">{formatWeight(d.shipment?.weightKg)}</Row>
      </Block>

      <Block title="Driver and dates">
        <Row label="Driver">{d.driver ? <Link className="text-[var(--color-brand-link)] hover:underline" to={`/drivers/${d.driver.id}`}>{d.driver.name}</Link> : d.plannedDriver ? `${d.plannedDriver.name} (planned)` : 'None'}</Row>
        {(d.batchLines ?? []).map((b) => (
          <Row key={b.id} label={`Goods given (${b.batch.batchNumber})`}>{[b.batch.driver?.name, formatDateTime(b.batch.handedOverAt), b.cartons.length ? `cartons #${formatCartons(b.cartons)}` : null, b.returnedAt ? `came back ${formatDateTime(b.returnedAt)}` : null].filter(Boolean).join(' · ')}</Row>
        ))}
        <Row label="Assigned">{d.assignedAt ? formatDateTime(d.assignedAt) : '—'}</Row>
        <Row label="Out for delivery">{d.outForDeliveryAt ? formatDateTime(d.outForDeliveryAt) : '—'}</Row>
        <Row label="Delivered">{d.deliveredAt ? formatDateTime(d.deliveredAt) : '—'}</Row>
        {d.failedAt ? <Row label="Failed">{formatDateTime(d.failedAt)}</Row> : null}
        {d.rescheduledFor ? <Row label="Moved to">{formatDate(d.rescheduledFor)}</Row> : null}
        {reason ? <Row label="Reason">{reason}</Row> : null}
        {d.notes ? <Row label="Note">{d.notes}</Row> : null}
      </Block>
    </div>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return <section><h3 className="mb-2 text-[14px] font-semibold">{title}</h3><dl className="flex flex-col divide-y divide-[var(--color-border)]">{children}</dl></section>
}

function Row({ label, strong, children }: { label: string; strong?: boolean; children: ReactNode }) {
  return <div className="flex justify-between gap-4 py-1.5"><dt className="shrink-0 text-[var(--color-text-muted)]">{label}</dt><dd className={`min-w-0 text-right tabular-nums ${strong ? 'text-[15px] font-bold' : 'font-medium'}`}>{children}</dd></div>
}
