import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ApiArea } from '../../api/types'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { useApp } from '../../app/providers/AppProvider'
import { firstError, nameError, phoneError } from '../../lib/inputRules'
import { useFormDraft } from '../../hooks/useFormDraft'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useCustomerDuplicateCheck } from '../../hooks/queries/useCustomers'
import { formatDateTime } from '../../lib/formatters'
import { CustomerSimpleForm } from './CustomerSimpleForm'
import {
  customerFormToCreateInput,
  emptyCustomerForm,
  type CustomerFormValues,
} from './customerFormTypes'

interface NewCustomerDrawerProps {
  open: boolean
  onClose: () => void
  areas: ApiArea[]
  submitting?: boolean
  onSubmit: (input: ReturnType<typeof customerFormToCreateInput>) => void | Promise<void>
  onDraftClear?: () => void
}

export function NewCustomerDrawer({ open, onClose, areas, submitting, onSubmit, onDraftClear }: NewCustomerDrawerProps) {
  const navigate = useNavigate()
  const { showToast } = useApp()
  const { showRestoredBanner, restoredAt, persist, clear, dismissBanner, loadDraft } = useFormDraft<CustomerFormValues>(
    'customer-new',
    open,
  )
  const [form, setForm] = useState<CustomerFormValues>(emptyCustomerForm)
  const appliedRestore = useRef(false)

  useEffect(() => {
    if (!open) {
      appliedRestore.current = false
      return
    }
    if (appliedRestore.current) return
    appliedRestore.current = true
    const loaded = loadDraft()
    if (loaded?.data) setForm(loaded.data)
    else setForm(emptyCustomerForm())
  }, [open, loadDraft])

  useEffect(() => {
    if (!open) return
    persist(form)
  }, [form, open, persist])

  const debouncedPhone = useDebouncedValue(form.phone, 400)
  const debouncedName = useDebouncedValue(form.name, 400)
  const duplicateQuery = useCustomerDuplicateCheck(debouncedPhone, debouncedName)

  const dupWarnings = useMemo(() => {
    const dup = duplicateQuery.data
    const items: string[] = []
    dup?.phoneMatches?.forEach((c) => items.push(`${c.code} — ${c.name}`))
    dup?.similarNames?.forEach((c) => {
      if (!dup.phoneMatches?.some((p) => p.id === c.id)) items.push(`${c.code} — ${c.name}`)
    })
    return items
  }, [duplicateQuery.data])

  const setField = <K extends keyof CustomerFormValues>(key: K, value: CustomerFormValues[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const problem = firstError(nameError(form.name, 'The customer name'), phoneError(form.phone))
    if (problem) {
      showToast(problem, 'error')
      return
    }
    await onSubmit(customerFormToCreateInput(form))
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title="New Customer"
      subtitle="For the full form, use Add Customer on the list page."
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={() => navigate('/customers/new')}
            className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2 text-[12px] font-semibold text-[var(--color-brand-link)]"
          >
            Open full form
          </button>
          <button type="button" onClick={onClose} disabled={submitting} className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold">
            Cancel
          </button>
          <button type="submit" form="new-customer-drawer-form" disabled={submitting} className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-60">
            {submitting ? 'Creating…' : 'Save Customer'}
          </button>
        </div>
      }
    >
      {showRestoredBanner && restoredAt && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-info-border)] bg-[var(--color-info-bg)] px-3 py-2 text-[12px]">
          <span>Draft restored from {formatDateTime(restoredAt)}</span>
          <button
            type="button"
            className="font-semibold text-[var(--color-brand-link)]"
            onClick={() => {
              clear()
              onDraftClear?.()
              setForm(emptyCustomerForm())
              dismissBanner()
            }}
          >
            Discard
          </button>
        </div>
      )}
      <CustomerSimpleForm
        formId="new-customer-drawer-form"
        form={form}
        setField={setField}
        areas={areas}
        onSubmit={handleSubmit}
        duplicateWarnings={dupWarnings}
      />
    </RightDrawer>
  )
}
