import { ArrowLeft } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '../../app/providers/AppProvider'
import { MAX_ADDRESS, firstError, nameError, phoneError, textError } from '../../lib/inputRules'
import { apiErrorMessage } from '../../api/client'
import { FormPageShell } from '../../components/forms/FormPageShell'
import { useCreateCustomer, useCustomerCodePreview, useCustomerDuplicateCheck } from '../../hooks/queries/useCustomers'
import { useAreas } from '../../hooks/queries/useMasterData'
import { useFormDraft } from '../../hooks/useFormDraft'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { formatDateTime } from '../../lib/formatters'
import { clearFormDraft } from '../../offline/formDrafts'
import { CustomerSimpleForm } from './CustomerSimpleForm'
import {
  customerFormToCreateInput,
  emptyCustomerForm,
  type CustomerFormValues,
} from './customerFormTypes'

export function NewCustomerPage() {
  const navigate = useNavigate()
  const { showToast } = useApp()
  const createCustomer = useCreateCustomer()
  const { data: codePreview } = useCustomerCodePreview()
  const { data: areas = [] } = useAreas()

  const { showRestoredBanner, restoredAt, persist, clear, dismissBanner, loadDraft } = useFormDraft<CustomerFormValues>(
    'customer-new-page',
    true,
  )
  const [form, setForm] = useState<CustomerFormValues>(emptyCustomerForm)
  const appliedRestore = useRef(false)

  useEffect(() => {
    if (appliedRestore.current) return
    appliedRestore.current = true
    const loaded = loadDraft()
    if (loaded?.data) setForm(loaded.data)
  }, [loadDraft])

  useEffect(() => {
    persist(form)
  }, [form, persist])

  const debouncedPhone = useDebouncedValue(form.phone, 400)
  const debouncedName = useDebouncedValue(form.name, 400)
  const duplicateQuery = useCustomerDuplicateCheck(debouncedPhone, debouncedName)

  const setField = <K extends keyof CustomerFormValues>(key: K, value: CustomerFormValues[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const problem = firstError(nameError(form.name, 'The customer name'), phoneError(form.phone), textError(form.address, 'The address', MAX_ADDRESS), textError(form.notes, 'The notes'))
    if (problem) {
      showToast(problem, 'error')
      return
    }
    try {
      const result = await createCustomer.mutateAsync(customerFormToCreateInput(form))
      // The customer is saved (or waiting in the offline queue), so the unsent draft must go: otherwise it would come
      // back as a "restored draft" and invite a second, duplicate customer.
      clearFormDraft('customer-new-page')
      clear()
      dismissBanner()
      if (result.mode === 'queued') {
        showToast(`Customer ${result.name} queued for sync.`, 'info')
        navigate('/customers')
        return
      }
      showToast(`Customer ${result.name} created.`, 'success')
      navigate(`/customers/${result.id}`)
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to create customer.'), 'error')
    }
  }

  const dupWarnings = useMemo(() => {
    const dup = duplicateQuery.data
    const items: string[] = []
    dup?.phoneMatches?.forEach((c) => items.push(`${c.code} — ${c.name} (same phone)`))
    dup?.similarNames?.forEach((c) => {
      if (!dup.phoneMatches?.some((p) => p.id === c.id)) {
        items.push(`${c.code} — ${c.name} (similar name)`)
      }
    })
    return items
  }, [duplicateQuery.data])

  return (
    <FormPageShell
      title="Add Customer"
      subtitle="Master record only — receivings, shipments, and payments are added from the customer page or operations screens."
      footer={
        <div className="flex flex-col-reverse gap-2 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)] sm:flex-row sm:justify-end">
          <Link
            to="/customers"
            className="inline-flex justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2.5 text-[13px] font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-muted)]"
          >
            Cancel
          </Link>
          <button
            type="submit"
            form="new-customer-form"
            disabled={createCustomer.isPending}
            className="inline-flex justify-center rounded-[var(--radius-md)] bg-[var(--color-action)] px-5 py-2.5 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-60"
          >
            {createCustomer.isPending ? 'Saving…' : 'Save Customer'}
          </button>
        </div>
      }
    >
      <Link
        to="/customers"
        className="mb-4 inline-flex w-fit items-center gap-1 text-[13px] font-medium text-[var(--color-brand-link)] hover:underline"
      >
        <ArrowLeft className="size-4" />
        Back to list
      </Link>

      {showRestoredBanner && restoredAt ? (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-info-border)] bg-[var(--color-info-bg)] px-3 py-2 text-[12px]">
          <span>Draft restored from {formatDateTime(restoredAt)}</span>
          <button
            type="button"
            className="font-semibold text-[var(--color-brand-link)]"
            onClick={() => {
              clear()
              setForm(emptyCustomerForm())
              dismissBanner()
            }}
          >
            Discard draft
          </button>
        </div>
      ) : null}

      <CustomerSimpleForm
        formId="new-customer-form"
        form={form}
        setField={setField}
        areas={areas}
        codePreview={codePreview?.preview}
        allowChooseCode
        onSubmit={handleSubmit}
        duplicateWarnings={dupWarnings}
      />
    </FormPageShell>
  )
}
