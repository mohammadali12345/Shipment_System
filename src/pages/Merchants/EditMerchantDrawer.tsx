import { useEffect, useState } from 'react'
import type { ApiMerchantListItem } from '../../api/types'
import type { UpdateMerchantInput } from '../../api/merchants'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { useApp } from '../../app/providers/AppProvider'
import { MAX_ADDRESS, firstError, nameError, phoneError, textError } from '../../lib/inputRules'
import { labelToMerchantType, merchantTypeLabel } from '../../lib/merchantType'

interface EditMerchantDrawerProps {
  open: boolean
  onClose: () => void
  merchant: ApiMerchantListItem
  submitting: boolean
  onSubmit: (input: UpdateMerchantInput) => Promise<void>
}

export function EditMerchantDrawer({ open, onClose, merchant, submitting, onSubmit }: EditMerchantDrawerProps) {
  const { showToast } = useApp()
  const [name, setName] = useState(merchant.name)
  const [phone, setPhone] = useState(merchant.phone ?? '')
  const [address, setAddress] = useState(merchant.address ?? '')
  const [notes, setNotes] = useState(merchant.notes ?? '')
  const [typeLabel, setTypeLabel] = useState(merchantTypeLabel(merchant.merchantType))

  useEffect(() => {
    if (!open) return
    setName(merchant.name)
    setPhone(merchant.phone ?? '')
    setAddress(merchant.address ?? '')
    setNotes(merchant.notes ?? '')
    setTypeLabel(merchantTypeLabel(merchant.merchantType))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, merchant?.id]) // only on open or a different record: a background refresh must not wipe typing

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const problem = firstError(nameError(name, 'The name'), phoneError(phone, false), textError(address, 'The address', MAX_ADDRESS), textError(notes, 'The notes'))
    if (problem) {
      showToast(problem, 'error')
      return
    }
    await onSubmit({
      name: name.trim(),
      phone: phone.trim() || undefined,
      address: address.trim() || undefined,
      notes: notes.trim() || undefined,
      merchantType: labelToMerchantType(typeLabel),
    })
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title="Edit merchant"
      subtitle="Update master record details."
      footer={
        <>
          <button type="button" onClick={onClose} disabled={submitting} className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold">
            Cancel
          </button>
          <button
            type="submit"
            form="edit-merchant-form"
            disabled={submitting}
            className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-60"
          >
            {submitting ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <form id="edit-merchant-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Business name" required>
          <input className={inputClassName} value={name} onChange={(e) => setName(e.target.value)} required />
        </FormField>
        <FormField label="Phone">
          <input className={inputClassName} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </FormField>
        <FormField label="Address">
          <input className={inputClassName} value={address} onChange={(e) => setAddress(e.target.value)} />
        </FormField>
        <FormField label="Type">
          <select className={inputClassName} value={typeLabel} onChange={(e) => setTypeLabel(e.target.value)}>
            <option value="Supplier">Supplier</option>
            <option value="Merchant">Merchant</option>
            <option value="Trader">Trader</option>
          </select>
        </FormField>
        <FormField label="Notes">
          <textarea className={textareaClassName} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </FormField>
      </form>
    </RightDrawer>
  )
}
