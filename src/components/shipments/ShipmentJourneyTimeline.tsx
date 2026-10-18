import { cn } from '../../lib/cn'
import { journeyForShipment, type JourneyStep } from '../../lib/shipmentJourney'

export function ShipmentJourneyTimeline({
  status,
  hasReceiving,
  hasLoad,
  hasDelivery,
}: {
  status: string
  hasReceiving: boolean
  hasLoad: boolean
  hasDelivery: boolean
}) {
  const { steps, activeIndex } = journeyForShipment({
    status,
    receiving: hasReceiving ? {} : null,
    load: hasLoad ? {} : null,
    delivery: hasDelivery ? {} : null,
  })

  return (
    <ol className="flex flex-col gap-0 sm:flex-row sm:items-start sm:justify-between sm:gap-2">
      {steps.map((step, index) => (
        <JourneyNode
          key={step.id}
          step={step}
          state={index < activeIndex ? 'done' : index === activeIndex ? 'current' : 'upcoming'}
          showConnector={index < steps.length - 1}
        />
      ))}
    </ol>
  )
}

function JourneyNode({
  step,
  state,
  showConnector,
}: {
  step: JourneyStep
  state: 'done' | 'current' | 'upcoming'
  showConnector: boolean
}) {
  return (
    <li className="relative flex flex-1 flex-col items-start sm:items-center sm:text-center">
      <div className="flex items-center gap-2 sm:flex-col sm:gap-1.5">
        <span
          className={cn(
            'flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold transition-all duration-200',
            state === 'done' && 'bg-[var(--color-positive)] text-[var(--color-on-brand)]',
            state === 'current' &&
              'bg-[var(--color-action)] text-[var(--color-text-inverse)] ring-4 ring-[var(--color-info-bg)] scale-105',
            state === 'upcoming' && 'bg-[var(--color-surface-muted)] text-[var(--color-text-muted)] ring-1 ring-[var(--color-border)]',
          )}
        >
          {state === 'done' ? '✓' : state === 'current' ? '●' : '○'}
        </span>
        <span
          className={cn(
            'text-[12px] font-semibold leading-tight transition-colors duration-200',
            state === 'current' ? 'text-[var(--color-text-primary)]' : 'text-[var(--color-text-muted)]',
          )}
        >
          {step.label}
        </span>
      </div>
      {showConnector ? (
        <span
          className="absolute top-3.5 left-7 hidden h-px w-[calc(100%-1.75rem)] bg-[var(--color-border)] sm:left-[calc(50%+1rem)] sm:block sm:w-[calc(100%-2rem)]"
          aria-hidden
        />
      ) : null}
    </li>
  )
}
