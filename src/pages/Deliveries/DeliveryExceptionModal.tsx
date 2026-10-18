import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { BusinessDateInput } from '../../components/forms/BusinessDateInput'
import { FormField, textareaClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { todayIsoDateLocal } from '../../lib/businessDates'

export type DeliveryExceptionStatus = 'DELAYED' | 'RESCHEDULED' | 'CANCELLED' | 'RETURNED'

const COPY: Record<DeliveryExceptionStatus, { title: string; description: string; confirm: string; reasonLabel: string }> = {
  DELAYED: {
    title: 'Mark this delivery Delayed',
    description: 'The delivery is held up and keeps its driver. You can give it a new date later.',
    confirm: 'Mark Delayed',
    reasonLabel: 'What is holding it up?',
  },
  RESCHEDULED: {
    title: 'Move this delivery to a new day',
    description: 'The delivery keeps its driver and waits for the new day.',
    confirm: 'Reschedule',
    reasonLabel: 'Why is it being moved?',
  },
  CANCELLED: {
    title: 'Cancel this delivery',
    description: 'It will not be delivered. Money already charged or collected is NOT changed; if something must be refunded or removed, reverse it separately.',
    confirm: 'Cancel delivery',
    reasonLabel: 'Why is it cancelled?',
  },
  RETURNED: {
    title: 'Mark this delivery Returned',
    description: 'The goods came back. Money already charged or collected is NOT changed; if something must be refunded or removed, reverse it separately.',
    confirm: 'Mark Returned',
    reasonLabel: 'Why did the goods come back?',
  },
}

interface Props {
  status: DeliveryExceptionStatus | null
  /** Shown under the title, e.g. the customer and shipment number. */
  subject?: string
  busy?: boolean
  error?: string | null
  onClose: () => void
  onSubmit: (input: { reason: string; rescheduledFor?: string }) => void
}

/** One dialog for Delayed, Rescheduled, Cancelled and Returned: a reason is always needed; Rescheduled also needs the new day. */
export function DeliveryExceptionModal({ status, subject, busy = false, error, onClose, onSubmit }: Props) {
  const [reason, setReason] = useState('')
  const [date, setDate] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const today = todayIsoDateLocal()

  useEffect(() => {
    if (status) {
      setReason('')
      setDate('')
      setLocalError(null)
    }
  }, [status])

  if (!status) return null
  const copy = COPY[status]

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (reason.trim().length < 3) return setLocalError('Write the reason (at least 3 characters).')
    if (status === 'RESCHEDULED') {
      if (!date) return setLocalError('Choose the new delivery date.')
      if (date < today) return setLocalError('The new delivery date cannot be in the past.')
    }
    setLocalError(null)
    onSubmit({ reason: reason.trim(), rescheduledFor: status === 'RESCHEDULED' ? date : undefined })
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={copy.title}
      description={subject ? `${subject} — ${copy.description}` : copy.description}
      mobileSheet
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Back</Button>
          <Button variant={status === 'CANCELLED' || status === 'RETURNED' ? 'danger' : 'primary'} type="submit" form="delivery-exception-form" disabled={busy}>
            {busy ? 'Saving…' : copy.confirm}
          </Button>
        </>
      }
    >
      <form id="delivery-exception-form" onSubmit={submit} className="flex flex-col gap-4">
        {status === 'RESCHEDULED' ? (
          <BusinessDateInput label="New delivery date" required valueIso={date} hint="DD/MM/YYYY. Today or later." onChangeIso={setDate} />
        ) : null}
        <FormField label={copy.reasonLabel} required error={localError ?? error ?? undefined}>
          <textarea className={textareaClassName} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} disabled={busy} autoFocus />
        </FormField>
      </form>
    </Modal>
  )
}
