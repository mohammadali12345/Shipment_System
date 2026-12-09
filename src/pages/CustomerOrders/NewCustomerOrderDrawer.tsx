import { apiErrorMessage, newClientMutationId } from '../../api/client'
import { useApp } from '../../app/providers/AppProvider'
import { DrawerFooterActions, RightDrawer } from '../../components/ui/RightDrawer'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { readSubmitForm, resetFormIfMounted } from '../../lib/formSubmit'
import { useCreateCustomerOrder } from '../../hooks/queries/useCustomerOrders'
import { useState } from 'react'
import { CustomerCombobox, type CustomerPick } from '../../components/customers/CustomerCombobox'

interface Props {
  open: boolean
  onClose: () => void
  onSuccess?: (id: string) => void
  /** Pre-fill the customer when opened from a customer profile. */
  customerId?: string
}

export function NewCustomerOrderDrawer({ open, onClose, onSuccess, customerId }: Props) {
  const { showToast } = useApp()
  const createOrder = useCreateCustomerOrder()
  // Searchable on the server (name, code or phone): before, only the first 100 customers could be chosen.
  const [pickedCustomer, setPickedCustomer] = useState<CustomerPick | null>(null)
  const [customerError, setCustomerError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    const { form, fd } = readSubmitForm(e)
    const selectedCustomerId = customerId || pickedCustomer?.id || ''
    const description = String(fd.get('description') ?? '').trim()
    const estimatedGoodsValue = String(fd.get('estimatedGoodsValue') ?? '').trim()
    const expectedCompletionDate = String(fd.get('expectedCompletionDate') ?? '').trim()

    if (!selectedCustomerId) {
      setCustomerError('Choose the customer: type a name, phone or code.')
      return
    }

    try {
      const order = await createOrder.mutateAsync({
        customerId: selectedCustomerId,
        description: description || null,
        // Customer orders are always in US dollars: the server sets the currency.
        estimatedGoodsValue: estimatedGoodsValue || null,
        expectedCompletionDate: expectedCompletionDate || null,
        clientMutationId: newClientMutationId(),
      })
      showToast(`Order ${order.orderNumber} created.`, 'success')
      resetFormIfMounted(form)
      setPickedCustomer(null)
      onSuccess?.(order.id)
      onClose()
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to create order.'), 'error')
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title="New Customer Order"
      subtitle="Record an order before goods arrive from the merchant."
      footer={
        <DrawerFooterActions
          onCancel={onClose}
          submitFormId="new-customer-order-form"
          submitLabel="Create Order"
          pendingLabel="Creating…"
          pending={createOrder.isPending}
        />
      }
    >
      <form id="new-customer-order-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        {!customerId && (
          <CustomerCombobox
            label="Customer"
            required
            autoFocus
            value={pickedCustomer}
            onChange={(c) => { setPickedCustomer(c); setCustomerError(null) }}
            error={customerError}
            data-testid="order-customer"
          />
        )}

        <FormField label="Description of goods" hint="Optional">
          <textarea name="description" className={textareaClassName} rows={3} placeholder="e.g. 10 boxes of clothing from supplier X" />
        </FormField>

        <FormField label="Estimated value (USD)" hint="Optional. Customer orders are always in US dollars.">
          <div className="relative">
            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[13px] font-semibold text-[var(--color-text-muted)]">$</span>
            <input name="estimatedGoodsValue" className={`${inputClassName} pl-7`} type="number" min="0" step="0.01" placeholder="0.00" />
          </div>
        </FormField>

        <FormField label="Expected completion date">
          <input name="expectedCompletionDate" className={inputClassName} type="date" />
        </FormField>
      </form>
    </RightDrawer>
  )
}
