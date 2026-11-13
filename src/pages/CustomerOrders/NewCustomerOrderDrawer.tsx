import { apiErrorMessage, newClientMutationId } from '../../api/client'
import { useApp } from '../../app/providers/AppProvider'
import { DrawerFooterActions, RightDrawer } from '../../components/ui/RightDrawer'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { readSubmitForm, resetFormIfMounted } from '../../lib/formSubmit'
import { useCreateCustomerOrder } from '../../hooks/queries/useCustomerOrders'
import { useCustomers } from '../../hooks/queries/useCustomers'
import { useCurrencies } from '../../hooks/queries/useMasterData'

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
  const customersQuery = useCustomers({ pageSize: 500, activeOnly: true })
  const currenciesQuery = useCurrencies()
  const customers = customersQuery.data?.data ?? []
  const currencies = currenciesQuery.data ?? []

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    const { form, fd } = readSubmitForm(e)
    const selectedCustomerId = customerId || String(fd.get('customerId') ?? '').trim()
    const description = String(fd.get('description') ?? '').trim()
    const estimatedGoodsValue = String(fd.get('estimatedGoodsValue') ?? '').trim()
    const goodsCurrencyId = String(fd.get('goodsCurrencyId') ?? '').trim()
    const expectedCompletionDate = String(fd.get('expectedCompletionDate') ?? '').trim()
    const notes = String(fd.get('notes') ?? '').trim()

    if (!selectedCustomerId) {
      showToast('Please select a customer.', 'error')
      return
    }
    if (!description) {
      showToast('Please enter a description of the goods.', 'error')
      return
    }

    try {
      const order = await createOrder.mutateAsync({
        customerId: selectedCustomerId,
        description,
        estimatedGoodsValue: estimatedGoodsValue || null,
        goodsCurrencyId: goodsCurrencyId || null,
        expectedCompletionDate: expectedCompletionDate || null,
        notes: notes || null,
        clientMutationId: newClientMutationId(),
      })
      showToast(`Order ${order.orderNumber} created.`, 'success')
      resetFormIfMounted(form)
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
          <FormField label="Customer" required>
            <select name="customerId" className={inputClassName} required defaultValue="">
              <option value="" disabled>Select customer…</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.code})</option>
              ))}
            </select>
          </FormField>
        )}

        <FormField label="Description of goods" required>
          <textarea name="description" className={textareaClassName} rows={3} required placeholder="e.g. 10 boxes of clothing from supplier X" />
        </FormField>

        <div className="grid grid-cols-2 gap-3">
          <FormField label="Estimated value">
            <input name="estimatedGoodsValue" className={inputClassName} type="number" min="0" step="0.01" placeholder="0.00" />
          </FormField>
          <FormField label="Currency">
            <select name="goodsCurrencyId" className={inputClassName} defaultValue="">
              <option value="">— none —</option>
              {currencies.map((c) => (
                <option key={c.id} value={c.id}>{c.code} {c.name}</option>
              ))}
            </select>
          </FormField>
        </div>

        <FormField label="Expected completion date">
          <input name="expectedCompletionDate" className={inputClassName} type="date" />
        </FormField>

        <FormField label="Notes">
          <textarea name="notes" className={textareaClassName} rows={2} placeholder="Any notes for the team…" />
        </FormField>
      </form>
    </RightDrawer>
  )
}
