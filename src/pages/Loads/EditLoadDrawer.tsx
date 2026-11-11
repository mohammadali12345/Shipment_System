import { useEffect, useMemo, useState } from 'react'
import type { ApiLoadDetail } from '../../api/types'
import type { UpdateLoadInput } from '../../api/loads'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { useAirportsPorts } from '../../hooks/queries/useMasterData'
import { mapLoadStatusFromApi } from '../../lib/apiStatusMaps'

interface EditLoadDrawerProps {
  open: boolean
  onClose: () => void
  load: ApiLoadDetail | null
  onSubmit: (input: UpdateLoadInput) => void
  submitting?: boolean
}

function toDateInput(value: string | null | undefined): string {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return d.toISOString().slice(0, 10)
}

export function EditLoadDrawer({ open, onClose, load, onSubmit, submitting }: EditLoadDrawerProps) {
  const { data: airportsPorts = [] } = useAirportsPorts()
  const [origin, setOrigin] = useState('')
  const [destination, setDestination] = useState('')
  const [airportPortId, setAirportPortId] = useState('')
  const [departure, setDeparture] = useState('')
  const [arrival, setArrival] = useState('')
  const [capacityKg, setCapacityKg] = useState('')
  const [notes, setNotes] = useState('')

  const uiStatus = load ? mapLoadStatusFromApi(load.status) : 'preparing'
  const canEditMetadata = uiStatus === 'preparing' || uiStatus === 'loading'
  const notesOnly = uiStatus === 'on-the-way' || uiStatus === 'arrived'

  const filteredPorts = useMemo(
    () => airportsPorts.filter((port) => port.active && port.method === load?.method),
    [airportsPorts, load?.method],
  )

  useEffect(() => {
    if (!open || !load) return
    setOrigin(load.origin ?? '')
    setDestination(load.destination ?? '')
    setAirportPortId(load.airportPort?.id ?? '')
    setDeparture(toDateInput(load.departureDate))
    setArrival(toDateInput(load.estimatedArrivalDate))
    setCapacityKg(load.capacityKg ?? '')
    setNotes(load.notes ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, load?.id]) // only on open or a different record: a background refresh must not wipe typing

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!load) return
    if (notesOnly) {
      onSubmit({ notes: notes.trim() || null })
      return
    }
    onSubmit({
      origin: origin.trim() || null,
      destination: destination.trim() || null,
      airportPortId: airportPortId || null,
      departureDate: departure ? new Date(departure).toISOString() : null,
      estimatedArrivalDate: arrival ? new Date(arrival).toISOString() : null,
      capacityKg: capacityKg.trim() || null,
      notes: notes.trim() || null,
    })
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title="Edit Load"
      subtitle={load ? `${load.loadNumber} · ${notesOnly ? 'Notes only' : 'Operational details'}` : ''}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold">
            Cancel
          </button>
          <button
            type="submit"
            form="edit-load-form"
            disabled={submitting || !load}
            className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-60"
          >
            {submitting ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      }
    >
      <form id="edit-load-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        {canEditMetadata && (
          <>
            <FormField label="Origin">
              <input className={inputClassName} value={origin} onChange={(e) => setOrigin(e.target.value)} />
            </FormField>
            <FormField label="Destination">
              <input className={inputClassName} value={destination} onChange={(e) => setDestination(e.target.value)} />
            </FormField>
            <FormField label="Airport / Port">
              <select className={inputClassName} value={airportPortId} onChange={(e) => setAirportPortId(e.target.value)}>
                <option value="">—</option>
                {filteredPorts.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Departure Date">
              <input type="date" className={inputClassName} value={departure} onChange={(e) => setDeparture(e.target.value)} />
            </FormField>
            <FormField label="Estimated Arrival">
              <input type="date" className={inputClassName} value={arrival} onChange={(e) => setArrival(e.target.value)} />
            </FormField>
            <FormField label="Capacity (kg)">
              <input className={inputClassName} value={capacityKg} onChange={(e) => setCapacityKg(e.target.value)} />
            </FormField>
          </>
        )}
        {(canEditMetadata || notesOnly) && (
          <FormField label="Notes">
            <textarea className={textareaClassName} rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
        )}
        {!canEditMetadata && !notesOnly && (
          <p className="text-[13px] text-[var(--color-text-muted)]">
            This load cannot be edited in its current state.
          </p>
        )}
      </form>
    </RightDrawer>
  )
}
