import type { ReactNode } from 'react'
import { AlertTriangle, Check, ClipboardList, PackageOpen, Scale, ShieldCheck, type LucideIcon } from 'lucide-react'
import { CodeChip, CustomerAvatar } from '../../components/customers/CustomerCombobox'
import { CustomerMoneyStrip } from '../../components/customers/CustomerMoneyStrip'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useCustomerReceivingContext } from '../../hooks/queries/useCustomers'
import { cn } from '../../lib/cn'
import { formatDate } from '../../lib/formatters'
import { findChoice, fmtKg, MO_STAGE, NEW_ORDER, orderChoices, orderText } from './orderChoices'
import { activeLines, lineDescription, linePieces, STEPS, totalWeight, type OrderChoice, type ReceivingDraft, type ReceivingLineDraft, type Step } from './receivingForm'

const STEP_INFO: Record<Step, { label: string; title: string; text: string; icon: LucideIcon }> = {
  order: { label: 'Customer order', title: 'Whose order is it?', text: 'Choose the customer. Their balance and all their orders appear. Then start a new order or use one of theirs.', icon: ClipboardList },
  goods: { label: 'Goods', title: 'What arrived?', text: 'Merchant, cartons, and how many pieces of each kind.', icon: PackageOpen },
  weight: { label: 'Weight', title: 'Weight and goods value', text: 'All the pieces are weighed together: one weight for everything. Shipping is worked out from it.', icon: Scale },
  review: { label: 'Review', title: 'Check and save', text: 'Nothing is recorded until you save.', icon: ShieldCheck },
}

export function StepTitle({ step }: { step: Step }) {
  return (
    <header className="mb-5">
      <h3 className="font-display text-[1.35rem] leading-tight font-extrabold tracking-[-0.02em] text-[var(--color-text-primary)]">{STEP_INFO[step].title}</h3>
      <p className="mt-1 text-[13.5px] text-[var(--color-text-secondary)]">{STEP_INFO[step].text}</p>
    </header>
  )
}

/** Customer order → Goods → Weight → Review. A step opens once the steps before it are complete. */
export function StepBar({ step, reachable, onStep }: { step: Step; reachable: Step; onStep: (s: Step) => void }) {
  const at = STEPS.indexOf(step)
  const max = STEPS.indexOf(reachable)
  return (
    <ol className="rg-steps" aria-label="Steps">
      {STEPS.map((s, i) => {
        const Icon = STEP_INFO[s].icon
        const done = i < max && i !== at
        return (
          <li key={s} className={cn('rg-step', i === at && 'is-current', done && 'is-done')}>
            <button type="button" disabled={i > max} aria-current={i === at ? 'step' : undefined} onClick={() => onStep(s)} data-testid={`step-${s}`}>
              <span className="rg-step-dot" aria-hidden>{done ? <Check className="size-4" strokeWidth={3} /> : <Icon className="size-4" strokeWidth={2.25} />}</span>
              <span className="rg-step-label">{STEP_INFO[s].label}</span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}

/** One block of the form: a heading and its fields on a quiet surface. */
export function Block({ title, hint, aside, children }: { title?: ReactNode; hint?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="rg-block">
      {title || aside ? (
        <header className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title ? <h4 className="text-[14px] font-bold text-[var(--color-text-primary)]">{title}</h4> : null}
            {hint ? <p className="mt-0.5 text-[12.5px] text-[var(--color-text-muted)]">{hint}</p> : null}
          </div>
          {aside}
        </header>
      ) : null}
      {children}
    </section>
  )
}

export function LineName({ line, n }: { line: ReceivingLineDraft; n: number }) {
  return line.customer ? (
    <span className="flex min-w-0 items-center gap-2">
      <CustomerAvatar id={line.customer.id} name={line.customer.name} size="sm" />
      <span dir="auto" className="truncate">{line.customer.name}</span>
      <CodeChip code={line.customer.code} />
    </span>
  ) : <>Customer {n}</>
}

/** What the order already received, shown before new quantities and weights are typed. */
export function AlreadyReceived({ line }: { line: ReceivingLineDraft }) {
  const o = line.order
  const ctx = useCustomerReceivingContext(o && o.type !== 'NEW' ? line.customer?.id : undefined)
  if (!o || o.type === 'NEW') return null
  const live = ctx.data ? findChoice(ctx.data, o.type === 'MERCHANT_ORDER' ? { merchantOrderId: o.id } : { customerOrderId: o.id }) : null
  const r = live?.received ?? o.received
  return (
    <p className="rg-already" data-testid="already-received">
      <ClipboardList className="mt-px size-4 shrink-0" aria-hidden />
      <span>
        <b>{orderText(o)}</b>{' '}
        {r && r.receivings > 0
          ? <>already has <b>{r.receivings} {r.receivings === 1 ? 'entry' : 'entries'}</b>: {r.pieces} pieces{r.weightKg ? `, ${fmtKg(r.weightKg)}` : ', no weight yet'}. Enter only the new goods.</>
          : 'has nothing received yet.'}
      </span>
    </p>
  )
}

export function OrderOption({ choice, chosen, onChoose }: { choice: OrderChoice; chosen: boolean; onChoose: () => void }) {
  const isNew = choice.type === 'NEW'
  return (
    <button type="button" aria-pressed={chosen} onClick={onChoose} className={cn('rg-option', chosen && 'is-chosen')} data-testid={isNew ? 'new-order' : `choose-${choice.merchantOrderNumber ?? choice.orderNumber}`}>
      <span className="rg-radio" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] font-semibold">
          {orderText(choice)}
          {choice.stage ? <StatusBadge label={MO_STAGE[choice.stage].label} variant={MO_STAGE[choice.stage].variant} /> : null}
        </span>
        <span className="block truncate text-[12px] text-[var(--color-text-muted)]">
          {isNew
            ? 'Made together with these goods. It gets its number when you save.'
            : [choice.merchant?.name, choice.description, choice.received?.receivings ? `${choice.received.pieces} pieces already received` : 'Nothing received yet'].filter(Boolean).join(' · ')}
        </span>
      </span>
    </button>
  )
}

/** The order of one customer of a shared carton. */
export function LineOrderPicker({ line, error, onChoose }: { line: ReceivingLineDraft; error?: string; onChoose: (o: OrderChoice) => void }) {
  const ctx = useCustomerReceivingContext(line.customer?.id)
  return (
    <div className="flex flex-col gap-2" role="group" aria-label={`Order of ${line.customer?.name ?? 'the customer'}`}>
      {error ? <FieldError text={error} /> : null}
      {ctx.isPending ? <span className="skeleton-pulse h-14 rounded-[var(--radius-md)]" /> : null}
      {ctx.isError ? <button type="button" onClick={() => void ctx.refetch()} className="text-left text-[13px] font-semibold text-[var(--color-danger-text)] hover:underline">The orders could not be loaded. Try again</button> : null}
      <OrderOption choice={NEW_ORDER} chosen={line.order?.type === 'NEW'} onChoose={() => onChoose(NEW_ORDER)} />
      {(ctx.data ? orderChoices(ctx.data) : []).map((o) => (
        <OrderOption key={`${o.type}${o.id}`} choice={o} chosen={line.order?.type === o.type && line.order.id === o.id} onChoose={() => onChoose(o)} />
      ))}
    </div>
  )
}

export function FieldError({ text }: { text: string }) {
  return (
    <p role="alert" className="field-error-in flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--color-danger-text)]">
      <AlertTriangle className="size-3.5 shrink-0" aria-hidden />{text}
    </p>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-[13px]">
      <dt className="shrink-0 text-[var(--color-text-muted)]">{label}</dt>
      <dd dir="auto" className="min-w-0 text-right font-semibold break-words text-[var(--color-text-primary)]">{children || <span className="font-normal text-[var(--color-text-faint)]">—</span>}</dd>
    </div>
  )
}

/** Beside the form on a wide screen: who, which order, and what has been typed so far. */
export function SummaryPanel({ draft }: { draft: ReceivingDraft }) {
  const lines = activeLines(draft)
  const weight = totalWeight(draft)
  return (
    <aside className="rg-summary" aria-label="Summary">
      <h3 className="text-[11px] font-bold tracking-[0.08em] text-[var(--color-text-muted)] uppercase">This receiving</h3>
      {lines.map((l, i) => (
        <div key={l.key} className="flex flex-col gap-2 border-b border-[var(--color-border)] pb-3">
          <div className="text-[13.5px] font-bold"><LineName line={l} n={i + 1} /></div>
          {l.customer ? <CustomerMoneyStrip customerId={l.customer.id} compact /> : null}
          {l.customer ? <span className="text-[12.5px] text-[var(--color-text-secondary)]">{orderText(l.order)}</span> : null}
        </div>
      ))}
      <dl>
        <Fact label="Merchant">{draft.merchantName}</Fact>
        <Fact label="Cartons">{draft.parcels}</Fact>
        <Fact label="Pieces">{lines.some((l) => l.pieces) ? String(lines.reduce((t, l) => t + linePieces(l), 0)) : ''}</Fact>
        <Fact label="Weight">{weight ? fmtKg(weight) : lines.some((l) => l.weighLater) ? 'Weigh later' : ''}</Fact>
      </dl>
    </aside>
  )
}

const ARRANGEMENT: Record<ReceivingDraft['arrangement'], string> = { FULL_PAYMENT: 'Full payment', DEPOSIT_PARTIAL: 'Part payment', CREDIT_DEBT: 'Pay later (on account)' }

export function ReviewStep({ draft, goodsTypeName, parcelNumbers, onStep }: {
  draft: ReceivingDraft
  goodsTypeName: (id: string) => string
  parcelNumbers: string | null
  onStep: (s: Step) => void
}) {
  const edit = (s: Step) => (
    <button type="button" onClick={() => onStep(s)} className="shrink-0 text-[12.5px] font-semibold text-[var(--color-brand-link)] hover:underline" aria-label={`Change ${STEP_INFO[s].label.toLowerCase()}`}>Change</button>
  )
  return (
    <div className="grid items-start gap-4 md:grid-cols-2" data-testid="review">
      {activeLines(draft).map((l, i) => (
        <Block key={l.key} title={<LineName line={l} n={i + 1} />} aside={edit('weight')}>
          <dl className="divide-y divide-[var(--color-border)]">
            <Fact label="Order">{orderText(l.order)}</Fact>
            <Fact label="Goods">{[goodsTypeName(l.goodsTypeId), lineDescription(l)].filter(Boolean).join(' · ')}</Fact>
            <Fact label="Pieces">{l.more.length ? `${linePieces(l)}, weighed together` : l.pieces}</Fact>
            <Fact label="Weight">{l.weighLater ? <span className="text-[var(--color-warning-text)]">Weigh later</span> : fmtKg(l.weightKg.replace(/,/g, ''))}</Fact>
            <Fact label="Goods value">{l.noValue ? 'No goods value' : `$${l.value.trim()}`}</Fact>
            {!draft.shared && !l.noValue ? <Fact label="Agreed payment">{ARRANGEMENT[draft.arrangement]}</Fact> : null}
            {!draft.shared && !l.noValue ? <Fact label="Paid to the merchant">{`$${draft.amountPaid.trim() || '0'}`}</Fact> : null}
            {draft.shared && l.merchantName ? <Fact label="Merchant">{l.merchantName}</Fact> : null}
          </dl>
          {l.customer ? <div className="mt-3 border-t border-[var(--color-border)] pt-3 lg:hidden"><CustomerMoneyStrip customerId={l.customer.id} compact /></div> : null}
        </Block>
      ))}
      <Block title={draft.shared ? 'The shared carton' : 'Delivery'} aside={edit('goods')}>
        <dl className="divide-y divide-[var(--color-border)]">
          <Fact label="Merchant">{draft.merchantName}</Fact>
          <Fact label="Cartons">{draft.parcels}</Fact>
          {parcelNumbers ? <Fact label="Numbers after saving">{parcelNumbers}</Fact> : null}
          <Fact label="Bag number">{draft.packageBagNumber}</Fact>
          <Fact label="Supplier document">{draft.externalDocumentNumber}</Fact>
          <Fact label="Received on">{formatDate(draft.receivedAt)}</Fact>
          {draft.notes ? <Fact label="Notes">{draft.notes}</Fact> : null}
        </dl>
      </Block>
    </div>
  )
}
