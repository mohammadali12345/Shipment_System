import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { opsApi } from '../../api/operationsFlow'
import { Button } from '../../components/ui/Button'
import { inputClassName, textareaClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { useAsyncAction } from '../../hooks/useAsyncAction'

/**
 * Corrects the actual weight before the load arrives (also on a loaded shipment). The shipping is re-priced at the
 * shipment's own rate and fees; the reason is kept in the audit. After arrival or on a live invoice the server refuses
 * and Finance corrects the difference with a credit note or an additional fee.
 */
export function CorrectWeightModal({ shipment, onClose }: { shipment: { id: string; shipmentNumber: string; weightKg: string }; onClose: () => void }) {
  const qc = useQueryClient()
  const { run, loading } = useAsyncAction()
  const [weight, setWeight] = useState(shipment.weightKg)
  const [reason, setReason] = useState('')
  const invalid = !(Number(weight) > 0) || reason.trim().length < 3 || Number(weight) === Number(shipment.weightKg)
  return (
    <Modal open onClose={onClose} title={`Correct weight — ${shipment.shipmentNumber}`} description={`Recorded: ${shipment.weightKg} kg. Allowed until the load arrives; the shipping is re-priced at this shipment's rate.`}
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={invalid || loading} onClick={() => run(() => opsApi.correctWeight(shipment.id, { weightKg: weight, reason: reason.trim() }), 'Weight corrected.').then(() => { for (const k of [['shipment'], ['shipments'], ['load'], ['loads']]) void qc.invalidateQueries({ queryKey: k }); onClose() }).catch(() => undefined)}>Save</Button></div>}>
      <div className="grid gap-3">
        <label className="flex flex-col gap-1 text-[13px]">Actual weight (kg)<input className={inputClassName} inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-[13px]">Reason<textarea className={textareaClassName} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. re-weighed at the airport" /></label>
      </div>
    </Modal>
  )
}
