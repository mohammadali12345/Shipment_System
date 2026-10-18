import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { useCanOpen } from '../../config/useCanOpen'
import { cn } from '../../lib/cn'

/**
 * The shipping journey in one line, so nobody has to guess what comes next.
 * The steps that belong to the page you are on are highlighted.
 */
const STEPS = [
  { n: 1, label: 'Receive Goods', to: '/turkey-receiving', pages: ['/turkey-receiving'] },
  { n: 2, label: 'Create Shipment', to: '/shipments', pages: ['/turkey-receiving', '/shipments'] },
  { n: 3, label: 'Add to Load', to: '/loads', pages: ['/shipments', '/loads'] },
  { n: 4, label: 'Mark Arrived', to: '/lebanon-arrival', pages: ['/loads', '/lebanon-arrival'] },
  { n: 5, label: 'Deliver', to: '/deliveries', pages: ['/lebanon-arrival'] },
] as const

const HINT: Record<string, string> = {
  '/turkey-receiving': 'Record the goods, then choose Create Shipment on the receiving.',
  '/shipments': 'Shipments come from received goods. Then select shipments and choose Add to Load.',
  '/loads': 'Open a load to add shipments, then mark it On the Way.',
  '/lebanon-arrival': 'Mark the load as Arrived to make deliveries, then give them to drivers.',
}

export function ShippingFlowStrip({ pathname }: { pathname: string }) {
  const canOpen = useCanOpen()
  return (
    <div className="mt-3" data-testid="shipping-flow">
      <ol className="scrollbar-thin flex items-center gap-1 overflow-x-auto pb-1" aria-label="Shipping steps">
        {STEPS.map((s, i) => {
          const active = (s.pages as readonly string[]).includes(pathname)
          const open = canOpen(s.to)
          const chip = (
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-semibold whitespace-nowrap transition-colors',
                active
                  ? 'border-[var(--color-brand-link)] bg-[var(--color-info-bg)] text-[var(--color-info-text)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)]',
                open && !active && 'hover:text-[var(--color-text-primary)]',
              )}
            >
              <span
                className={cn(
                  'flex size-[18px] items-center justify-center rounded-full text-[10.5px] font-bold',
                  active ? 'bg-[var(--color-brand-link)] text-[var(--color-on-brand)]' : 'bg-[var(--color-surface-muted)]',
                )}
              >
                {s.n}
              </span>
              {s.label}
            </span>
          )
          return (
            <li key={s.n} className="flex items-center gap-1">
              {open ? <Link to={s.to} aria-current={active ? 'step' : undefined}>{chip}</Link> : chip}
              {i < STEPS.length - 1 ? <ChevronRight className="size-3.5 shrink-0 text-[var(--color-text-faint)]" aria-hidden /> : null}
            </li>
          )
        })}
      </ol>
      {HINT[pathname] ? <p className="mt-1 text-[12.5px] text-[var(--color-text-muted)]">{HINT[pathname]}</p> : null}
    </div>
  )
}
