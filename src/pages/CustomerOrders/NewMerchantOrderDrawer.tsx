import { apiErrorMessage } from '../../api/client'
import { useApp } from '../../app/providers/AppProvider'
import { DrawerFooterActions, RightDrawer } from '../../components/ui/RightDrawer'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { readSubmitForm, resetFormIfMounted } from '../../lib/formSubmit'
import { useCreateMerchantOrder } from '../../hooks/queries/useCustomerOrders'
import { useCurrencies } from '../../hooks/queries/useMasterData'
import { useMerchantsList } from '../../hooks/queries/useMerchants'

interface Props {
  open: boolean
  onClose: () => void
  customerOrderId: string
  onSuccess?: () => void
}

export function NewMerchantOrderDrawer({ open, onClose, customerOrderId, onSuccess }: Props) {
  const { showToast } = useApp()
  const createMerchantOrder = useCreateMerchantOrder()
  const merchantsQuery = useMerchantsList({ pageSize: 500 })
  const currenciesQuery = useCurrencies()
  const merchants = merchantsQuery.data?.data ?? []
  const currencies = currenciesQuery.data ?? []

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    const { form, fd } = readSubmitForm(e)
    const merchantId = String(fd.get('merchantId') ?? '').trim()
    const description = String(fd.get('description') ?? '').trim()
    const estimatedGoodsValue = String(fd.get('estimatedGoodsValue') ?? '').trim()
    const goodsCurrencyId = String(fd.get('goodsCurrencyId') ?? '').trim()
    const expectedArrivalDate = String(fd.get('expectedArrivalDate') ?? '').trim()
    const notes = String(fd.get('notes') ?? '').trim()

    if (!merchantId) {
      showToast('Please select a merchant.', 'error')
      return
    }

    try {
      await createMerchantOrder.mutateAsync({
        customerOrderId,
        merchantId,
        description: description || null,
        estimatedGoodsValue: estimatedGoodsValue || null,
        goodsCurrencyId: goodsCurrencyId || null,
        expectedArrivalDate: expectedArrivalDate || null,
        notes: notes || null,
      })
      showToast('Merchant order added.', 'success')
      resetFormIfMounted(form)
      onSuccess?.()
      onClose()
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to add merchant order.'), 'error')
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title="Add Merchant"
      subtitle="Track goods expected from one merchant for this order."
      footer={
        <DrawerFooterActions
          onCancel={onClose}
          submitFormId="new-merchant-order-form"
          submitLabel="Add Merchant Order"
          pendingLabel="Adding…"
          pending={createMerchantOrder.isPending}
        />
      }
    >
      <form id="new-merchant-order-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Merchant" required>
          <select name="merchantId" className={inputClassName} required defaultValue="">
            <option value="" disabled>Select merchant…</option>
            {merchants.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </FormField>

        <FormField label="Description">
          <textarea name="description" className={textareaClassName} rows={2} placeholder="Specific goods from this merchant…" />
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

        <FormField label="Expected arrival date">
          <input name="expectedArrivalDate" className={inputClassName} type="date" />
        </FormField>

        <FormField label="Notes">
          <textarea name="notes" className={textareaClassName} rows={2} />
        </FormField>
      </form>
    </RightDrawer>
  )
}
