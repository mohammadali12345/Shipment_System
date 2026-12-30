import { useEffect, useMemo } from 'react'
import type { CashboxPurpose } from '../../api/cashboxes'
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
  /** Customers pay into Lebanon, merchants are paid from Turkey: only that cashbox is offered, and it is chosen already. */
  purpose?: CashboxPurpose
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
  purpose,
}: CashboxSelectProps) {
  const accountsQuery = useCashboxes({ purpose })
  const options = useMemo(() => {
    const rows = accountsQuery.data?.data ?? []
    return currencyId ? rows.filter((a) => a.currency.id === currencyId) : rows
  }, [accountsQuery.data, currencyId])

  // One right cashbox: nobody has to choose it.
  const only = purpose && options.length === 1 ? options[0].id : null
  useEffect(() => {
    if (only && value !== only) onChange?.(only)
  }, [only, value, onChange])

  return (
    <FormField label={label} required={required} hint={hint} error={purpose && accountsQuery.data && options.length === 0 ? `There is no ${purpose === 'CUSTOMER_PAYS' ? 'Lebanon' : 'Turkey'} cashbox in this currency.` : undefined}>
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
            {[a.name, a.currency.code, a.balance].filter((x) => x != null).join(' · ')}
          </option>
        ))}
      </select>
    </FormField>
  )
}
