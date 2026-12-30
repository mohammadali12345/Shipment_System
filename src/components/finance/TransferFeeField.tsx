import { FormField, inputClassName } from '../ui/FormField'

/** A percent typed by a person ("2", "2.5", "2,5"). Null when it is not a number from 0 to 100. Blank = 0. */
export function readPercent(text: string): number | null {
  const n = text.trim() === '' ? 0 : Number(text.trim().replace(',', '.'))
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null
}

/** The fee in cents, rounded like the server (half up on whole cents). */
export function percentOf(amount: number, percent: number): number {
  return Math.round(Number((amount * percent).toFixed(6))) / 100
}

/** Fee charged to the customer for sending their money outside, in percent. */
export function TransferFeeField({ value, onChange, readOnly, disabled, hint, label = 'Money transfer fee (%)' }: { value: string; onChange: (v: string) => void; readOnly?: boolean; disabled?: boolean; hint?: string; label?: string }) {
  return (
    <FormField label={label} hint={hint} error={readPercent(value) === null ? 'Enter a percentage from 0 to 100.' : undefined}>
      <input name="transferFeePercent" className={inputClassName} inputMode="decimal" autoComplete="off" placeholder="0" value={value} readOnly={readOnly} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </FormField>
  )
}
