import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Download, LogOut, MapPin, Package, Phone, Plane, Ship, Truck, Wallet } from 'lucide-react'
import { apiErrorMessage } from '../../api/client'
import { NOTICE_METHODS, portalApi, type PortalShipment, type PortalStage } from '../../api/portal'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { SkyCargoMark } from '../../components/brand/SkyCargoMark'
import { ThemeSwitcher } from '../../components/theme/ThemeSwitcher'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { Segmented } from '../../components/ui/Segmented'
import { PageSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge, type StatusBadgeVariant } from '../../components/ui/StatusBadge'
import { cn } from '../../lib/cn'
import { formatDate, formatMoney } from '../../lib/formatters'

type Tab = 'home' | 'goods' | 'orders' | 'statement' | 'payments'
const TABS: Array<{ value: Tab; label: string }> = [
  { value: 'home', label: 'Home' }, { value: 'goods', label: 'Goods' }, { value: 'orders', label: 'Orders' },
  { value: 'statement', label: 'Statement' }, { value: 'payments', label: 'Payments' },
]
const STEPS: Array<{ stage: PortalStage; label: string }> = [
  { stage: 'TURKEY', label: 'Turkey' }, { stage: 'ON_THE_WAY', label: 'On the way' }, { stage: 'ARRIVED', label: 'Arrived' },
  { stage: 'AT_DEPOT', label: 'Depot' }, { stage: 'OUT_FOR_DELIVERY', label: 'Out' }, { stage: 'DELIVERED', label: 'Delivered' },
]
const METHOD_ICON = { AIR: Plane, SEA: Ship, LAND: Truck } as const
const today = () => new Date().toLocaleDateString('en-CA')

/** The customer's own page: where their goods are, what they owe or hold, and a way to tell us about a payment. */
export function PortalPage() {
  const { user, logout } = useAuth()
  const [tab, setTab] = useState<Tab>('home')
  const summary = useQuery({ queryKey: ['portal', 'summary'], queryFn: ({ signal }) => portalApi.summary(signal), refetchInterval: 60_000 })
  if (summary.isLoading) return <PageSkeleton />
  const s = summary.data
  return (
    <div className="app-canvas min-h-screen flex-col pb-10">
      <header className="sticky top-0 z-20 border-b border-[var(--color-border)] bg-[var(--color-surface)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-3">
          <SkyCargoMark className="size-8 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold">{s ? <><bdi>{s.customer.name}</bdi> <span className="whitespace-nowrap">({s.customer.code})</span></> : user?.name}</p>
            <p className="hidden text-[12px] text-[var(--color-text-muted)] sm:block">SKY CARGO · your goods and account</p>
          </div>
          <span className="hidden sm:block"><ThemeSwitcher /></span>
          <Button size="sm" variant="secondary" aria-label="Sign out" icon={<LogOut className="size-4" />} onClick={() => void logout()}><span className="hidden sm:inline">Sign out</span></Button>
        </div>
        <div className="mx-auto max-w-4xl overflow-x-auto px-4 pb-3"><Segmented label="Sections" options={TABS} value={tab} onChange={setTab} /></div>
      </header>
      <main className="mx-auto flex max-w-4xl flex-col gap-4 px-4 pt-4">
        {!s ? <p role="alert" className="text-sm text-[var(--color-danger-text)]">{apiErrorMessage(summary.error, 'Your page could not be loaded. Please try again.')}</p> : null}
        {s && tab === 'home' ? <Overview s={s} go={setTab} /> : null}
        {tab === 'goods' ? <Goods /> : null}
        {tab === 'orders' ? <Orders /> : null}
        {tab === 'statement' ? <Statement /> : null}
        {s && tab === 'payments' ? <Payments currency={s.currencies[0] ?? 'USD'} /> : null}
      </main>
    </div>
  )
}

function Overview({ s, go }: { s: NonNullable<ReturnType<typeof portalApi.summary> extends Promise<infer T> ? T : never>; go: (t: Tab) => void }) {
  const tiles = [
    { label: 'In Turkey', value: s.goods.inTurkey, icon: Package },
    { label: 'On the way', value: s.goods.onTheWay, icon: Plane },
    { label: 'In Lebanon', value: s.goods.inLebanon, icon: MapPin },
    { label: 'Delivered', value: s.goods.delivered, icon: CheckCircle2 },
  ]
  return (
    <>
      {s.money.length ? s.money.map((m) => (
        <section key={m.currency} className="ui-card grid grid-cols-1 gap-3 p-4 sm:grid-cols-3" aria-label={`Money in ${m.currency}`}>
          <Figure label="You owe" value={formatMoney(m.owes, m.currency)} tone={Number(m.owes) > 0 ? 'danger' : 'muted'} hint={Number(m.goodsOwed) > 0 ? `Of which goods: ${formatMoney(m.goodsOwed, m.currency)}` : undefined} />
          <Figure label="Your credit with us" value={formatMoney(m.credit, m.currency)} tone={Number(m.credit) > 0 ? 'success' : 'muted'} hint="Money you paid that is not used yet" />
          <Figure label="To pay at delivery" value={formatMoney(m.dueAtDelivery, m.currency)} tone="muted" hint="Shipping still to pay on goods not delivered" />
        </section>
      )) : <section className="ui-card p-4 text-sm">Your account is ready. Your money will show here after your first shipment.</section>}
      <RecentNews />
      {s.pendingNotices.length ? (
        <p className="ui-card flex items-center gap-2 p-3 text-sm"><Wallet className="size-4 text-[var(--color-warning-text)]" aria-hidden />
          The office is checking {s.pendingNotices.length} payment(s) you told us about: {s.pendingNotices.map((n) => formatMoney(n.amount, n.currency)).join(', ')}.</p>
      ) : null}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="My goods">
        {tiles.map((t) => (
          <button key={t.label} type="button" onClick={() => go('goods')} className="ui-card flex items-center gap-3 p-4 text-left hover:border-[var(--color-brand-primary)]">
            <t.icon className="size-6 text-[var(--color-brand-primary)]" aria-hidden />
            <span><span className="block text-2xl font-bold">{t.value}</span><span className="text-[12.5px] text-[var(--color-text-muted)]">{t.label}</span></span>
          </button>
        ))}
      </section>
      <section className="ui-card p-4 text-sm leading-relaxed">
        <h2 className="mb-1 font-semibold">How to pay</h2>
        <p>Pay at our office, to the driver when your goods arrive, or by transfer. After a transfer, open <button type="button" className="font-semibold text-[var(--color-brand-link)] underline" onClick={() => go('payments')}>Payments</button> and tell us: the office checks it and it then shows on your statement.</p>
      </section>
    </>
  )
}

/**
 * What changed for the customer lately: a payment they told us about was received, or was not. Asked again every
 * minute (and when they come back to the page), so they learn it without having to open Payments.
 */
function RecentNews() {
  const q = useQuery({ queryKey: ['portal', 'notices'], queryFn: ({ signal }) => portalApi.notices(signal), refetchInterval: 60_000, refetchOnWindowFocus: true })
  const weekAgo = Date.now() - 7 * 86400000
  const news = (q.data?.data ?? []).filter((n) => n.status !== 'PENDING' && n.reviewedAt && new Date(n.reviewedAt).getTime() >= weekAgo)
  if (!news.length) return null
  return (
    <section className="ui-card flex flex-col gap-2 p-3 text-sm" aria-label="News about your payments" aria-live="polite">
      {news.map((n) => (
        <p key={n.id} className="flex items-start gap-2">
          {n.status === 'CONFIRMED'
            ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[var(--color-success-text)]" aria-hidden />
            : <Wallet className="mt-0.5 size-4 shrink-0 text-[var(--color-danger-text)]" aria-hidden />}
          <span>
            {n.status === 'CONFIRMED'
              ? <>Your payment of <b>{formatMoney(n.amount, n.currency)}</b> was received on {formatDate(n.reviewedAt!)}. Thank you.</>
              : <>Your payment of <b>{formatMoney(n.amount, n.currency)}</b> was not found by the office{n.reviewNote ? `: ${n.reviewNote}` : '.'} Please contact us.</>}
          </span>
        </p>
      ))}
    </section>
  )
}

function Figure({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone: 'danger' | 'success' | 'muted' }) {
  return (
    <div>
      <p className="text-[12.5px] font-semibold text-[var(--color-text-muted)]">{label}</p>
      <p className={cn('text-2xl font-bold', tone === 'danger' && 'text-[var(--color-danger-text)]', tone === 'success' && 'text-[var(--color-success-text)]')}>{value}</p>
      {hint ? <p className="text-[12px] text-[var(--color-text-muted)]">{hint}</p> : null}
    </div>
  )
}

function Goods() {
  const [show, setShow] = useState<'active' | 'delivered' | 'all'>('active')
  const q = useQuery({ queryKey: ['portal', 'shipments'], queryFn: ({ signal }) => portalApi.shipments(signal), refetchInterval: 60_000 })
  if (q.isLoading) return <PageSkeleton />
  const rows = (q.data?.data ?? []).filter((r) => show === 'all' || (show === 'delivered' ? r.stage === 'DELIVERED' : r.stage !== 'DELIVERED'))
  return (
    <>
      <Segmented label="Show" value={show} onChange={setShow} options={[{ value: 'active', label: 'Not delivered yet' }, { value: 'delivered', label: 'Delivered' }, { value: 'all', label: 'All' }]} />
      {rows.length === 0 ? <EmptyState title="Nothing here" message={show === 'active' ? 'You have no goods on the way right now.' : 'No goods to show.'} /> : rows.map((r) => <GoodsCard key={r.id} r={r} />)}
    </>
  )
}

function GoodsCard({ r }: { r: PortalShipment }) {
  const at = STEPS.findIndex((x) => x.stage === r.stage)
  const Icon = r.method ? METHOD_ICON[r.method] : Package
  return (
    <article className="ui-card flex flex-col gap-3 p-4" aria-label={`Goods ${r.number}`}>
      <header className="flex flex-wrap items-start gap-2">
        <Icon className="mt-0.5 size-5 text-[var(--color-brand-primary)]" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-bold">{r.number} <span className="font-normal text-[var(--color-text-muted)]">· {r.goodsType}</span></p>
          <p className="text-[13px] text-[var(--color-text-secondary)]">{r.description} · {r.parcels} carton(s){r.weightKg ? ` · ${Number(r.weightKg)} kg` : ''} · received {formatDate(r.receivedAt)}</p>
        </div>
        <StatusBadge label={r.stage === 'PROBLEM' ? 'Needs attention' : STEPS[at]?.label ?? ''} variant={r.stage === 'DELIVERED' ? 'success' : r.stage === 'PROBLEM' ? 'danger' : 'info'} />
      </header>
      {r.stage !== 'PROBLEM' ? (
        <ol className="grid grid-cols-6 gap-1" aria-label="Progress">
          {STEPS.map((x, i) => (
            <li key={x.stage} className="flex flex-col gap-1">
              <span className={cn('h-1.5 rounded-full', i <= at ? 'bg-[var(--color-brand-primary)]' : 'bg-[var(--color-border)]')} />
              <span className={cn('text-[10.5px] leading-tight', i === at ? 'font-bold' : 'text-[var(--color-text-muted)]')}>{x.label}</span>
            </li>
          ))}
        </ol>
      ) : null}
      <p className="text-sm font-semibold">{r.stageText}</p>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-[var(--color-text-secondary)]">
        {r.load?.departed ? <span>Left Turkey: {formatDate(r.load.departed)}</span> : null}
        {r.load?.expected && !r.load.arrived ? <span>Expected: {formatDate(r.load.expected)}</span> : null}
        {r.load?.arrived ? <span>Arrived: {formatDate(r.load.arrived)}{r.load.place ? ` (${r.load.place})` : ''}</span> : null}
        {r.delivery?.plannedFor && r.stage !== 'DELIVERED' ? <span>Delivery day: {formatDate(r.delivery.plannedFor)}</span> : null}
        {r.delivery?.deliveredAt ? <span>Delivered: {formatDate(r.delivery.deliveredAt)}</span> : null}
        {r.delivery?.driver ? <span className="flex items-center gap-1">Driver: {r.delivery.driver.name}{r.delivery.driver.phone ? <a className="ml-1 flex items-center gap-1 font-semibold text-[var(--color-brand-link)]" href={`tel:${r.delivery.driver.phone}`}><Phone className="size-3.5" aria-hidden />{r.delivery.driver.phone}</a> : null}</span> : null}
      </div>
      {r.currency ? (
        <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-[var(--color-border)] pt-2 text-sm">
          <span>Shipping: <b>{formatMoney(r.shippingCharge, r.currency)}</b></span>
          {r.toPayAtDelivery && Number(r.toPayAtDelivery) > 0 ? <span>To pay at delivery: <b className="text-[var(--color-danger-text)]">{formatMoney(r.toPayAtDelivery, r.currency)}</b></span> : r.stage !== 'DELIVERED' && r.toPayAtDelivery ? <span className="text-[var(--color-success-text)]">Nothing to pay at delivery</span> : null}
        </div>
      ) : null}
    </article>
  )
}

const ORDER_STATUS: Record<string, [string, StatusBadgeVariant]> = {
  OPEN: ['Open', 'info'], IN_PROGRESS: ['Buying', 'info'], FULLY_RECEIVED: ['All received in Turkey', 'success'], PARTIALLY_SHIPPED: ['Partly shipped', 'partial'],
  SHIPPED: ['Shipped', 'success'], COMPLETED: ['Completed', 'success'], CANCELLED: ['Cancelled', 'neutral'],
}
function Orders() {
  const q = useQuery({ queryKey: ['portal', 'orders'], queryFn: ({ signal }) => portalApi.orders(signal), refetchInterval: 120_000 })
  if (q.isLoading) return <PageSkeleton />
  const rows = q.data?.data ?? []
  if (!rows.length) return <EmptyState title="No orders" message="Orders the office opens for you show here." />
  return rows.map((o) => {
    const [label, variant] = ORDER_STATUS[o.status] ?? [o.status, 'neutral']
    const value = o.confirmedGoodsValue ?? o.estimatedGoodsValue
    return (
      <article key={o.id} className="ui-card flex flex-col gap-1 p-4" aria-label={`Order ${o.orderNumber}`}>
        <header className="flex flex-wrap items-center gap-2"><b className="flex-1">{o.orderNumber}</b><StatusBadge label={label} variant={variant} /></header>
        <p className="text-sm">{o.description}</p>
        <p className="text-[13px] text-[var(--color-text-secondary)]">
          Opened {formatDate(o.createdAt)}{o.expectedCompletionDate ? ` · expected ${formatDate(o.expectedCompletionDate)}` : ''} · {o.receivedParts} part(s) received in Turkey
          {value && o.currency ? ` · goods ${formatMoney(value, o.currency)}` : ''}{Number(o.depositCollected) > 0 && o.currency ? ` · deposit paid ${formatMoney(o.depositCollected, o.currency)}` : ''}
        </p>
        {o.notes ? <p className="text-[13px] text-[var(--color-text-muted)]">{o.notes}</p> : null}
      </article>
    )
  })
}

function Statement() {
  const { showToast } = useApp()
  const q = useQuery({ queryKey: ['portal', 'statement'], queryFn: ({ signal }) => portalApi.statement(signal), refetchInterval: 120_000 })
  if (q.isLoading) return <PageSkeleton />
  const sections = q.data?.data ?? []
  return (
    <>
      <div className="flex justify-end"><Button size="sm" variant="secondary" icon={<Download className="size-4" />} onClick={() => portalApi.statementPdf().catch((e) => showToast(apiErrorMessage(e, 'The statement could not be downloaded.'), 'error'))}>Download PDF</Button></div>
      {!sections.length ? <EmptyState title="No movements yet" message="Charges and payments will show here." /> : sections.map((s) => (
        <section key={s.currency} className="ui-card overflow-hidden" aria-label={`Statement ${s.currency}`}>
          <header className="flex items-center justify-between p-4"><h2 className="font-semibold">{s.currency}</h2>
            <span className="text-sm">{Number(s.balance) > 0 ? 'You owe ' : Number(s.balance) < 0 ? 'Your credit ' : 'Balance '}<b>{formatMoney(Math.abs(Number(s.balance)).toFixed(2), s.currency)}</b></span></header>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-[13px]">
              <thead className="bg-[var(--color-surface-muted)] text-left text-[11.5px] uppercase text-[var(--color-text-muted)]"><tr><th className="p-2">Date</th><th className="p-2">What</th><th className="p-2 text-right">Charge</th><th className="p-2 text-right">Paid</th><th className="p-2 text-right">Balance</th></tr></thead>
              <tbody>{s.entries.map((e) => (
                <tr key={e.id} className="border-t border-[var(--color-border)]">
                  <td className="whitespace-nowrap p-2">{formatDate(e.date)}</td><td className="p-2">{e.description}</td>
                  <td className="p-2 text-right">{Number(e.charge) ? formatMoney(e.charge, s.currency) : ''}</td>
                  <td className="p-2 text-right text-[var(--color-success-text)]">{Number(e.paid) ? formatMoney(e.paid, s.currency) : ''}</td>
                  <td className="p-2 text-right font-semibold">{formatMoney(e.balance, s.currency)}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </section>
      ))}
    </>
  )
}

const NOTICE_STATUS: Record<string, [string, StatusBadgeVariant]> = { PENDING: ['Being checked', 'warning'], CONFIRMED: ['Received', 'success'], REJECTED: ['Not found', 'danger'] }
function Payments({ currency }: { currency: string }) {
  const { showToast } = useApp()
  const qc = useQueryClient()
  const [form, setForm] = useState({ amount: '', method: NOTICE_METHODS[0] as string, paidOn: today(), reference: '', note: '' })
  const q = useQuery({ queryKey: ['portal', 'notices'], queryFn: ({ signal }) => portalApi.notices(signal), refetchInterval: 60_000, refetchOnWindowFocus: true })
  const send = useMutation({
    mutationFn: () => portalApi.sendNotice({ ...form, reference: form.reference || undefined, note: form.note || undefined }),
    onSuccess: () => { showToast('Thank you. The office will check your payment.', 'success'); setForm((f) => ({ ...f, amount: '', reference: '', note: '' })); void qc.invalidateQueries({ queryKey: ['portal'] }) },
    onError: (e) => showToast(apiErrorMessage(e, 'Your payment could not be sent.'), 'error'),
  })
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))
  return (
    <>
      <form className="ui-card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (!send.isPending) send.mutate() }} aria-label="Tell us about a payment">
        <h2 className="font-semibold sm:col-span-2">Tell us about a payment</h2>
        <p className="text-[13px] text-[var(--color-text-muted)] sm:col-span-2">This does not move money by itself. The office checks it, then it shows on your statement.</p>
        <FormField label={`Amount (${currency})`} required><input className={inputClassName} inputMode="decimal" value={form.amount} onChange={set('amount')} placeholder="0.00" required /></FormField>
        <FormField label="How you paid" required><select className={inputClassName} value={form.method} onChange={set('method')}>{NOTICE_METHODS.map((m) => <option key={m}>{m}</option>)}</select></FormField>
        <FormField label="Date paid" required><input type="date" className={inputClassName} value={form.paidOn} max={today()} onChange={set('paidOn')} required /></FormField>
        <FormField label="Transfer number or reference"><input className={inputClassName} value={form.reference} onChange={set('reference')} maxLength={100} /></FormField>
        <FormField label="Note" className="sm:col-span-2"><input className={inputClassName} value={form.note} onChange={set('note')} maxLength={500} /></FormField>
        <div className="sm:col-span-2"><Button type="submit" loading={send.isPending} disabled={!form.amount}>Send to the office</Button></div>
      </form>
      {(q.data?.data ?? []).map((n) => {
        const [label, variant] = NOTICE_STATUS[n.status]
        return (
          <article key={n.id} className="ui-card flex flex-wrap items-center gap-3 p-3 text-sm">
            <b>{formatMoney(n.amount, n.currency)}</b><span className="flex-1 text-[var(--color-text-secondary)]">{n.method} · {formatDate(n.paidOn)}{n.reference ? ` · ${n.reference}` : ''}{n.reviewNote && n.status === 'REJECTED' ? ` · ${n.reviewNote}` : ''}</span>
            <StatusBadge label={label} variant={variant} />
          </article>
        )
      })}
    </>
  )
}
