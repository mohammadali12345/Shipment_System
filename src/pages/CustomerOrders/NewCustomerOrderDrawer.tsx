import { apiErrorMessage, newClientMutationId } from '../../api/client'
import { useApp } from '../../app/providers/AppProvider'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { readSubmitForm, resetFormIfMounted } from '../../lib/formSubmit'
import { useCreateCustomerOrder } from '../../hooks/queries/useCustomerOrders'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { PackagePlus } from 'lucide-react'
import { useAuth } from '../../app/providers/AuthProvider'
import { CustomerMoneyStrip } from '../../components/customers/CustomerMoneyStrip'
import { CustomerPreviousOrders } from '../../components/customers/CustomerPreviousOrders'
import { Button } from '../../components/ui/Button'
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
  const { can } = useAuth()
  const navigate = useNavigate()
  const thenGoods = useRef(false)
  const shownCustomer = customerId || pickedCustomer?.id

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
      if (thenGoods.current) {
        onClose()
        navigate('/turkey-receiving', { state: { customerId: selectedCustomerId, customerOrderId: order.id } })
        return
      }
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
      subtitle="The customer’s balance and previous orders show here while you make the order."
      width="wide"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={createOrder.isPending} className="mr-auto">Cancel</Button>
          <Button type="submit" form="new-customer-order-form" variant={can('receiving:write') ? 'secondary' : 'primary'} disabled={createOrder.isPending} onClick={() => { thenGoods.current = false }}>Create order only</Button>
          {can('receiving:write') ? (
            <Button type="submit" form="new-customer-order-form" loading={createOrder.isPending} icon={<PackagePlus className="size-4" />} onClick={() => { thenGoods.current = true }}>Create order and receive goods</Button>
          ) : null}
        </div>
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
        {open && shownCustomer ? <CustomerMoneyStrip customerId={shownCustomer} title="Balance now" /> : null}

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
      {open && shownCustomer ? <div className="mt-5"><CustomerPreviousOrders customerId={shownCustomer} /></div> : null}
    </RightDrawer>
  )
}
