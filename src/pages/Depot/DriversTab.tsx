import { CustomerText } from '../../components/shared/CustomerText'
import { customerLabel } from '../../lib/customerLabel'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Copy, MessageCircle, PackageCheck, PackageX, Printer, Truck, Users } from 'lucide-react'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { Link } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { opsApi, type CustomerBalance, type DriverBoardDelivery, type DriverBoardRow } from '../../api/operationsFlow'
import { documentsApi } from '../../api/documents'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { AssignDriverModal } from '../../components/shared/AssignDriverModal'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { inputClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { SearchInput } from '../../components/ui/SearchInput'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { apiDeliveryStatusMap, mapApiStatus } from '../../lib/apiStatusMaps'
import { byCustomer, totalMoney, totalWeight } from '../../lib/byCustomer'
import { formatCartons, parseCartons, rangeLabel } from '../../lib/cartons'
import { driverListMessage, whatsAppNumber } from '../../lib/driverMessage'
import { buildWhatsAppChatUrl } from '../../lib/whatsappShare'
import { formatDate, formatDateTime, formatMoney, formatWeight } from '../../lib/formatters'
import { DeliverySteps } from './DeliverySteps'
import { BalanceText, CollectAmount, CustomerContact, CustomerFacts, CustomerNames, useDepotRefresh } from './depotShared'
import { ReceiveBackModal } from './ReturnsTab'

const atDepot = (d: DriverBoardDelivery) => Boolean(d.driverId) && !d.goodsHandedOverAt && ['ASSIGNED', 'DELAYED', 'RESCHEDULED'].includes(d.deliveryStatus)

const LINK_BTN = 'inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-[12.5px] font-semibold hover:bg-[var(--color-surface-muted)]'

const toggled = (set: Set<string>, id: string) => {
  const next = new Set(set)
  if (!next.delete(id)) next.add(id)
  return next
}

const withAll = (set: Set<string>, rows: Array<{ id: string }>, on: boolean) => {
  const next = new Set(set)
  for (const r of rows) if (on) next.add(r.id); else next.delete(r.id)
  return next
}

/** A delivery going to another address or phone than the customer's first one says so. */
function OtherAddress({ d, first }: { d: DriverBoardDelivery; first: DriverBoardDelivery }) {
  const other = [d.deliveryAddressSnapshot !== first.deliveryAddressSnapshot ? d.deliveryAddressSnapshot : null, d.customerPhoneSnapshot !== first.customerPhoneSnapshot ? d.customerPhoneSnapshot : null].filter(Boolean)
  return other.length ? <b className="block">To: {other.join(' · ')}</b> : null
}

/** Drivers, their customers with addresses and carton numbers, prepared batches and the handover itself. */
export function DriversTab() {
  const { data, isLoading, error } = useQuery({ queryKey: ['depot', 'driver-board'], queryFn: ({ signal }) => opsApi.driverBoard(signal), refetchInterval: 30_000 })
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [picked, setPicked] = useState<Set<string>>(new Set())
  if (isLoading) return <TableSkeleton rows={5} />
  if (!data) return <p role="alert" className="text-sm text-[var(--color-danger-text)]">{apiErrorMessage(error, 'The drivers could not be loaded.')}</p>
  const s = q.trim().toLowerCase()
  const textOf = (r: DriverBoardRow) => [
    r.driver.name, r.driver.phone, ...r.driver.areas,
    ...[...r.assigned, ...r.planned].flatMap((d) => [d.customer.name, d.customer.code, d.deliveryNumber, d.shipment.shipmentNumber]),
    ...r.beforeArrival.flatMap((b) => [b.customer.name, b.customer.code, b.shipmentNumber]),
  ]
  const waiting = data.waiting.filter((d) => !s || [d.customer.name, d.customer.code, d.customer.phone, d.customer.area?.name, d.area?.name, d.deliveryNumber, d.shipment.shipmentNumber].some((v) => v?.toLowerCase().includes(s)))
  const rows = data.data.filter((r) => !s || textOf(r).some((v) => v?.toLowerCase().includes(s)))
  return (
    <div className="flex flex-col gap-4">
      <SearchInput value={q} onChange={setQ} placeholder="Driver, area, customer, code or shipment…" />
      {/* The customers just given to a driver stay selected and his card opens, ready for the handover. */}
      <WaitingForDriver balances={data.balances} rows={waiting} more={data.waitingTotal - data.waiting.length} onAssigned={(ids, driverId) => { setPicked(new Set(ids)); setOpen((p) => ({ ...p, [driverId]: true })); setQ('') }} />
      {rows.length === 0 ? <EmptyState icon={Users} title={s ? 'No matches' : 'No drivers'} message={s ? `Nothing matches “${q}”.` : 'Add drivers on the Drivers page.'} /> : null}
      {rows.map((r) => (
        <DriverCard key={r.driver.id} balances={data.balances} row={r} picked={picked} setPicked={setPicked} open={open[r.driver.id] ?? (Boolean(s) || r.assigned.length > 0)} onToggle={(v) => setOpen((p) => ({ ...p, [r.driver.id]: v }))} />
      ))}
    </div>
  )
}

/** Customers whose goods are ready and have no driver yet: tick them and give them to a driver in one step. */
function WaitingForDriver({ balances, rows, more, onAssigned }: { balances: Record<string, CustomerBalance[]>; rows: DriverBoardDelivery[]; more: number; onAssigned: (deliveryIds: string[], driverId: string) => void }) {
  const { can } = useAuth()
  const refresh = useDepotRefresh()
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [assigning, setAssigning] = useState<string[] | null>(null)
  const chosen = rows.filter((d) => ticked.has(d.id))
  const canAssign = can('deliveries:assign')
  const customers = byCustomer(rows)
  if (!rows.length) return null
  return (
    <section className="ui-card border-l-4 border-l-[var(--color-brand-primary)] p-4" aria-label="Waiting for a driver">
      <header className="flex flex-wrap items-center gap-3">
        <h2 className="flex-1 font-semibold">Waiting for a driver ({customers.length} customer{customers.length === 1 ? '' : 's'})</h2>
        {canAssign ? (
          <>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={chosen.length === rows.length} onChange={(e) => setTicked(new Set(e.target.checked ? rows.map((d) => d.id) : []))} />Select all</label>
            <Button size="sm" icon={<Truck className="size-4" />} disabled={!chosen.length} onClick={() => setAssigning(chosen.map((d) => d.id))}>Give to driver{chosen.length ? ` (${chosen.length})` : ''}</Button>
          </>
        ) : null}
      </header>
      <ul className="mt-2 flex max-h-[380px] flex-col divide-y divide-[var(--color-border)] overflow-y-auto">
        {customers.map(({ customer, rows: goods }) => (
          <li key={customer.id} className="flex flex-col gap-2 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              {canAssign ? <input type="checkbox" aria-label={`Select ${customerLabel(customer)}`} checked={goods.every((d) => ticked.has(d.id))} onChange={(e) => setTicked((p) => withAll(p, goods, e.target.checked))} /> : null}
              <div className="min-w-[220px] flex-1"><CustomerContact customer={customer} phone={goods[0].customerPhoneSnapshot} address={goods[0].deliveryAddressSnapshot} /></div>
              <CustomerFacts cartons={goods.reduce((t, d) => t + d.shipment.parcels, 0)} weightKg={totalWeight(goods.map((d) => d.shipment.weightKg))} balances={balances[customer.id] ?? []} />
            </div>
            <ul className="flex flex-col gap-1 pl-6">
              {goods.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-3">
                  {canAssign && goods.length > 1 ? <input type="checkbox" aria-label={`Select ${customerLabel(customer)}, ${d.shipment.shipmentNumber}`} checked={ticked.has(d.id)} onChange={() => setTicked((p) => toggled(p, d.id))} /> : null}
                  <span className="min-w-[200px] flex-1 text-xs text-[var(--color-text-muted)]"><Link className="hover:underline" to={`/shipments/${d.shipment.id}`}>{d.shipment.shipmentNumber}</Link> · {d.shipment.parcels} carton(s) {rangeLabel(d.shipment.cartons)} · {formatWeight(d.shipment.weightKg)}<OtherAddress d={d} first={goods[0]} /></span>
                  <CollectAmount collection={d.collection} />
                  {d.notReady ? <span className="flex items-center gap-1 text-xs text-[var(--color-danger-text)]"><PackageX className="size-4" aria-hidden />{d.notReady}</span> : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {more > 0 ? <p className="mt-2 text-xs text-[var(--color-text-muted)]">These are the newest. <Link className="font-semibold hover:underline" to="/depot?tab=deliveries&status=no-driver">{more} more without a driver</Link></p> : null}
      {assigning ? <AssignDriverModal open deliveryIds={assigning} onClose={() => setAssigning(null)} onAssigned={(driverId) => { onAssigned(assigning, driverId); setTicked(new Set()); refresh() }} /> : null}
    </section>
  )
}

type AssignState = { deliveryIds: string[]; shipmentIds?: string[]; mode: 'assign' | 'plan'; plannedDriverId?: string }

function DriverCard({ balances, row: r, picked, setPicked, open, onToggle }: { balances: Record<string, CustomerBalance[]>; row: DriverBoardRow; picked: Set<string>; setPicked: Dispatch<SetStateAction<Set<string>>>; open: boolean; onToggle: (open: boolean) => void }) {
  const { can } = useAuth()
  const refresh = useDepotRefresh()
  const { run, loading } = useAsyncAction()
  const canWrite = can('arrival:write')
  const canAssign = can('deliveries:assign')
  const { showToast } = useApp()
  const [handover, setHandover] = useState<{ deliveries: DriverBoardDelivery[]; batch?: { id: string; batchNumber: string } } | null>(null)
  const [back, setBack] = useState<DriverBoardDelivery | null>(null)
  const [assign, setAssign] = useState<AssignState | null>(null)
  const ready = r.assigned.filter((d) => atDepot(d) && !d.notReady)
  const waiting = r.assigned.filter((d) => atDepot(d) && d.notReady)
  const road = r.assigned.filter((d) => d.deliveryStatus === 'OUT_FOR_DELIVERY')
  const out = r.assigned.filter((d) => d.goodsHandedOverAt && d.deliveryStatus !== 'OUT_FOR_DELIVERY')
  const selectable = ready.filter((d) => !d.preparedIn)
  const chosen = selectable.filter((d) => picked.has(d.id))
  const idle = r.assigned.length + r.planned.length + r.beforeArrival.length === 0
  const plannedReady = r.planned.filter((d) => !d.load || ['READY_FOR_DELIVERY', 'CLOSED'].includes(d.load.status))
  const jobs = r.assigned.filter((d) => ['ASSIGNED', 'DELAYED', 'RESCHEDULED', 'OUT_FOR_DELIVERY'].includes(d.deliveryStatus))
  // Each customer once, with everything this driver has for them.
  const customers = byCustomer([
    ...[...r.assigned, ...r.planned].map((d) => ({ customer: d.customer, parcels: d.shipment.parcels, weightKg: d.shipment.weightKg, job: d, before: null })),
    ...r.beforeArrival.map((b) => ({ customer: b.customer, parcels: b.parcels, weightKg: b.weightKg, job: null, before: b })),
  ])
  const names = [...new Map([...r.assigned, ...r.planned, ...r.beforeArrival].map((d) => [d.customer.id, d.customer])).values()]
  const copyList = () => navigator.clipboard.writeText(driverListMessage(r.driver.name, jobs)).then(() => showToast('Customer list copied.', 'success'), () => showToast('The list could not be copied.', 'error'))
  const prepare = () => run(() => opsApi.prepareBatch(chosen.map((d) => d.id)), `Batch prepared for ${r.driver.name}.`).then(() => { setPicked(new Set()); refresh() }).catch(() => undefined)

  return (
    <section className="ui-card p-4" aria-label={`Driver ${r.driver.name}`}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link className="font-semibold hover:underline" to={`/drivers/${r.driver.id}`}>{r.driver.name}</Link>
          {r.driver.phone ? <a className="ml-2 text-sm text-[var(--color-text-muted)] hover:underline" href={`tel:${r.driver.phone}`}>{r.driver.phone}</a> : null}
          <div className="text-xs text-[var(--color-text-muted)]">
            {r.driver.areas.join(', ') || 'No areas'} · {idle ? 'no deliveries' : `${ready.length} ready · ${waiting.length} not ready · ${out.length} with the driver · ${road.length} on the road · ${r.planned.length + r.beforeArrival.length} planned`}
          </div>
          {!open && names.length ? <div className="mt-1 text-sm font-medium"><CustomerNames customers={names} show={4} /></div> : null}
        </div>
        <span className="flex-1" />
        {jobs.length ? (
          <span className="flex flex-wrap gap-2">
            {r.driver.phone ? <a className={LINK_BTN} target="_blank" rel="noreferrer" href={buildWhatsAppChatUrl(whatsAppNumber(r.driver.phone), driverListMessage(r.driver.name, jobs))}><MessageCircle className="size-4" aria-hidden />WhatsApp list</a> : null}
            <Button size="sm" variant="secondary" icon={<Copy className="size-4" />} onClick={() => void copyList()}>Copy list</Button>
            <Button size="sm" variant="secondary" icon={<Printer className="size-4" />} disabled={loading} onClick={() => void run(() => documentsApi.driverDeliverySheetPdf(r.driver.id, {}, true), 'Delivery sheet opened.').catch(() => undefined)}>Print sheet</Button>
          </span>
        ) : null}
        {!idle ? <Button size="sm" variant="ghost" aria-expanded={open} icon={<ChevronDown className={`size-4 transition ${open ? 'rotate-180' : ''}`} />} onClick={() => onToggle(!open)}>{open ? 'Hide' : 'Show'} customers</Button> : null}
      </header>

      {open && !idle ? (
        <div className="mt-3 flex flex-col gap-4">
          {canAssign && plannedReady.length && r.driver.status === 'ACTIVE' ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-[var(--color-info-bg)] p-3 text-sm">
              <span>Planned for {r.driver.name} and the load is ready: <b><CustomerNames customers={plannedReady.map((d) => d.customer)} /></b></span>
              <Button size="sm" icon={<Truck className="size-4" />} onClick={() => setAssign({ deliveryIds: plannedReady.map((d) => d.id), mode: 'assign', plannedDriverId: r.driver.id })}>Give all planned ({plannedReady.length})</Button>
            </div>
          ) : null}
          {r.batches.map((b) => {
            const list = r.assigned.filter((d) => b.deliveryIds.includes(d.id))
            return (
              <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--color-border)] p-3 text-sm">
                <span>
                  <b>{b.batchNumber}</b> prepared · {b.deliveryIds.length} delivery(ies) · {list.reduce((t, d) => t + d.cartonsAtDepot, 0)} carton(s)
                  <span className="block font-medium"><CustomerNames customers={list.map((d) => d.customer)} show={5} /></span>
                  <span className="block text-xs text-[var(--color-text-muted)]">{b.preparedBy ?? '—'}, {formatDateTime(b.preparedAt)}{b.note ? ` · ${b.note}` : ''}</span>
                </span>
                {canWrite ? (
                  <span className="flex gap-2">
                    <Button size="sm" variant="ghost" disabled={loading} onClick={() => run(() => opsApi.cancelBatch(b.id), `${b.batchNumber} cancelled.`).then(refresh).catch(() => undefined)}>Cancel batch</Button>
                    <Button size="sm" disabled={!list.length} icon={<PackageCheck className="size-4" />} onClick={() => setHandover({ deliveries: list, batch: b })}>Hand over batch</Button>
                  </span>
                ) : null}
              </div>
            )
          })}

          {canWrite && selectable.length ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={chosen.length === selectable.length} onChange={(e) => setPicked(new Set(e.target.checked ? selectable.map((d) => d.id) : []))} />Select all ready ({selectable.length})
              </label>
              <span className="flex-1" />
              <Button size="sm" variant="secondary" disabled={!chosen.length || loading} onClick={prepare}>Prepare batch</Button>
              <Button size="sm" disabled={!chosen.length} icon={<PackageCheck className="size-4" />} onClick={() => setHandover({ deliveries: chosen })}>Hand over now</Button>
            </div>
          ) : null}

          <ul className="flex flex-col divide-y divide-[var(--color-border)]">
            {customers.map(({ customer, rows: goods }) => {
              const jobsHere = goods.flatMap((g) => (g.job ? [g.job] : []))
              const pickable = jobsHere.filter((d) => selectable.includes(d))
              const due = totalMoney(jobsHere.map((d) => d.collection))
              return (
              <li key={customer.id} className="flex flex-col gap-2 py-3">
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  {canWrite && pickable.length ? <input type="checkbox" aria-label={`Select ${customerLabel(customer)}`} checked={pickable.every((d) => picked.has(d.id))} onChange={(e) => setPicked((p) => withAll(p, pickable, e.target.checked))} /> : <span className="w-[13px]" />}
                  <div className="min-w-[240px] flex-1"><CustomerContact customer={customer} phone={jobsHere[0]?.customerPhoneSnapshot} address={jobsHere[0]?.deliveryAddressSnapshot} /></div>
                  <CustomerFacts cartons={goods.reduce((t, g) => t + g.parcels, 0)} weightKg={totalWeight(goods.map((g) => g.weightKg))} balances={balances[customer.id] ?? []} />
                  {jobsHere.length > 1 && due.length ? <span className="text-sm font-semibold tabular-nums">Collect {due.map((m) => formatMoney(m.amount, m.currency)).join(' + ')}</span> : null}
                </div>
                <ul className="flex flex-col pl-6">
            {jobsHere.map((d) => {
              const loadReady = !d.load || ['READY_FOR_DELIVERY', 'CLOSED'].includes(d.load.status)
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-3 py-1.5 text-sm">
                  {canWrite && jobsHere.length > 1 && selectable.includes(d) ? <input type="checkbox" aria-label={`Select ${customerLabel(d.customer)}, ${d.deliveryNumber}`} checked={picked.has(d.id)} onChange={() => setPicked((p) => toggled(p, d.id))} /> : null}
                  <div className="min-w-[240px] flex-1">
                    <div className="text-xs text-[var(--color-text-muted)]">
                      {d.deliveryNumber} · <Link className="hover:underline" to={`/shipments/${d.shipment.id}`}>{d.shipment.shipmentNumber}</Link> · {d.shipment.parcels} carton(s) {d.handedOver?.cartons.length ? `#${formatCartons(d.handedOver.cartons)} handed over` : rangeLabel(d.shipment.cartons)} · {formatWeight(d.shipment.weightKg)}
                      {d.shipment.packageBagNumber ? ` · bag ${d.shipment.packageBagNumber}` : ''}{d.plannedDeliveryDate ? ` · planned ${formatDate(d.plannedDeliveryDate)}` : ''}{d.rescheduledFor ? ` · moved to ${formatDate(d.rescheduledFor)}` : ''}<OtherAddress d={d} first={jobsHere[0]} />
                    </div>
                  </div>
                  <CollectAmount collection={d.collection} />
                  <GoodsState d={d} loadReady={loadReady} />
                  <DeliverySteps delivery={d} customer={customerLabel(d.customer)} toCollect={Number(d.collection.amount) > 0 ? formatMoney(d.collection.amount, d.collection.currency) : null} onChanged={refresh} />
                  {canWrite && d.goodsHandedOverAt && !['OUT_FOR_DELIVERY', 'DELIVERED'].includes(d.deliveryStatus) ? <Button size="sm" variant="secondary" onClick={() => setBack(d)}>Receive back</Button> : null}
                  {canAssign && !d.driverId && loadReady ? <Button size="sm" variant="secondary" onClick={() => setAssign({ deliveryIds: [d.id], mode: 'assign', plannedDriverId: d.plannedDriverId ?? undefined })}>Assign</Button> : null}
                  {canAssign && atDepot(d) ? <Button size="sm" variant="ghost" onClick={() => setAssign({ deliveryIds: [d.id], mode: 'assign' })}>Change driver</Button> : null}
                </li>
              )
            })}
            {goods.flatMap((g) => (g.before ? [g.before] : [])).map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 py-1.5 text-sm">
                <div className="min-w-[240px] flex-1">
                  <div className="text-xs text-[var(--color-text-muted)]">
                    <Link className="hover:underline" to={`/shipments/${b.id}`}>{b.shipmentNumber}</Link> · {b.parcels} carton(s) {rangeLabel(b.cartons)} · {formatWeight(b.weightKg)}
                    {b.load ? <> · <Link className="hover:underline" to={`/loads/${b.load.id}`}>{b.load.loadNumber}</Link>{b.load.estimatedArrivalDate ? `, expected ${formatDate(b.load.estimatedArrivalDate)}` : ''}</> : null}
                  </div>
                </div>
                <StatusBadge label="Planned · not arrived" variant="neutral" />
                {canAssign ? <Button size="sm" variant="ghost" onClick={() => setAssign({ deliveryIds: [], shipmentIds: [b.id], mode: 'plan' })}>Change plan</Button> : null}
              </li>
            ))}
                </ul>
              </li>
              )
            })}
          </ul>
        </div>
      ) : null}

      {handover ? <HandoverModal balances={balances} driverName={r.driver.name} {...handover} onClose={() => setHandover(null)} onDone={() => { setHandover(null); setPicked(new Set()); refresh() }} /> : null}
      {back ? <ReceiveBackModal delivery={back} onClose={() => setBack(null)} onDone={() => { setBack(null); refresh() }} /> : null}
      {assign ? <AssignDriverModal open {...assign} onClose={() => setAssign(null)} onAssigned={() => { if (assign.mode === 'assign') setPicked(new Set(assign.deliveryIds)); refresh() }} /> : null}
    </section>
  )
}

/** Where the goods are now: planned, ready, still missing something, or with the driver. */
function GoodsState({ d, loadReady }: { d: DriverBoardDelivery; loadReady: boolean }) {
  const st = mapApiStatus(apiDeliveryStatusMap, d.deliveryStatus)
  if (!d.driverId) return <StatusBadge label={loadReady ? 'Planned' : 'Planned · load not ready'} variant="neutral" />
  if (d.goodsHandedOverAt) return d.deliveryStatus === 'ASSIGNED' ? <StatusBadge label="With the driver" variant="success" /> : <StatusBadge label={st.label} variant={st.variant} />
  if (!atDepot(d)) return <StatusBadge label={st.label} variant={st.variant} />
  if (d.notReady) return <span className="flex items-center gap-1 text-xs text-[var(--color-danger-text)]"><PackageX className="size-4" aria-hidden />{d.notReady}</span>
  return <StatusBadge label={d.preparedIn ? `In ${d.preparedIn.batchNumber}` : d.cartonsAtDepot < d.shipment.parcels ? `Ready · ${d.cartonsAtDepot}/${d.shipment.parcels} here` : 'Ready'} variant="info" />
}

/** The depot ticks each customer's cartons as the driver takes them. What is not ticked stays at the depot. */
function HandoverModal({ balances, driverName, deliveries, batch, onClose, onDone }: { balances: Record<string, CustomerBalance[]>; driverName: string; deliveries: DriverBoardDelivery[]; batch?: { id: string; batchNumber: string }; onClose: () => void; onDone: () => void }) {
  const { run, loading } = useAsyncAction()
  // The numbers are known when all cartons are here or the depot ticked which ones are; otherwise they are typed.
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(deliveries.map((d) => {
    const { from, to } = d.shipment.cartons
    const counted = d.shipment.depotCheck?.receivedCartons ?? []
    return [d.id, d.cartonsAtDepot !== d.shipment.parcels ? (counted.length === d.cartonsAtDepot ? formatCartons(counted) : '') : from === to ? `${from}` : `${from}-${to}`]
  })))
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const rows = deliveries.map((d) => {
    const cartons = parseCartons(text[d.id] ?? '', d.shipment.cartons)
    const problem = d.notReady
      ?? (!atDepot(d) ? 'Not at the depot'
        : cartons === null ? `Use numbers from ${rangeLabel(d.shipment.cartons)}`
          : cartons.length !== d.cartonsAtDepot ? `${d.cartonsAtDepot} carton(s) are here, ${cartons.length} entered` : null)
    return { d, cartons: cartons ?? [], problem }
  })
  const items = rows.filter((r) => ticked.has(r.d.id) && !r.problem).map((r) => ({ deliveryId: r.d.id, cartons: r.cartons }))
  const can = rows.filter((r) => !r.problem)
  const total = items.reduce((t, i) => t + i.cartons.length, 0)
  const save = () => run(() => (batch ? opsApi.handOverBatch(batch.id, items) : opsApi.handOver(items)), `${total} carton(s) handed to ${driverName}.`).then(onDone).catch(() => undefined)
  return (
    <Modal open onClose={onClose} className="max-w-2xl" title={`Hand over ${batch ? batch.batchNumber : 'goods'} to ${driverName}`} description="Tick each customer once the driver has exactly these cartons. Anything not ticked stays at the depot."
      footer={<div className="flex items-center justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!items.length || loading} onClick={save}>Hand over {total} carton(s)</Button></div>}>
      {can.length > 1 ? (
        <label className="flex items-center gap-2 border-b border-[var(--color-border)] pb-2 text-sm font-semibold">
          <input type="checkbox" checked={items.length === can.length} onChange={(e) => setTicked(new Set(e.target.checked ? can.map((r) => r.d.id) : []))} />The driver has all of these ({byCustomer(can.map((r) => r.d)).length} customers, {can.reduce((t, r) => t + r.cartons.length, 0)} cartons)
        </label>
      ) : null}
      <ul className="flex flex-col divide-y divide-[var(--color-border)]">
        {byCustomer(rows.map((r) => ({ ...r, customer: r.d.customer }))).map(({ customer, rows: goods }) => (
          <li key={customer.id} className="py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <b><CustomerText customer={customer} /></b>
              <span className="text-xs tabular-nums">{goods.reduce((t, g) => t + g.d.cartonsAtDepot, 0)} carton(s) · {formatWeight(totalWeight(goods.map((g) => g.d.shipment.weightKg)))} · <BalanceText balances={balances[customer.id] ?? []} /></span>
            </div>
            <ul>
        {goods.map(({ d, problem }) => (
          <li key={d.id} className="flex flex-wrap items-center gap-3 py-1.5 text-sm">
            <input type="checkbox" aria-label={`Confirm cartons of ${customerLabel(d.customer)}, ${d.shipment.shipmentNumber}`} disabled={Boolean(problem)} checked={ticked.has(d.id) && !problem} onChange={() => setTicked((p) => toggled(p, d.id))} />
            <div className="min-w-[180px] flex-1">
              <span className="text-xs text-[var(--color-text-muted)]">{d.shipment.shipmentNumber}</span>
              <CollectAmount collection={d.collection} />
            </div>
            <label className="flex w-48 flex-col gap-1 text-xs">Carton numbers ({d.cartonsAtDepot} here)
              <input className={inputClassName} value={text[d.id] ?? ''} placeholder={`e.g. ${d.shipment.cartons.from}`}
                onChange={(e) => {
                  setText((p) => ({ ...p, [d.id]: e.target.value }))
                  setTicked((p) => new Set([...p].filter((id) => id !== d.id)))
                }} />
              {problem ? <span className="text-[var(--color-danger-text)]">{problem}</span> : null}
            </label>
          </li>
        ))}
            </ul>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
