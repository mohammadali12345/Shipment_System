import { Check } from 'lucide-react'
import { cn } from '../../lib/cn'

interface Step {
  key: string
  label: string
}

interface StatusStepperProps {
  steps: Step[]
  currentIndex: number
  className?: string
}

export function StatusStepper({ steps, currentIndex, className }: StatusStepperProps) {
  return (
    <div
      className={cn(
        'rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-5 shadow-[var(--shadow-card)]',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        {steps.map((step, i) => {
          const done = i < currentIndex
          const active = i === currentIndex
          return (
            <div key={step.key} className="flex flex-1 items-center gap-2">
              <div className="flex items-center gap-2">
                <div
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold',
                    done && 'bg-[var(--color-success-bg)] text-[var(--color-success-text)]',
                    active && 'bg-[var(--color-action)] text-[var(--color-text-inverse)]',
                    !done && !active && 'bg-[var(--color-surface-muted)] text-[var(--color-text-muted)]',
                  )}
                >
                  {done ? <Check className="size-3.5" /> : i + 1}
                </div>
                <span
                  className={cn(
                    'hidden text-[12px] font-semibold sm:inline',
                    active ? 'text-[var(--color-text-primary)]' : 'text-[var(--color-text-muted)]',
                  )}
                >
                  {step.label}
                </span>
              </div>
              {i < steps.length - 1 && (
                <div
                  className={cn(
                    'mx-1 hidden h-0.5 flex-1 sm:block',
                    i < currentIndex ? 'bg-[var(--color-success-text)]' : 'bg-[var(--color-border)]',
                  )}
                />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
