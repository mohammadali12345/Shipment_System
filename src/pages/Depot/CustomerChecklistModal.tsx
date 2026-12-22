import { CustomerMoneyStrip } from '../../components/customers/CustomerMoneyStrip'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import type { CartonRange, CustomerBalance, DepotCheck } from '../../api/operationsFlow'
import { useApp } from '../../app/providers/AppProvider'
import { Button } from '../../components/ui/Button'
import { inputClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useDepotCount, type DepotCountInput } from '../../hooks/queries/useDepotCount'
import { totalWeight } from '../../lib/byCustomer'
import { formatCartons, rangeLabel } from '../../lib/cartons'
import { cn } from '../../lib/cn'
import { formatWeight } from '../../lib/formatters'
import { BalanceText, CHECK_LABEL } from './depotShared'

export interface ChecklistShipment {
  id: string
  shipmentNumber: string
  parcels: number
  weightKg: string
  cartons: CartonRange
  goods: string
  depotCheck: DepotCheck | null
  /** Why it cannot be counted now (not arrived, already verified); null when it can. */
  locked: string | null
}

const numbersOf = (r: CartonRange) => Array.from({ length: r.to - r.from + 1 }, (_, i) => r.from + i)

/** What was saved before. Only a typed count of some cartons leaves the numbers unknown. */
function savedTicks(s: ChecklistShipment): number[] {
  const c = s.depotCheck
  if (!c) return []
  return c.receivedCartons.length ? c.receivedCartons : c.receivedParcels === s.parcels ? numbersOf(s.cartons) : []
}

type Draft = { ticks: Set<number>; damaged: string; note: string; touched: boolean }

/** One customer's goods: the code, how many cartons, and a box to tick for every carton that is here. */
export function CustomerChecklistModal({ customer, shipments, balances, canCount, onClose }: {
  customer: { id: string; name: string; code: string }
  shipments: ChecklistShipment[]
  balances: CustomerBalance[]
  canCount: boolean
  onClose: () => void
}) {
  const { showToast } = useApp()
  const save = useDepotCount()
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => Object.fromEntries(shipments.map((s) => [s.id, {
    ticks: new Set(savedTicks(s)), damaged: String(s.depotCheck?.damagedParcels ?? 0), note: s.depotCheck?.note ?? '', touched: false,
  }])))
  const patch = (id: string, next: Partial<Draft>) => setDrafts((p) => ({ ...p, [id]: { ...p[id], touched: true, ...next } }))
  const total = shipments.reduce((t, s) => t + s.parcels, 0)
  const here = shipments.reduce((t, s) => t + (drafts[s.id].touched ? drafts[s.id].ticks.size : s.depotCheck?.receivedParcels ?? 0), 0)
  const badDamage = (s: ChecklistShipment) => { const n = Number(drafts[s.id].damaged); return !Number.isInteger(n) || n < 0 || n > drafts[s.id].ticks.size }
  const changed = shipments.filter((s) => !s.locked && drafts[s.id].touched)
  const invalid = changed.some(badDamage)

  const submit = () => {
    const counts = changed.map((s): DepotCountInput => {
      const d = drafts[s.id]
      return { shipmentId: s.id, parcels: s.parcels, receivedParcels: d.ticks.size, damagedParcels: Number(d.damaged), cartons: [...d.ticks].sort((a, b) => a - b), note: d.note.trim() || undefined }
    })
    save.mutate(counts, {
      onSuccess: ({ queued }) => {
        showToast(queued ? 'Saved on this device. It is sent when the connection is back.' : `${customer.name}: count saved.`, 'success')
        onClose()
      },
      onError: (e) => showToast(apiErrorMessage(e, 'The count could not be saved.'), 'error'),
    })
  }

  return (
    <Modal open onClose={onClose} className="max-w-2xl" title={customer.name} description="Tick every carton that is here. Cartons that are not ticked are reported as missing."
      footer={canCount && shipments.some((s) => !s.locked)
        ? <div className="flex items-center justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!changed.length || invalid} loading={save.isPending} onClick={submit}>Save count</Button></div>
        : <div className="flex justify-end"><Button variant="secondary" onClick={onClose}>Close</Button></div>}>
      <dl className="mb-4 grid grid-cols-2 gap-2 text-sm">
        <Fact label="Customer code"><Link className="hover:underline" to={`/customers/${customer.id}`}>{customer.code}</Link></Fact>
        <Fact label="Cartons here">{here} of {total}</Fact>
        <Fact label="Weight">{formatWeight(totalWeight(shipments.map((s) => s.weightKg)))}</Fact>
        <Fact label="Balance"><BalanceText balances={balances} /></Fact>
      </dl>
      <div className="mb-4"><CustomerMoneyStrip customerId={customer.id} /></div>
      <ul className="flex flex-col gap-4">
        {shipments.map((s) => {
          const d = drafts[s.id]
          const all = numbersOf(s.cartons)
          const open = canCount && !s.locked
          const missing = all.filter((n) => !d.ticks.has(n))
          const onlyNumber = !d.touched && s.depotCheck && !s.depotCheck.receivedCartons.length && s.depotCheck.receivedParcels > 0 && s.depotCheck.receivedParcels < s.parcels
          return (
            <li key={s.id} className="rounded border border-[var(--color-border)] p-3 text-sm" aria-label={`Cartons of ${s.shipmentNumber}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <b>{s.shipmentNumber}</b> · {s.parcels} carton(s) {rangeLabel(s.cartons)} · {formatWeight(s.weightKg)}
                  {s.goods ? <span className="block text-xs text-[var(--color-text-muted)]">{s.goods}</span> : null}
                </div>
                <CountBadge check={s.depotCheck} parcels={s.parcels} />
              </div>
              {s.locked ? <p className="mt-2 text-xs text-[var(--color-text-muted)]">{s.locked}</p> : null}
              {open ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => patch(s.id, { ticks: new Set(all) })}>Tick all</Button>
                  <Button size="sm" variant="ghost" onClick={() => patch(s.id, { ticks: new Set(), damaged: '0' })}>None here</Button>
                </div>
              ) : null}
              {onlyNumber ? <p className="mt-2 text-xs text-[var(--color-warning-text)]">{s.depotCheck!.receivedParcels} carton(s) were counted before, without saying which numbers.</p> : null}
              {open || d.ticks.size ? (
                <div className="mt-2 grid max-h-64 grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-1.5 overflow-y-auto" role="group" aria-label={`Carton numbers of ${s.shipmentNumber}`}>
                  {all.map((n) => (
                    <label key={n} className={cn('flex min-h-10 items-center gap-2 rounded border px-2 tabular-nums', open && 'cursor-pointer', d.ticks.has(n) ? 'border-[var(--color-success-border,var(--color-border))] bg-[var(--color-success-bg)]' : 'border-[var(--color-border)]')}>
                      <input type="checkbox" disabled={!open} checked={d.ticks.has(n)} onChange={() => { const ticks = new Set(d.ticks); if (!ticks.delete(n)) ticks.add(n); patch(s.id, { ticks }) }} />#{n}
                    </label>
                  ))}
                </div>
              ) : null}
              {open && d.touched ? (
                <>
                  <p className={cn('mt-2 text-sm', missing.length ? 'text-[var(--color-warning-text)]' : 'text-[var(--color-success-text)]')} role="status">
                    {missing.length ? `${missing.length} carton(s) missing: #${formatCartons(missing)}. The supervisor is told.` : 'All cartons are here.'}
                  </p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-[140px_minmax(0,1fr)]">
                    <label className="flex flex-col gap-1 text-xs">Of which damaged<input className={inputClassName} type="number" min={0} inputMode="numeric" value={d.damaged} onChange={(e) => patch(s.id, { damaged: e.target.value })} /></label>
                    <label className="flex flex-col gap-1 text-xs">Note<input className={inputClassName} value={d.note} onChange={(e) => patch(s.id, { note: e.target.value })} /></label>
                  </div>
                  {badDamage(s) ? <p className="mt-1 text-xs text-[var(--color-danger-text)]">Damaged cartons cannot be more than the cartons ticked.</p> : null}
                </>
              ) : null}
            </li>
          )
        })}
      </ul>
    </Modal>
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="rounded bg-[var(--color-surface-muted)] p-2"><dt className="text-xs text-[var(--color-text-muted)]">{label}</dt><dd className="font-semibold tabular-nums">{children}</dd></div>
}

/** "3/4 · Some missing", or "Not counted". */
export function CountBadge({ check, parcels }: { check: DepotCheck | null; parcels: number }) {
  if (!check) return <StatusBadge label="Not counted" variant="neutral" />
  const st = CHECK_LABEL[check.status]
  return <StatusBadge label={`${check.receivedParcels}/${parcels} · ${st.label}${check.unsent ? ' · not sent yet' : ''}`} variant={check.unsent ? 'partial' : st.variant} />
}
