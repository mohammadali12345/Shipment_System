import { useState } from 'react'
import { useUpdateDeliveryStatus } from '../../hooks/queries/useDeliveries'
import { isRuleCancelled, useCustomerRuleGuard } from '../../components/customers/useCustomerRuleGuard'
import { Button } from '../../components/ui/Button'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { apiErrorMessage } from '../../api/client'
import { ReasonModal } from './depotShared'

type Step = 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED'
const DONE: Record<Step, string> = { OUT_FOR_DELIVERY: 'on the way', DELIVERED: 'delivered', FAILED: 'not delivered' }

/** The driver's own steps, for the depot to record when the driver phones instead of using the app. */
export function DeliverySteps({ delivery: d, customer, toCollect, onChanged }: {
  delivery: { id: string; deliveryStatus: string; goodsHandedOverAt?: string | null }
  /** Name and code. */
  customer: string
  /** Money still to collect, already formatted; null when nothing is due. */
  toCollect: string | null
  onChanged?: () => void
}) {
  const { can } = useAuth()
  const { showToast } = useApp()
  const update = useUpdateDeliveryStatus()
  const { run: runGuarded, dialog } = useCustomerRuleGuard()
  const [ask, setAsk] = useState<'DELIVERED' | 'FAILED' | null>(null)
  if (!can('deliveries:write')) return null
  const save = async (status: Step, reason?: string) => {
    try {
      await runGuarded((overrideReason) => update.mutateAsync({ deliveryId: d.id, input: { status, overrideReason, ...(reason ? { failureReason: reason } : {}) } }))
      showToast(`${customer}: ${DONE[status]}.`, 'success')
      setAsk(null)
      onChanged?.()
    } catch (error) {
      if (!isRuleCancelled(error)) showToast(apiErrorMessage(error, 'The delivery could not be updated.'), 'error')
    }
  }
  const canStart = Boolean(d.goodsHandedOverAt) && ['ASSIGNED', 'DELAYED', 'RESCHEDULED'].includes(d.deliveryStatus)
  return (
    <>
      {canStart ? <Button size="sm" disabled={update.isPending} onClick={() => void save('OUT_FOR_DELIVERY')}>Driver left</Button> : null}
      {d.deliveryStatus === 'OUT_FOR_DELIVERY' ? (
        <>
          <Button size="sm" disabled={update.isPending} onClick={() => setAsk('DELIVERED')}>Delivered</Button>
          <Button size="sm" variant="secondary" disabled={update.isPending} onClick={() => setAsk('FAILED')}>Not delivered</Button>
        </>
      ) : null}
      <ConfirmModal open={ask === 'DELIVERED'} onClose={() => setAsk(null)} title={`Delivered to ${customer}?`} confirmLabel="Delivered"
        description={toCollect ? `${toCollect} is still to collect. This does not record a payment: if the driver took the money, record it first with Collect (Deliveries tab).` : 'Nothing is left to collect.'}
        onConfirm={() => void save('DELIVERED')} />
      {ask === 'FAILED' ? <ReasonModal title={`${customer}: not delivered`} label="Why was it not delivered?" min={3} onClose={() => setAsk(null)} onSubmit={(reason) => void save('FAILED', reason)} /> : null}
      {dialog}
    </>
  )
}
