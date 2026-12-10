import { CustomerText } from '../../components/shared/CustomerText'
import { customerLabel } from '../../lib/customerLabel'
import { useQuery } from '@tanstack/react-query'
import { PackageCheck } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { opsApi, type DriverBoardDelivery, type ReturnCondition } from '../../api/operationsFlow'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'
import { inputClassName, selectClassName, textareaClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge, type StatusBadgeVariant } from '../../components/ui/StatusBadge'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { apiDeliveryStatusMap, mapApiStatus } from '../../lib/apiStatusMaps'
import { formatCartons } from '../../lib/cartons'
import { formatDateTime } from '../../lib/formatters'
import { CustomerContact, useDepotRefresh } from './depotShared'

const CONDITIONS: Record<ReturnCondition, { label: string; variant: StatusBadgeVariant }> = {
  GOOD: { label: 'Good', variant: 'success' },
  DAMAGED: { label: 'Damaged', variant: 'danger' },
  INCOMPLETE: { label: 'Incomplete', variant: 'warning' },
}

/** Goods to take back from drivers with their condition, then what came back and what left in the last 30 days. */
export function ReturnsTab() {
  const { can } = useAuth()
  const refresh = useDepotRefresh()
  const returns = useQuery({ queryKey: ['depot', 'returns'], queryFn: ({ signal }) => opsApi.depotReturns(signal), refetchInterval: 30_000 })
  const handovers = useQuery({ queryKey: ['depot', 'handovers'], queryFn: ({ signal }) => opsApi.depotHandovers(signal) })
  const [receive, setReceive] = useState<DriverBoardDelivery | null>(null)
  if (returns.isLoading || handovers.isLoading) return <TableSkeleton rows={5} />
  if (!returns.data || !handovers.data) return <p role="alert" className="text-sm text-[var(--color-danger-text)]">{apiErrorMessage(returns.error ?? handovers.error, 'The returns could not be loaded.')}</p>
  return (
    <div className="flex flex-col gap-4">
      <section className="ui-card p-4" aria-label="Goods to receive back">
        <h2 className="mb-2 font-semibold">Goods to receive back</h2>
        {returns.data.waiting.length === 0 ? <p className="text-sm text-[var(--color-text-muted)]">No returned goods are waiting.</p> : (
          <ul className="flex flex-col divide-y divide-[var(--color-border)]">
            {returns.data.waiting.map((d) => {
              const st = mapApiStatus(apiDeliveryStatusMap, d.deliveryStatus)
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                  <div className="min-w-[220px] flex-1">
                    <CustomerContact customer={d.customer} phone={d.customerPhoneSnapshot} address={d.deliveryAddressSnapshot} />
                    <div className="text-xs text-[var(--color-text-muted)]">
                      {d.deliveryNumber} · <Link className="hover:underline" to={`/shipments/${d.shipment.id}`}>{d.shipment.shipmentNumber}</Link> · {d.cartonsSent} carton(s) went out
                      {d.goodsHandedOverAt ? ` · with ${d.driver?.name ?? 'the driver'}` : ' · back, condition not recorded'}
                      {d.exceptionReason || d.failureReason ? ` · ${d.exceptionReason ?? d.failureReason}` : ''}
                    </div>
                  </div>
                  <StatusBadge label={st.label} variant={st.variant} />
                  {can('arrival:write') ? <Button size="sm" icon={<PackageCheck className="size-4" />} onClick={() => setReceive(d)}>Receive back</Button> : null}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="ui-card p-4" aria-label="Received back">
        <h2 className="mb-2 font-semibold">Received back, last 30 days</h2>
        {returns.data.done.length === 0 ? <p className="text-sm text-[var(--color-text-muted)]">None.</p> : (
          <div className="overflow-x-auto">
            <table className="ui-table w-full min-w-[720px] text-left text-[13px]">
              <thead><tr><th>When</th><th>Delivery</th><th>Customer</th><th>From driver</th><th>Cartons</th><th>Condition</th><th>Received by</th></tr></thead>
              <tbody>
                {returns.data.done.map((l) => (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap">{formatDateTime(l.returnedAt)}</td>
                    <td><Link className="hover:underline" to={`/shipments/${l.delivery.shipment.id}`}>{l.delivery.deliveryNumber ?? l.delivery.shipment.shipmentNumber}</Link></td>
                    <td><Link className="hover:underline" to={`/customers/${l.delivery.customer.id}`}><CustomerText customer={l.delivery.customer} /></Link></td>
                    <td>{l.batch.driver.name}</td>
                    <td className="tabular-nums">{l.returnCartons} of {l.cartons.length || l.delivery.shipment.parcels}</td>
                    <td><StatusBadge label={CONDITIONS[l.returnCondition].label} variant={CONDITIONS[l.returnCondition].variant} />{l.returnNote ? <span className="block text-xs text-[var(--color-text-muted)]">{l.returnNote}</span> : null}</td>
                    <td>{l.returnedBy ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="ui-card p-4" aria-label="Handovers">
        <h2 className="mb-2 font-semibold">Handed to drivers, last 30 days</h2>
        {handovers.data.data.length === 0 ? <p className="text-sm text-[var(--color-text-muted)]">None.</p> : (
          <ul className="flex flex-col divide-y divide-[var(--color-border)]">
            {handovers.data.data.map((b) => (
              <li key={b.id} className="py-2 text-sm">
                <b>{b.batchNumber}</b> · <Link className="hover:underline" to={`/drivers/${b.driver.id}`}>{b.driver.name}</Link>
                <span className="text-[var(--color-text-muted)]"> · {formatDateTime(b.handedOverAt)} · handed over by {b.handedOverBy ?? '—'}{b.preparedBy && b.preparedBy !== b.handedOverBy ? `, prepared by ${b.preparedBy}` : ''}</span>
                <ul className="mt-1 text-xs text-[var(--color-text-muted)]">
                  {b.lines.map((l) => (
                    <li key={l.id}>
                      <CustomerText customer={l.delivery.customer} /> · {l.delivery.shipment.shipmentNumber} · {l.cartons.length ? `${l.cartons.length} carton(s): #${formatCartons(l.cartons)}` : 'carton numbers not recorded'}{l.returnedAt ? ' · came back' : ''}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>
      {receive ? <ReceiveBackModal delivery={receive} onClose={() => setReceive(null)} onDone={() => { setReceive(null); refresh() }} /> : null}
    </div>
  )
}

export function ReceiveBackModal({ delivery, onClose, onDone }: { delivery: DriverBoardDelivery; onClose: () => void; onDone: () => void }) {
  const { run, loading } = useAsyncAction()
  const sent = delivery.cartonsSent
  const [condition, setCondition] = useState<ReturnCondition>('GOOD')
  const [cartons, setCartons] = useState(String(sent))
  const [reason, setReason] = useState('')
  const n = condition === 'GOOD' ? sent : Number(cartons)
  const invalid = (condition !== 'GOOD' && cartons.trim() === '') || !Number.isInteger(n) || n < 0 || n > sent || (condition === 'INCOMPLETE' && n === sent) || reason.trim().length < 3
  const save = () => run(() => opsApi.returnToDepot(delivery.id, { reason: reason.trim(), condition, cartons: n }), 'Goods are back at the depot.').then(onDone).catch(() => undefined)
  return (
    <Modal open onClose={onClose} title={`Receive back ${delivery.deliveryNumber ?? delivery.shipment.shipmentNumber}`} description={`${sent} carton(s) of ${customerLabel(delivery.customer)} went out.`}
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={invalid || loading} onClick={save}>Receive back</Button></div>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">Condition
          <select className={selectClassName} value={condition} onChange={(e) => setCondition(e.target.value as ReturnCondition)}>
            <option value="GOOD">Good, all cartons back</option>
            <option value="DAMAGED">Damaged</option>
            <option value="INCOMPLETE">Incomplete, cartons missing</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">Cartons back
          <input className={inputClassName} type="number" min={0} max={sent} disabled={condition === 'GOOD'} value={condition === 'GOOD' ? String(sent) : cartons} onChange={(e) => setCartons(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm sm:col-span-2">Why they came back, and what you see
          <textarea className={textareaClassName} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      </div>
      {condition !== 'GOOD' ? <p className="mt-2 text-sm text-[var(--color-warning-text)]">A discrepancy is opened. The goods cannot leave again until the supervisor resolves it.</p> : null}
    </Modal>
  )
}
