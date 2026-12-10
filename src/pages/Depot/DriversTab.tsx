import { useQuery } from '@tanstack/react-query'
import { ChevronDown, PackageCheck, PackageX, Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { opsApi, type DriverBoardDelivery, type DriverBoardRow } from '../../api/operationsFlow'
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
import { formatCartons, parseCartons, rangeLabel } from '../../lib/cartons'
import { formatDate, formatDateTime } from '../../lib/formatters'
import { CollectAmount, CustomerContact, useDepotRefresh } from './depotShared'
import { ReceiveBackModal } from './ReturnsTab'

const atDepot = (d: DriverBoardDelivery) => Boolean(d.driverId) && !d.goodsHandedOverAt && ['ASSIGNED', 'DELAYED', 'RESCHEDULED'].includes(d.deliveryStatus)

const toggled = (set: Set<string>, id: string) => {
  const next = new Set(set)
  if (!next.delete(id)) next.add(id)
  return next
}

/** Drivers, their customers with addresses and carton numbers, prepared batches and the handover itself. */
export function DriversTab() {
  const { data, isLoading, error } = useQuery({ queryKey: ['depot', 'driver-board'], queryFn: ({ signal }) => opsApi.driverBoard(signal) })
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  if (isLoading) return <TableSkeleton rows={5} />
  if (!data) return <p role="alert" className="text-sm text-[var(--color-danger-text)]">{apiErrorMessage(error, 'The drivers could not be loaded.')}</p>
  const s = q.trim().toLowerCase()
  const textOf = (r: DriverBoardRow) => [
    r.driver.name, r.driver.phone, ...r.driver.areas,
    ...[...r.assigned, ...r.planned].flatMap((d) => [d.customer.name, d.customer.code, d.deliveryNumber, d.shipment.shipmentNumber]),
    ...r.beforeArrival.flatMap((b) => [b.customer.name, b.customer.code, b.shipmentNumber]),
  ]
  const rows = data.data.filter((r) => !s || textOf(r).some((v) => v?.toLowerCase().includes(s)))
  return (
    <div className="flex flex-col gap-4">
      <SearchInput value={q} onChange={setQ} placeholder="Driver, area, customer, code or shipment…" />
      {rows.length === 0 ? <EmptyState icon={Users} title={s ? 'No matches' : 'No drivers'} message={s ? `Nothing matches “${q}”.` : 'Add drivers on the Drivers page.'} /> : null}
      {rows.map((r) => (
        <DriverCard key={r.driver.id} row={r} open={open[r.driver.id] ?? (Boolean(s) || r.assigned.length > 0)} onToggle={(v) => setOpen((p) => ({ ...p, [r.driver.id]: v }))} />
      ))}
    </div>
  )
}

type AssignState = { deliveryIds: string[]; shipmentIds?: string[]; mode: 'assign' | 'plan'; plannedDriverId?: string }

function DriverCard({ row: r, open, onToggle }: { row: DriverBoardRow; open: boolean; onToggle: (open: boolean) => void }) {
  const { can } = useAuth()
  const refresh = useDepotRefresh()
  const { run, loading } = useAsyncAction()
  const canWrite = can('arrival:write')
  const canAssign = can('deliveries:assign')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [handover, setHandover] = useState<{ deliveries: DriverBoardDelivery[]; batch?: { id: string; batchNumber: string } } | null>(null)
  const [back, setBack] = useState<DriverBoardDelivery | null>(null)
  const [assign, setAssign] = useState<AssignState | null>(null)
  const ready = r.assigned.filter((d) => atDepot(d) && !d.notReady)
  const waiting = r.assigned.filter((d) => atDepot(d) && d.notReady)
  const out = r.assigned.filter((d) => d.goodsHandedOverAt)
  const selectable = ready.filter((d) => !d.preparedIn)
  const chosen = selectable.filter((d) => picked.has(d.id))
  const idle = r.assigned.length + r.planned.length + r.beforeArrival.length === 0
  const prepare = () => run(() => opsApi.prepareBatch(chosen.map((d) => d.id)), `Batch prepared for ${r.driver.name}.`).then(() => { setPicked(new Set()); refresh() }).catch(() => undefined)

  return (
    <section className="ui-card p-4" aria-label={`Driver ${r.driver.name}`}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link className="font-semibold hover:underline" to={`/drivers/${r.driver.id}`}>{r.driver.name}</Link>
          {r.driver.phone ? <a className="ml-2 text-sm text-[var(--color-text-muted)] hover:underline" href={`tel:${r.driver.phone}`}>{r.driver.phone}</a> : null}
          <div className="text-xs text-[var(--color-text-muted)]">
            {r.driver.areas.join(', ') || 'No areas'} · {idle ? 'no deliveries' : `${ready.length} ready · ${waiting.length} not ready · ${out.length} with the driver · ${r.planned.length + r.beforeArrival.length} planned`}
          </div>
        </div>
        {!idle ? <Button size="sm" variant="ghost" aria-expanded={open} icon={<ChevronDown className={`size-4 transition ${open ? 'rotate-180' : ''}`} />} onClick={() => onToggle(!open)}>{open ? 'Hide' : 'Show'} customers</Button> : null}
      </header>

      {open && !idle ? (
        <div className="mt-3 flex flex-col gap-4">
          {r.batches.map((b) => {
            const list = r.assigned.filter((d) => b.deliveryIds.includes(d.id))
            return (
              <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--color-border)] p-3 text-sm">
                <span>
                  <b>{b.batchNumber}</b> prepared · {b.deliveryIds.length} delivery(ies) · {list.reduce((t, d) => t + d.cartonsAtDepot, 0)} carton(s)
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
            {[...r.assigned, ...r.planned].map((d) => {
              const loadReady = !d.load || ['READY_FOR_DELIVERY', 'CLOSED'].includes(d.load.status)
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  {canWrite && selectable.includes(d) ? <input type="checkbox" aria-label={`Select ${d.deliveryNumber}`} checked={picked.has(d.id)} onChange={() => setPicked((p) => toggled(p, d.id))} /> : <span className="w-[13px]" />}
                  <div className="min-w-[240px] flex-1">
                    <CustomerContact customer={d.customer} phone={d.customerPhoneSnapshot} address={d.deliveryAddressSnapshot} />
                    <div className="text-xs text-[var(--color-text-muted)]">
                      {d.deliveryNumber} · <Link className="hover:underline" to={`/shipments/${d.shipment.id}`}>{d.shipment.shipmentNumber}</Link> · {d.shipment.parcels} carton(s) {d.handedOver?.cartons.length ? `#${formatCartons(d.handedOver.cartons)} handed over` : rangeLabel(d.shipment.cartons)}
                      {d.shipment.packageBagNumber ? ` · bag ${d.shipment.packageBagNumber}` : ''}{d.plannedDeliveryDate ? ` · planned ${formatDate(d.plannedDeliveryDate)}` : ''}{d.rescheduledFor ? ` · moved to ${formatDate(d.rescheduledFor)}` : ''}
                    </div>
                  </div>
                  <CollectAmount collection={d.collection} />
                  <GoodsState d={d} loadReady={loadReady} />
                  {canWrite && d.goodsHandedOverAt && !['OUT_FOR_DELIVERY', 'DELIVERED'].includes(d.deliveryStatus) ? <Button size="sm" variant="secondary" onClick={() => setBack(d)}>Receive back</Button> : null}
                  {canAssign && !d.driverId && loadReady ? <Button size="sm" variant="secondary" onClick={() => setAssign({ deliveryIds: [d.id], mode: 'assign', plannedDriverId: d.plannedDriverId ?? undefined })}>Assign</Button> : null}
                  {canAssign && atDepot(d) ? <Button size="sm" variant="ghost" onClick={() => setAssign({ deliveryIds: [d.id], mode: 'assign' })}>Change driver</Button> : null}
                </li>
              )
            })}
            {r.beforeArrival.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <span className="w-[13px]" />
                <div className="min-w-[240px] flex-1">
                  <CustomerContact customer={b.customer} />
                  <div className="text-xs text-[var(--color-text-muted)]">
                    <Link className="hover:underline" to={`/shipments/${b.id}`}>{b.shipmentNumber}</Link> · {b.parcels} carton(s) {rangeLabel(b.cartons)}
                    {b.load ? <> · <Link className="hover:underline" to={`/loads/${b.load.id}`}>{b.load.loadNumber}</Link>{b.load.estimatedArrivalDate ? `, expected ${formatDate(b.load.estimatedArrivalDate)}` : ''}</> : null}
                  </div>
                </div>
                <StatusBadge label="Planned · not arrived" variant="neutral" />
                {canAssign ? <Button size="sm" variant="ghost" onClick={() => setAssign({ deliveryIds: [], shipmentIds: [b.id], mode: 'plan' })}>Change plan</Button> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {handover ? <HandoverModal driverName={r.driver.name} {...handover} onClose={() => setHandover(null)} onDone={() => { setHandover(null); setPicked(new Set()); refresh() }} /> : null}
      {back ? <ReceiveBackModal delivery={back} onClose={() => setBack(null)} onDone={() => { setBack(null); refresh() }} /> : null}
      {assign ? <AssignDriverModal open {...assign} onClose={() => setAssign(null)} onAssigned={refresh} /> : null}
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
function HandoverModal({ driverName, deliveries, batch, onClose, onDone }: { driverName: string; deliveries: DriverBoardDelivery[]; batch?: { id: string; batchNumber: string }; onClose: () => void; onDone: () => void }) {
  const { run, loading } = useAsyncAction()
  // All cartons here: the numbers are known. Some missing: the depot types the numbers that are really leaving.
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(deliveries.map((d) => {
    const { from, to } = d.shipment.cartons
    return [d.id, d.cartonsAtDepot !== d.shipment.parcels ? '' : from === to ? `${from}` : `${from}-${to}`]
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
  const total = items.reduce((t, i) => t + i.cartons.length, 0)
  const save = () => run(() => (batch ? opsApi.handOverBatch(batch.id, items) : opsApi.handOver(items)), `${total} carton(s) handed to ${driverName}.`).then(onDone).catch(() => undefined)
  return (
    <Modal open onClose={onClose} className="max-w-2xl" title={`Hand over ${batch ? batch.batchNumber : 'goods'} to ${driverName}`} description="Tick each customer once the driver has exactly these cartons. Anything not ticked stays at the depot."
      footer={<div className="flex items-center justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!items.length || loading} onClick={save}>Hand over {total} carton(s)</Button></div>}>
      <ul className="flex flex-col divide-y divide-[var(--color-border)]">
        {rows.map(({ d, problem }) => (
          <li key={d.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
            <input type="checkbox" aria-label={`Confirm cartons of ${d.customer.name}, ${d.shipment.shipmentNumber}`} disabled={Boolean(problem)} checked={ticked.has(d.id) && !problem} onChange={() => setTicked((p) => toggled(p, d.id))} />
            <div className="min-w-[180px] flex-1">
              <b>{d.customer.name}</b> <span className="text-xs text-[var(--color-text-muted)]">{d.customer.code} · {d.shipment.shipmentNumber}</span>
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
    </Modal>
  )
}
