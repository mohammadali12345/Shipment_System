import { useMemo } from 'react'
import { FormField, selectClassName } from '../ui/FormField'
import { useCashboxes } from '../../hooks/queries/useCashboxes'

interface CashboxSelectProps {
  name?: string
  currencyId?: string
  value?: string
  onChange?: (accountId: string) => void
  required?: boolean
  disabled?: boolean
  label?: string
  hint?: string
}

export function CashboxSelect({
  name = 'cashboxAccountId',
  currencyId,
  value,
  onChange,
  required,
  disabled,
  label = 'Cashbox',
  hint,
}: CashboxSelectProps) {
  const accountsQuery = useCashboxes()
  const options = useMemo(() => {
    const rows = accountsQuery.data?.data ?? []
    return currencyId ? rows.filter((a) => a.currency.id === currencyId) : rows
  }, [accountsQuery.data, currencyId])

  return (
    <FormField label={label} required={required} hint={hint}>
      <select
        name={name}
        className={selectClassName}
        required={required}
        disabled={disabled || accountsQuery.isLoading}
        value={value ?? ''}
        onChange={(e) => onChange?.(e.target.value)}
      >
        <option value="">{accountsQuery.isLoading ? 'Loading cashboxes…' : 'Select cashbox…'}</option>
        {options.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} · {a.currency.code} · {a.balance}
          </option>
        ))}
      </select>
    </FormField>
  )
}
