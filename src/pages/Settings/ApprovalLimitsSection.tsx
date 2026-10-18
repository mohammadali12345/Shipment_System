import { useEffect, useState } from 'react'
import { apiErrorMessage } from '../../api/client'
import { useApp } from '../../app/providers/AppProvider'
import { Button } from '../../components/ui/Button'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { useApprovalLimits, useSaveApprovalLimits } from '../../hooks/queries/useCashControl'
import { useCurrencies } from '../../hooks/queries/useMasterData'
import { parseMoneyInput } from '../../lib/moneyInput'

/**
 * Admin only. A limit per currency: money going out above it (merchant payments, expenses, advances, transfers,
 * withdrawals) can only be recorded by someone who holds the approve right. Empty means no limit. The system does
 * not suggest a number — the Admin decides. A limit never lets anyone skip the "enough cash in the box" check.
 */
export function ApprovalLimitsSection() {
  const { showToast } = useApp()
  const { data: currencies } = useCurrencies()
  const limits = useApprovalLimits()
  const save = useSaveApprovalLimits()
  const [values, setValues] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (limits.data) setValues(limits.data.limits)
  }, [limits.data])

  const onSave = async (e: React.FormEvent) => {
    e.preventDefault()
    const body: Record<string, string | null> = {}
    for (const c of currencies ?? []) {
      const raw = (values[c.code] ?? '').trim()
      if (!raw) {
        body[c.code] = null
        continue
      }
      const clean = parseMoneyInput(raw)
      if (!clean) {
        setError(`${c.code}: enter a valid amount (or leave it empty for no limit).`)
        return
      }
      body[c.code] = clean
    }
    setError(null)
    try {
      await save.mutateAsync(body)
      showToast('Approval limits saved.', 'success')
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not save the limits.'))
    }
  }

  return (
    <form onSubmit={onSave} className="flex max-w-xl flex-col gap-4">
      <p className="text-[13px] text-[var(--color-text-secondary)]">
        Money going out above the limit can only be recorded by someone allowed to approve. Leave a currency empty for no limit.
        The Admin and Owner can never skip the check that a cashbox has enough cash.
      </p>
      {(currencies ?? []).map((c) => (
        <FormField key={c.id} label={`Limit in ${c.code}`} error={undefined}>
          <input
            className={inputClassName}
            inputMode="decimal"
            placeholder="No limit"
            value={values[c.code] ?? ''}
            onChange={(e) => setValues((v) => ({ ...v, [c.code]: e.target.value }))}
            disabled={save.isPending}
          />
        </FormField>
      ))}
      {error ? <p className="text-[13px] text-[var(--color-danger-text)]">{error}</p> : null}
      <div>
        <Button type="submit" disabled={save.isPending || limits.isLoading}>{save.isPending ? 'Saving…' : 'Save limits'}</Button>
      </div>
    </form>
  )
}
