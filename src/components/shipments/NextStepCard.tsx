import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Clock, OctagonAlert, Sparkles } from 'lucide-react'
import type { ApiShipmentDetail } from '../../api/types'
import { apiErrorMessage } from '../../api/client'
import { useAuth } from '../../app/providers/AuthProvider'
import { useApp } from '../../app/providers/AppProvider'
import { useAssignShipmentsToLoad } from '../../hooks/queries/useShipments'
import { nextStepFor, type NextStep } from '../../lib/nextStep'
import { cn } from '../../lib/cn'
import { AddToLoadModal } from '../../pages/Shipments/AddToLoadModal'
import { AssignDriverModal } from '../shared/AssignDriverModal'
import { Button } from '../ui/Button'

const TONE = {
  todo: { bar: 'bg-[var(--color-brand-link)]', chip: 'bg-[var(--color-info-bg)] text-[var(--color-info-text)]', label: 'Next step', Icon: Sparkles },
  waiting: { bar: 'bg-[var(--color-warning-text)]', chip: 'bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]', label: 'In progress', Icon: Clock },
  done: { bar: 'bg-[var(--color-positive)]', chip: 'bg-[var(--color-success-bg)] text-[var(--color-success-text)]', label: 'Complete', Icon: CheckCircle2 },
  problem: { bar: 'bg-[var(--color-danger-text)]', chip: 'bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]', label: 'Needs attention', Icon: OctagonAlert },
} as const satisfies Record<NextStep['tone'], unknown>

/** Tells the person what happens to this shipment next, with the right button for it. */
export function NextStepCard({ shipment }: { shipment: ApiShipmentDetail }) {
  const { can } = useAuth()
  const { showToast } = useApp()
  const navigate = useNavigate()
  const assignToLoad = useAssignShipmentsToLoad()
  const [loadOpen, setLoadOpen] = useState(false)
  const [driverOpen, setDriverOpen] = useState(false)

  const delivery = shipment.delivery
  const step = nextStepFor({
    status: shipment.status,
    archived: Boolean(shipment.archivedAt),
    hasLoad: Boolean(shipment.load),
    loadStatus: shipment.load?.status ?? null,
    delivery: delivery
      ? {
          deliveryStatus: delivery.deliveryStatus,
          amountDue: delivery.amountDue ?? '0.00',
          amountCollected: delivery.amountCollected ?? '0.00',
          driverName: delivery.driver?.name ?? null,
          currencyCode: shipment.shippingCurrency?.code ?? 'USD',
        }
      : null,
    can: {
      addToLoad: can('loads:write') && can('shipments:write'),
      processArrival: can('arrival:write'),
      assignDriver: can('deliveries:assign'),
      collectPayment: can('collections:write'),
      customerPays: can('finance:write'),
      seeHandOver: can('handovers:read'),
    },
  })
  const tone = TONE[step.tone]

  const resolveTarget = (to: string) =>
    to === '#load' && shipment.load ? `/loads/${shipment.load.id}` : to === '#customer' ? `/customers/${shipment.customerId}` : to

  const runAction = () => {
    const a = step.action
    if (!a) return
    if (a.kind === 'add-to-load') setLoadOpen(true)
    else if (a.kind === 'assign-driver') setDriverOpen(true)
    else navigate(resolveTarget(a.to), a.quick ? { state: { quick: a.quick } } : undefined)
  }

  const handleAssignLoad = async (loadId: string, loadNumber: string) => {
    try {
      await assignToLoad.mutateAsync({ shipmentIds: [shipment.id], loadId })
      showToast(`Added to load ${loadNumber}.`, 'success')
      setLoadOpen(false)
    } catch (error) {
      showToast(apiErrorMessage(error, 'Could not add the shipment to the load.'), 'error')
    }
  }

  return (
    <section
      aria-label="What happens next"
      className="panel-enter relative flex flex-col gap-3 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 pl-5 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between"
    >
      <span aria-hidden className={cn('absolute inset-y-0 left-0 w-1.5', tone.bar)} />
      <div className="min-w-0">
        <p className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold tracking-wide uppercase', tone.chip)}>
          <tone.Icon className="size-3.5" aria-hidden /> {tone.label}
        </p>
        <h3 className="mt-1.5 text-[16px] font-bold text-[var(--color-text-primary)]">{step.title}</h3>
        <p className="mt-0.5 text-[13px] text-[var(--color-text-secondary)]">{step.text}</p>
        {step.also ? (
          <Link to={step.also.to} className="mt-1.5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-[var(--color-brand-link)] hover:underline">
            {step.also.label} <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        ) : null}
      </div>
      {step.action ? (
        <Button onClick={runAction} className="shrink-0 sm:min-w-44">
          <span className="inline-flex items-center gap-1.5">
            {step.action.label} <ArrowRight className="size-4" aria-hidden />
          </span>
        </Button>
      ) : null}

      <AddToLoadModal
        open={loadOpen}
        onClose={() => setLoadOpen(false)}
        shipmentIds={[shipment.id]}
        primaryMethod={shipment.method}
        totalWeightKg={String(shipment.weightKg)}
        onAssign={handleAssignLoad}
        assigning={assignToLoad.isPending}
      />
      {delivery ? (
        <AssignDriverModal
          open={driverOpen}
          onClose={() => setDriverOpen(false)}
          deliveryIds={[delivery.id]}
          suggestedAreaId={shipment.customer?.areaId ?? undefined}
          onAssigned={() => setDriverOpen(false)}
        />
      ) : null}
    </section>
  )
}
