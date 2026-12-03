import { useEffect, useMemo, useRef, useState } from 'react'
import type { ApiCustomerDetail, ApiArea, CustomerStatus, PaymentRule } from '../../api/types'
import { DrawerFooterActions, RightDrawer } from '../../components/ui/RightDrawer'
import { useCustomerDuplicateCheck } from '../../hooks/queries/useCustomers'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { CustomerSimpleForm } from '../Customers/CustomerSimpleForm'
import { type CustomerFormValues, type CustomerPaymentTerms } from '../Customers/customerFormTypes'

interface EditCustomerDrawerProps {
  open: boolean
  onClose: () => void
  customer: ApiCustomerDetail
  areas: ApiArea[]
  submitting?: boolean
  onSubmit: (input: {
    name: string
    phone: string
    address?: string
    areaId?: string
    paymentTerms?: string
    goodsPaymentArrangement?: 'FULL_PAYMENT' | 'DEPOSIT_PARTIAL' | 'CREDIT_DEBT'
    airShippingRatePerKg?: string | null
    seaShippingRatePerKg?: string | null
    landShippingRatePerKg?: string | null
    notes?: string
    status: CustomerStatus
    statusReason: string | null
    paymentRule: PaymentRule
    creditLimit: string | null
  }) => void | Promise<void>
}

function customerToForm(customer: ApiCustomerDetail): CustomerFormValues {
  const terms = customer.paymentTerms as CustomerPaymentTerms | null | undefined
  const allowed: CustomerPaymentTerms[] = ['', 'PREPAID', 'CREDIT', 'SPECIAL_AGREEMENT']
  const arrangement = customer.goodsPaymentArrangement
  return {
    codeNumber: '',
    name: customer.name,
    phone: customer.phone,
    address: customer.address ?? '',
    areaId: customer.areaId ?? '',
    paymentTerms: terms && allowed.includes(terms) ? terms : '',
    goodsPaymentArrangement:
      arrangement === 'FULL_PAYMENT' || arrangement === 'DEPOSIT_PARTIAL' || arrangement === 'CREDIT_DEBT'
        ? arrangement
        : '',
    airShippingRatePerKg: customer.airShippingRatePerKg ?? '',
    seaShippingRatePerKg: customer.seaShippingRatePerKg ?? '',
    landShippingRatePerKg: customer.landShippingRatePerKg ?? '',
    notes: customer.notes ?? '',
    paymentRule: customer.paymentRule ?? 'PAY_ON_DELIVERY',
    creditLimit: customer.creditLimit ?? '',
    status: customer.status,
    statusReason: customer.statusReason ?? '',
  }
}

export function EditCustomerDrawer({
  open,
  onClose,
  customer,
  areas,
  submitting,
  onSubmit,
}: EditCustomerDrawerProps) {
  const [form, setForm] = useState<CustomerFormValues>(() => customerToForm(customer))

  // Fill the form when the drawer opens or a different customer is chosen, never on a background refresh of the
  // same customer: otherwise a refetch while someone is typing would silently wipe their edits.
  // The first fill happens in useState above; re-filling right after mount could overwrite what was typed in
  // the first moments, so only re-fill when the drawer re-opens or switches to another customer.
  const customerId = customer.id
  const filledFor = useRef(open ? customerId : null)
  useEffect(() => {
    if (!open) {
      filledFor.current = null
      return
    }
    if (filledFor.current === customerId) return
    filledFor.current = customerId
    setForm(customerToForm(customer))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, customerId])

  const debouncedPhone = useDebouncedValue(form.phone, 400)
  const debouncedName = useDebouncedValue(form.name, 400)
  const duplicateQuery = useCustomerDuplicateCheck(debouncedPhone, debouncedName, customer.id)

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

  const setField = <K extends keyof CustomerFormValues>(key: K, value: CustomerFormValues[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim() || !form.phone.trim()) return
    await onSubmit({
      name: form.name.trim(),
      phone: form.phone.trim(),
      address: form.address.trim() || undefined,
      areaId: form.areaId || undefined,
      paymentTerms: form.paymentTerms || undefined,
      goodsPaymentArrangement: form.goodsPaymentArrangement || undefined,
      airShippingRatePerKg: form.airShippingRatePerKg.trim() || null,
      seaShippingRatePerKg: form.seaShippingRatePerKg.trim() || null,
      landShippingRatePerKg: form.landShippingRatePerKg.trim() || null,
      notes: form.notes.trim() || undefined,
      status: customer.status === 'INACTIVE' ? 'INACTIVE' : form.status,
      statusReason: form.status === 'ON_HOLD' || form.status === 'BLOCKED' ? form.statusReason.trim() : null,
      paymentRule: form.paymentRule,
      creditLimit: form.creditLimit.trim() || null,
    })
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title="Edit Customer"
      subtitle={customer.code}
      footer={
        <DrawerFooterActions
          onCancel={onClose}
          submitFormId="edit-customer-form"
          submitLabel="Save Changes"
          pending={submitting}
        />
      }
    >
      <CustomerSimpleForm
        formId="edit-customer-form"
        form={form}
        setField={setField}
        areas={areas}
        codePreview={customer.code}
        onSubmit={handleSubmit}
        duplicateWarnings={dupWarnings}
        showStatus={customer.status !== 'INACTIVE'}
      />
    </RightDrawer>
  )
}
