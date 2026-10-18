import { FormField, inputClassName } from '../ui/FormField'
import { isoDateFromBusinessInput, parseBusinessDateInput, formatBusinessDateInput } from '../../lib/businessDates'

interface BusinessDateInputProps {
  label: string
  valueIso: string
  onChangeIso: (iso: string) => void
  required?: boolean
  hint?: string
}

/** Business calendar date (local day), stored as YYYY-MM-DD for API. */
export function BusinessDateInput({ label, valueIso, onChangeIso, required, hint }: BusinessDateInputProps) {
  const display = formatBusinessDateInput(valueIso)

  return (
    <FormField label={label} required={required} hint={hint ?? 'Format: DD/MM/YYYY'}>
      <input
        type="text"
        inputMode="numeric"
        placeholder="DD/MM/YYYY"
        className={inputClassName}
        required={required}
        value={display}
        onChange={(e) => {
          const parsed = parseBusinessDateInput(e.target.value)
          if (parsed) onChangeIso(parsed)
          else if (!e.target.value.trim()) onChangeIso('')
        }}
        onBlur={(e) => {
          const iso = isoDateFromBusinessInput(e.target.value)
          if (iso) onChangeIso(iso)
        }}
      />
    </FormField>
  )
}
