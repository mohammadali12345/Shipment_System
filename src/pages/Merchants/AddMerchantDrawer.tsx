import { labelToMerchantType } from '../../lib/merchantType'
import { apiErrorMessage } from '../../api/client'
import { useApp } from '../../app/providers/AppProvider'
import { MAX_ADDRESS, firstError, nameError, phoneError, textError } from '../../lib/inputRules'
import { DrawerFooterActions, RightDrawer } from '../../components/ui/RightDrawer'
import { readSubmitForm, resetFormIfMounted } from '../../lib/formSubmit'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { useCreateMerchant } from '../../hooks/queries/useMerchants'

interface AddMerchantDrawerProps {
  open: boolean
  onClose: () => void
  onSuccess?: (merchant: { id: string; code: string; name: string }) => void
}

export function AddMerchantDrawer({ open, onClose, onSuccess }: AddMerchantDrawerProps) {
  const { showToast } = useApp()
  const createMerchant = useCreateMerchant()

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    const { form, fd } = readSubmitForm(e)
    const name = String(fd.get('name') ?? '').trim()
    const phone = String(fd.get('phone') ?? '').trim()
    const type = String(fd.get('type') ?? 'Merchant')
    const address = String(fd.get('address') ?? '').trim()
    const notes = String(fd.get('notes') ?? '').trim()
    const problem = firstError(nameError(name, 'The name'), phoneError(phone, false), textError(address, 'The address', MAX_ADDRESS), textError(notes, 'The notes'))
    if (problem) {
      showToast(problem, 'error')
      return
    }

    try {
      const created = await createMerchant.mutateAsync({
        name,
        phone: phone || undefined,
        address: address || undefined,
        notes: notes || undefined,
        merchantType: labelToMerchantType(type),
      })
      showToast(`Merchant ${created.name} added.`, 'success')
      resetFormIfMounted(form)
      onSuccess?.(created)
      onClose()
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to add merchant.'), 'error')
    }
  }

  return (
    <RightDrawer open={open} onClose={onClose} title="Add Merchant" subtitle="Register a new merchant or supplier."
      footer={
        <DrawerFooterActions
          onCancel={onClose}
          submitFormId="add-merchant-form"
          submitLabel="Add Merchant"
          pendingLabel="Adding…"
          pending={createMerchant.isPending}
        />
      }
    >
      <form id="add-merchant-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Business name" required>
          <input name="name" className={inputClassName} required />
        </FormField>
        <FormField label="Phone">
          <input name="phone" className={inputClassName} />
        </FormField>
        <FormField label="Address">
          <input name="address" className={inputClassName} />
        </FormField>
        <FormField label="Type">
          <select name="type" className={inputClassName} defaultValue="Merchant">
            <option value="Supplier">Supplier</option>
            <option value="Merchant">Merchant</option>
            <option value="Trader">Trader</option>
          </select>
        </FormField>
        <FormField label="Notes">
          <textarea name="notes" className={textareaClassName} rows={2} />
        </FormField>
      </form>
    </RightDrawer>
  )
}
