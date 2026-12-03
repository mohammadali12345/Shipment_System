import { Truck } from 'lucide-react'
import { Anchor, PlaneTakeoff } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { CreateLoadInput } from '../../api/loads'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { useAirportsPorts } from '../../hooks/queries/useMasterData'
import { cn } from '../../lib/cn'
import { readSubmitForm, resetFormIfMounted } from '../../lib/formSubmit'

interface CreateLoadDrawerProps {
  open: boolean
  onClose: () => void
  onSubmit: (input: CreateLoadInput) => void
  submitting?: boolean
}

export function CreateLoadDrawer({ open, onClose, onSubmit, submitting }: CreateLoadDrawerProps) {
  const { data: airportsPorts = [] } = useAirportsPorts()
  const [method, setMethod] = useState<'AIR' | 'SEA' | 'LAND'>('AIR')

  const filteredPorts = useMemo(
    () => airportsPorts.filter((port) => port.active && port.method === method),
    [airportsPorts, method],
  )

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    const { form, fd } = readSubmitForm(e)
    const selectedMethod = fd.get('method') as 'AIR' | 'SEA' | 'LAND'
    const departureDate = String(fd.get('departure') || '')
    const estimatedArrivalDate = String(fd.get('arrival') || '')
    const airportPortId = String(fd.get('airportPortId') || '')
    const reference = String(fd.get('reference') || '').trim()
    const notesText = String(fd.get('notes') || '').trim()
    const notes = [reference && `Ref: ${reference}`, notesText].filter(Boolean).join('\n') || undefined

    onSubmit({
      method: selectedMethod,
      departureDate: departureDate ? `${departureDate}T12:00:00.000Z` : undefined,
      estimatedArrivalDate: estimatedArrivalDate ? `${estimatedArrivalDate}T12:00:00.000Z` : undefined,
      airportPortId: airportPortId || undefined,
      capacityKg: selectedMethod === 'AIR' ? '2000' : '6000',
      notes,
    })
    resetFormIfMounted(form)
    setMethod('AIR')
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title="Create Load"
      subtitle="Create a new air or sea load for shipment assignment."
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="create-load-form"
            disabled={submitting}
            className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-60"
          >
            {submitting ? 'Creating…' : 'Create Load'}
          </button>
        </div>
      }
    >
      <form id="create-load-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Shipping Method" required>
          <div className="flex gap-2">
            {(['AIR', 'SEA', 'LAND'] as const).map((m) => {
              const Icon = m === 'AIR' ? PlaneTakeoff : m === 'LAND' ? Truck : Anchor
              return (
                <label
                  key={m}
                  className={cn(
                    'flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-[var(--radius-md)] border px-3 py-2.5 text-[13px] font-semibold has-[:checked]:border-[var(--color-action)] has-[:checked]:bg-[var(--color-action)] has-[:checked]:text-[var(--color-text-inverse)]',
                  )}
                >
                  <input
                    type="radio"
                    name="method"
                    value={m}
                    checked={method === m}
                    onChange={() => setMethod(m)}
                    className="sr-only"
                  />
                  <Icon className="size-4" />
                  {(m === 'AIR' ? 'Air' : m === 'LAND' ? 'Land' : 'Sea')}
                </label>
              )
            })}
          </div>
        </FormField>
        <FormField label="Departure Date">
          <input name="departure" type="date" className={inputClassName} />
        </FormField>
        <FormField label="Expected Arrival">
          <input name="arrival" type="date" className={inputClassName} />
        </FormField>
        <FormField label="Airport / Port">
          <select name="airportPortId" className={inputClassName} defaultValue="">
            <option value="">Select airport or port (optional)</option>
            {filteredPorts.map((port) => (
              <option key={port.id} value={port.id}>
                {port.name}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Reference Number">
          <input name="reference" className={inputClassName} placeholder="IST-REF-2026-XXXX" />
        </FormField>
        <FormField label="Notes">
          <textarea name="notes" className={textareaClassName} rows={3} placeholder="Optional notes…" />
        </FormField>
      </form>
    </RightDrawer>
  )
}
