import { useQuery } from '@tanstack/react-query'
import { customersApi } from '../../api/customers'
import type { ApiArea } from '../../api/types'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { FormSection } from '../../components/forms/FormPageShell'
import { useAuth } from '../../app/providers/AuthProvider'
import {
  CUSTOMER_STATUS_OPTIONS,
  GOODS_ARRANGEMENT_OPTIONS,
  PAYMENT_RULE_OPTIONS,
  type CustomerFormValues,
} from './customerFormTypes'

interface CustomerSimpleFormProps {
  formId: string
  form: CustomerFormValues
  setField: <K extends keyof CustomerFormValues>(key: K, value: CustomerFormValues[K]) => void
  areas: ApiArea[]
  codePreview?: string
  /** True on the create form: the Admin may type the customer number. */
  allowChooseCode?: boolean
  onSubmit: (e: React.FormEvent) => void
  duplicateWarnings?: string[]
  /** Edit mode only: lets staff put a customer On Hold or Blocked. */
  showStatus?: boolean
}

export function CustomerSimpleForm({
  formId,
  form,
  setField,
  areas,
  codePreview,
  allowChooseCode = false,
  onSubmit,
  duplicateWarnings,
  showStatus = false,
}: CustomerSimpleFormProps) {
  const { can, role } = useAuth()
  const canManageRules = can('customers:override')
  // Only the Admin may choose the number, and only when creating (existing codes never change).
  const canChooseCode = role === 'ADMIN' && allowChooseCode
  const chosenNumber = Number.parseInt((form.codeNumber ?? '').trim(), 10) || 0
  const debouncedNumber = useDebouncedValue(chosenNumber, 350)
  const codeCheck = useQuery({
    queryKey: ['customers', 'code-check', debouncedNumber],
    queryFn: ({ signal }) => customersApi.codeCheck(debouncedNumber, signal),
    enabled: canChooseCode && debouncedNumber > 0,
    staleTime: 0,
  })
  const rule = PAYMENT_RULE_OPTIONS.find((o) => o.value === form.paymentRule)
  const status = CUSTOMER_STATUS_OPTIONS.find((o) => o.value === form.status)
  return (
    <form id={formId} onSubmit={onSubmit} className="flex min-w-0 w-full max-w-full flex-col gap-6">
      <FormSection title="Customer" description="Code is assigned automatically when you save.">
        {canChooseCode ? (
          <FormField
            label="Customer number"
            hint={
              chosenNumber
                ? codeCheck.data
                  ? codeCheck.data.available
                    ? `Code will be ${codeCheck.data.code}. This number is free.`
                    : `${codeCheck.data.code} is already used by ${codeCheck.data.usedBy ?? 'another customer'}. Choose another number.`
                  : 'Checking…'
                : `Leave empty for automatic numbering${codePreview ? ` (next is ${codePreview})` : ''}. Or type a number such as 200.`
            }
            error={chosenNumber && codeCheck.data && !codeCheck.data.available ? 'Number already used' : undefined}
          >
            <input
              className={inputClassName}
              inputMode="numeric"
              autoComplete="off"
              placeholder="Automatic"
              value={form.codeNumber ?? ''}
              onChange={(e) => setField('codeNumber', e.target.value.replace(/\D/g, '').slice(0, 5))}
            />
          </FormField>
        ) : (
          <FormField label="Customer code">
            <input
              className={inputClassName}
              readOnly
              tabIndex={-1}
              autoComplete="off"
              value={codePreview ?? 'Auto-generated on save'}
              aria-readonly
            />
          </FormField>
        )}
        <FormField label="Customer name" required>
          <input
            className={inputClassName}
            required
            value={form.name}
            onChange={(e) => setField('name', e.target.value)}
            placeholder="Full name"
          />
        </FormField>
        <FormField label="Phone number" required hint="Used for search when selecting this customer">
          <input
            className={inputClassName}
            required
            value={form.phone}
            onChange={(e) => setField('phone', e.target.value)}
            placeholder="Main phone"
          />
        </FormField>
        {duplicateWarnings && duplicateWarnings.length > 0 ? (
          <div className="min-w-0 max-w-full rounded-[var(--radius-md)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-3 py-2 text-[12px] text-[var(--color-warning-text)]">
            <p className="font-semibold">Possible duplicates (you can still save)</p>
            <ul className="mt-1 list-disc break-words pl-4">
              {duplicateWarnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </FormSection>

      <FormSection title="Address / delivery area">
        <FormField label="Area">
          <select className={inputClassName} value={form.areaId} onChange={(e) => setField('areaId', e.target.value)}>
            <option value="">Select area…</option>
            {areas.filter((a) => a.active).map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </FormField>
        <FormField label="Address" hint="Optional street / building details">
          <input
            className={inputClassName}
            value={form.address}
            onChange={(e) => setField('address', e.target.value)}
            placeholder="Delivery address"
          />
        </FormField>
      </FormSection>

      <FormSection title="Payment & shipping rates">
        <FormField
          label="How does this customer pay for shipping?"
          hint={canManageRules ? rule?.hint : 'Only a manager can change this.'}
        >
          <select
            className={inputClassName}
            value={form.paymentRule}
            disabled={!canManageRules}
            onChange={(e) => setField('paymentRule', e.target.value as CustomerFormValues['paymentRule'])}
          >
            {PAYMENT_RULE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </FormField>
        <FormField
          label="Most this customer may owe us"
          hint={canManageRules ? 'Leave empty for no limit. New shipments over the limit need a manager.' : 'Only a manager can change this.'}
        >
          <input
            className={inputClassName}
            inputMode="decimal"
            value={form.creditLimit}
            disabled={!canManageRules}
            onChange={(e) => setField('creditLimit', e.target.value)}
            placeholder="No limit"
          />
        </FormField>
        <FormField label="Goods payment arrangement" hint="How this customer usually pays for purchased goods. This does not create any payments or charges.">
          <select
            className={inputClassName}
            value={form.goodsPaymentArrangement}
            onChange={(e) => setField('goodsPaymentArrangement', e.target.value as CustomerFormValues['goodsPaymentArrangement'])}
          >
            {GOODS_ARRANGEMENT_OPTIONS.map((o) => (
              <option key={o.value || 'none'} value={o.value}>{o.label}</option>
            ))}
          </select>
        </FormField>
        <FormField label="Air rate / kg" hint="Leave empty to use the default Air pricing rule">
          <input
            className={inputClassName}
            inputMode="decimal"
            value={form.airShippingRatePerKg}
            onChange={(e) => setField('airShippingRatePerKg', e.target.value)}
            placeholder="Default rule"
          />
        </FormField>
        <FormField label="Sea rate / kg" hint="Leave empty to use the default Sea pricing rule">
          <input
            className={inputClassName}
            inputMode="decimal"
            value={form.seaShippingRatePerKg}
            onChange={(e) => setField('seaShippingRatePerKg', e.target.value)}
            placeholder="Default rule"
          />
        </FormField>
        <FormField label="Land rate / kg" hint="Leave empty to use the default Land pricing rule">
          <input
            className={inputClassName}
            inputMode="decimal"
            value={form.landShippingRatePerKg}
            onChange={(e) => setField('landShippingRatePerKg', e.target.value)}
            placeholder="Default rule"
          />
        </FormField>
        <FormField label="Notes">
          <textarea
            className={textareaClassName}
            rows={3}
            value={form.notes}
            onChange={(e) => setField('notes', e.target.value)}
            placeholder="Optional"
          />
        </FormField>
      </FormSection>

      {showStatus ? (
        <FormSection title="Customer status" description="Use On Hold or Blocked to stop new shipments and releasing goods.">
          <FormField label="Status" hint={status?.hint}>
            <select
              className={inputClassName}
              value={form.status === 'INACTIVE' ? 'ACTIVE' : form.status}
              onChange={(e) => setField('status', e.target.value as CustomerFormValues['status'])}
            >
              {CUSTOMER_STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </FormField>
          {form.status === 'ON_HOLD' || form.status === 'BLOCKED' ? (
            <FormField label="Reason" required hint="Staff will see this when they try to work with this customer.">
              <input
                className={inputClassName}
                required
                value={form.statusReason}
                onChange={(e) => setField('statusReason', e.target.value)}
                placeholder="For example: unpaid balance"
              />
            </FormField>
          ) : null}
          {!canManageRules ? (
            <p className="text-[12px] text-[var(--color-text-muted)]">
              Only a manager can make a customer Active again once they are On Hold or Blocked.
            </p>
          ) : null}
        </FormSection>
      ) : null}
    </form>
  )
}
