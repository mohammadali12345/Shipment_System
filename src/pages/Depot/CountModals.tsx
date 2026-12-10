import { CustomerText } from '../../components/shared/CustomerText'
import { customerLabel } from '../../lib/customerLabel'
import { useState } from 'react'
import { opsApi, type DepotIssueKind, type DepotShipmentRow } from '../../api/operationsFlow'
import { Button } from '../../components/ui/Button'
import { inputClassName, selectClassName, textareaClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { ISSUE_KINDS } from './depotShared'

export function CountModal({ row, onClose, onDone }: { row: DepotShipmentRow; onClose: () => void; onDone: () => void }) {
  const { run, loading } = useAsyncAction()
  const [received, setReceived] = useState(String(row.depotCheck?.receivedParcels ?? row.parcels))
  const [damaged, setDamaged] = useState(String(row.depotCheck?.damagedParcels ?? 0))
  const [note, setNote] = useState(row.depotCheck?.note ?? '')
  const r = Number(received), dmg = Number(damaged)
  const invalid = received.trim() === '' || r > row.parcels || !Number.isInteger(r) || r < 0 || !Number.isInteger(dmg) || dmg < 0 || dmg > r
  return (
    <Modal open onClose={onClose} title={`Count cartons — ${row.shipmentNumber}`} description={`${row.parcels} carton(s) expected for ${customerLabel(row.customer)}.`}
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={invalid || loading} onClick={() => run(() => opsApi.checkShipment(row.id, { receivedParcels: r, damagedParcels: dmg, note: note.trim() || undefined }), 'Count saved.').then(onDone).catch(() => undefined)}>Save count</Button></div>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">Cartons counted<input className={inputClassName} type="number" min={0} inputMode="numeric" value={received} onChange={(e) => setReceived(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm">Of which damaged<input className={inputClassName} type="number" min={0} inputMode="numeric" value={damaged} onChange={(e) => setDamaged(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm sm:col-span-2">Note<textarea className={textareaClassName} rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      {r > row.parcels ? <p className="mt-2 text-sm text-[var(--color-danger-text)]">Only {row.parcels} expected. Enter {row.parcels} and report the others as extra goods.</p> : null}
      {!invalid && r < row.parcels ? <p className="mt-2 text-sm text-[var(--color-warning-text)]">{row.parcels - r} carton(s) missing. A discrepancy is opened for the supervisor.</p> : null}
    </Modal>
  )
}

export function IssueModal({ loadId, shipments, onClose, onDone }: { loadId: string; shipments: DepotShipmentRow[]; onClose: () => void; onDone: () => void }) {
  const { run, loading } = useAsyncAction()
  const [kind, setKind] = useState<DepotIssueKind>('MISSING')
  const [shipmentId, setShipmentId] = useState('')
  const [parcels, setParcels] = useState('0')
  const [reference, setReference] = useState('')
  const [description, setDescription] = useState('')
  return (
    <Modal open onClose={onClose} title="Report a discrepancy" description="Missing, damaged, extra or mismatched goods. A supervisor resolves it before the load is verified."
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={loading || description.trim().length < 3} onClick={() => run(() => opsApi.reportIssue(loadId, { kind, shipmentId: shipmentId || undefined, parcels: Number(parcels) || 0, reference: reference.trim() || undefined, description: description.trim() }), 'Discrepancy reported.').then(onDone).catch(() => undefined)}>Report</Button></div>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">What<select className={selectClassName} value={kind} onChange={(e) => setKind(e.target.value as DepotIssueKind)}>{ISSUE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select></label>
        <label className="flex flex-col gap-1 text-sm">Shipment (if known)<select className={selectClassName} value={shipmentId} onChange={(e) => setShipmentId(e.target.value)}><option value="">— none / unknown —</option>{shipments.map((s) => <option key={s.id} value={s.id}><CustomerText customer={s.customer} /> · {s.shipmentNumber}</option>)}</select></label>
        <label className="flex flex-col gap-1 text-sm">Cartons<input className={inputClassName} type="number" min={0} value={parcels} onChange={(e) => setParcels(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm">Reference / label on the carton<input className={inputClassName} value={reference} onChange={(e) => setReference(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm sm:col-span-2">Description<textarea className={textareaClassName} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      </div>
    </Modal>
  )
}
