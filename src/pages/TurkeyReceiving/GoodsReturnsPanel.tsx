import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { apiErrorMessage } from '../../api/client'
import { cashboxesApi, type ApiCashbox } from '../../api/cashboxes'
import { goodsReturnsApi, type ApiGoodsReturn } from '../../api/goodsReturns'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { formatDateTime, formatMoney } from '../../lib/formatters'

const PHYSICAL: Record<ApiGoodsReturn['physicalStatus'], string> = {
  REQUESTED: 'Return requested',
  SENT_BACK: 'Sent back to the merchant',
  RECEIVED_BY_MERCHANT: 'Received by the merchant',
  REJECTED_BY_MERCHANT: 'Refused by the merchant',
  CANCELLED: 'Cancelled',
}
const REFUND: Record<ApiGoodsReturn['refundStatus'], string> = {
  NOT_APPLICABLE: 'No company money (customer paid the merchant directly)',
  PENDING_APPROVAL: 'Refund waiting for Admin/Owner approval',
  REJECTED: 'Refund rejected',
  APPROVED: 'Approved — merchant has not refunded yet',
  PARTLY_SETTLED: 'Partly refunded by the merchant',
  SETTLED: 'Refunded',
  CLOSED_COMPANY_ABSORBED: 'Closed — company absorbed the rest',
  CLOSED_CUSTOMER_BEARS: 'Closed — customer bears the rest',
}
const METHOD: Record<ApiGoodsReturn['settlements'][number]['method'], string> = {
  MERCHANT_DEDUCTION: 'Deducted from what we owe the merchant',
  MERCHANT_CASH: 'Merchant paid cash',
  COMPANY_WRITE_OFF: 'Company write-off',
}
const NEXT: Record<ApiGoodsReturn['physicalStatus'], Array<ApiGoodsReturn['physicalStatus']>> = {
  REQUESTED: ['SENT_BACK', 'CANCELLED'],
  SENT_BACK: ['RECEIVED_BY_MERCHANT', 'REJECTED_BY_MERCHANT', 'CANCELLED'],
  RECEIVED_BY_MERCHANT: ['CANCELLED'],
  REJECTED_BY_MERCHANT: ['SENT_BACK', 'CANCELLED'],
  CANCELLED: [],
}
const NEXT_LABEL: Partial<Record<ApiGoodsReturn['physicalStatus'], string>> = {
  SENT_BACK: 'Sent back', RECEIVED_BY_MERCHANT: 'Merchant received', REJECTED_BY_MERCHANT: 'Merchant refused', CANCELLED: 'Cancel return',
}

type Mode = null | 'create' | 'approve' | 'reject' | 'settle' | 'close' | 'reverse' | 'cancel' | 'reopen'
const field = 'rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2'

/**
 * Goods returned to the merchant (owner decisions 26 Nov 2026). The physical return is tracked apart from the money.
 * Admin and Owner approve the refund; the customer is credited only when the merchant actually refunds (deduction or
 * cash), or when Admin/Owner decides the company absorbs what the merchant never repaid.
 */
export function GoodsReturnsPanel({ receiving, list, title: panelTitle = 'Goods returns to the merchant', emptyText = 'No goods returned.' }: {
  /** On a receiving: its returns, and recording new ones. */
  receiving?: { id: string; goodsPostedAt?: string | null; noGoodsValue?: boolean; lines?: Array<{ id: string; customer: { code: string; name: string } }> }
  /** Anywhere else (e.g. the Finance workspace): the rows to work on, fetched by the caller's query. */
  list?: { rows: ApiGoodsReturn[]; reload: () => Promise<unknown> }
  title?: string
  emptyText?: string
}) {
  const { can, role } = useAuth()
  const { showToast } = useApp()
  // Money changed: refresh every balance, door amount, order and cashbox shown anywhere (not just this panel).
  const queryClient = useQueryClient()
  const canDecide = role === 'ADMIN' || role === 'OWNER'
  const canSettle = canDecide || role === 'FINANCE'
  const [rows, setRows] = useState<ApiGoodsReturn[]>([])
  const [mode, setMode] = useState<Mode>(null)
  const [target, setTarget] = useState<ApiGoodsReturn | null>(null)
  const [settlementId, setSettlementId] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [text, setText] = useState('')
  const [lineId, setLineId] = useState('')
  const [method, setMethod] = useState<'MERCHANT_DEDUCTION' | 'MERCHANT_CASH'>('MERCHANT_DEDUCTION')
  const [decision, setDecision] = useState<'COMPANY_ABSORBS' | 'CUSTOMER_BEARS'>('CUSTOMER_BEARS')
  const [cashboxes, setCashboxes] = useState<ApiCashbox[]>([])
  const [cashbox, setCashbox] = useState('')
  const [exception, setException] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const receivingId = receiving?.id
  const load = useCallback(async () => {
    if (list) { await list.reload(); return }
    if (!receivingId) return
    try { setRows((await goodsReturnsApi.list(receivingId)).data) } catch { setRows([]) }
  }, [receivingId, list])
  useEffect(() => { if (!list) void load() }, [load, list])
  const shownRows = list ? list.rows : rows
  useEffect(() => {
    if (mode === 'settle' && cashboxes.length === 0) void cashboxesApi.list().then((r) => setCashboxes(r.data)).catch(() => setCashboxes([]))
  }, [mode, cashboxes.length])

  const shared = (receiving?.lines?.length ?? 0) > 1
  const canRecord = Boolean(receiving) && can('receiving:write') && Boolean(receiving?.goodsPostedAt) && !receiving?.noGoodsValue
  if (!list && !canRecord && rows.length === 0) return null

  const reset = () => { setMode(null); setTarget(null); setSettlementId(null); setAmount(''); setText(''); setLineId(''); setException(false); setError(null) }
  const open = (m: Mode, gr: ApiGoodsReturn | null = null) => { reset(); setMode(m); setTarget(gr) }
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setError(null)
    try { await fn(); showToast(done, 'success'); reset(); await load(); void queryClient.invalidateQueries() } catch (e) { setError(apiErrorMessage(e, 'That was refused.')) } finally { setBusy(false) }
  }
  const submit = () => {
    if (mode === 'create') void run(() => goodsReturnsApi.create(receiving!.id, { receivingLineId: shared ? lineId || null : null, returnedValue: amount, reason: text }), 'Goods return recorded.')
    else if (!target && mode !== 'reverse') return
    else if (mode === 'approve') void run(() => goodsReturnsApi.decide(target!.id, { approve: true, approvedValue: amount || undefined, note: text }), 'Refund approved. Nothing is credited until the merchant refunds.')
    else if (mode === 'reject') void run(() => goodsReturnsApi.decide(target!.id, { approve: false, note: text }), 'Refund rejected.')
    else if (mode === 'settle') void run(() => goodsReturnsApi.settle(target!.id, { method, amount, cashboxAccountId: method === 'MERCHANT_CASH' ? cashbox : undefined, note: text || undefined, physicalException: exception || undefined }), 'Merchant refund recorded; the customer is credited.')
    else if (mode === 'close') void run(() => goodsReturnsApi.close(target!.id, { decision, reason: text }), 'Decision recorded.')
    else if (mode === 'reopen') void run(() => goodsReturnsApi.reopen(target!.id, text), 'Refund re-opened.')
    else if (mode === 'cancel') void run(() => goodsReturnsApi.physical(target!.id, 'CANCELLED', text), 'Return cancelled.')
    else if (mode === 'reverse' && settlementId) void run(() => goodsReturnsApi.reverseSettlement(settlementId, text), 'Refund reversed.')
  }
  const title: Record<Exclude<Mode, null>, string> = {
    create: 'Record goods returned to the merchant', approve: `Approve the refund on ${target?.returnNumber ?? ''}`, reject: `Reject the refund on ${target?.returnNumber ?? ''}`,
    settle: `Merchant refund on ${target?.returnNumber ?? ''}`, close: `The merchant does not repay — ${target?.returnNumber ?? ''}`, reverse: 'Reverse a recorded refund', reopen: `Re-open ${target?.returnNumber ?? ''}`, cancel: `Cancel ${target?.returnNumber ?? ''}`,
  }
  const help: Record<Exclude<Mode, null>, string> = {
    create: 'Full or partial. Goods the company paid for need an Admin/Owner refund approval; nothing is credited until the merchant actually refunds.',
    approve: 'The customer will be credited the company-funded share of this value, plus the same share of the commission — but only when the merchant refunds.',
    reject: 'The customer gets no refund for this return.',
    settle: 'Record only money the merchant actually gave back. A deduction can never take more than the company still owes this merchant. The goods must be confirmed as received by the merchant first (Admin/Owner may record an exception).',
    close: 'Decide, case by case, who bears what the merchant did not refund. Company absorbs: the customer is credited now (no cash moves). Customer bears: nothing more is credited.',
    reverse: 'Only for a refund recorded by mistake. The customer owes that part again and the merchant claim re-opens.',
    cancel: 'Only possible while no refund is approved.',
    reopen: 'Only for a "customer bears it" decision made by mistake. The claim on the merchant is open again; the earlier decision stays in the history.',
  }

  return (
    <div className="flex flex-col gap-2 border-b border-[var(--color-border)] py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <dt className="text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">{panelTitle}</dt>
        {canRecord ? <Button size="sm" variant="secondary" onClick={() => open('create')}>Record a return</Button> : null}
      </div>
      {shownRows.length === 0 ? <p className="text-[12.5px] text-[var(--color-text-muted)]">{emptyText}</p> : (
        <ul className="flex flex-col gap-2">
          {shownRows.map((g) => {
            const c = g.currencyCode
            const openClaim = g.refundStatus === 'APPROVED' || g.refundStatus === 'PARTLY_SETTLED'
            return (
              <li key={g.id} className="rounded-[var(--radius-md)] border border-[var(--color-border)] p-2.5 text-[12.5px]">
                <p className="font-semibold">{g.returnNumber}{list ? ` · ${g.receivingNumber}` : ''} · {g.customer.code} {g.customer.name} · returned {formatMoney(g.returnedValue, c)} of {formatMoney(g.goodsValue, c)}{openClaim && Date.now() - new Date(g.createdAt).getTime() > 30 * 86400000 ? <span className="ml-2 rounded-full bg-[var(--color-warning-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-warning-text)]">Over 30 days</span> : null}</p>
                <p className="text-[var(--color-text-secondary)]">Merchant {g.merchant.name} · {PHYSICAL[g.physicalStatus]} · {REFUND[g.refundStatus]}</p>
                <p className="text-[var(--color-text-secondary)]">{g.reason}</p>
                {g.refundGoods ? (
                  <p className="tabular-nums">
                    Refund {formatMoney(g.refundGoods, c)}{Number(g.refundCommission ?? 0) > 0 ? ` + commission ${formatMoney(g.refundCommission!, c)}` : ''} · refunded {formatMoney(g.settledGoods, c)} · still owed by the merchant {formatMoney(g.outstandingGoods, c)}
                  </p>
                ) : null}
                {g.settlements.length ? (
                  <ul className="mt-1 flex flex-col gap-0.5">
                    {g.settlements.map((s) => (
                      <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                        <span>{s.number} · {METHOD[s.method]} · {formatMoney(s.goods, c)}{Number(s.commission) > 0 ? ` + ${formatMoney(s.commission, c)} commission` : ''} · {formatDateTime(s.at)}{s.reversed ? ' · reversed' : ''}</span>
                        {canDecide && !s.reversed ? <Button size="sm" variant="secondary" onClick={() => { open('reverse', g); setSettlementId(s.id) }}>Reverse</Button> : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-2">
                  {can('receiving:write') ? NEXT[g.physicalStatus].filter((n) => n !== 'CANCELLED').map((n) => (
                    <Button key={n} size="sm" variant="secondary" disabled={busy} onClick={() => void run(() => goodsReturnsApi.physical(g.id, n), 'Return updated.')}>{NEXT_LABEL[n]}</Button>
                  )) : null}
                  {can('receiving:write') && NEXT[g.physicalStatus].includes('CANCELLED') && ['NOT_APPLICABLE', 'PENDING_APPROVAL', 'REJECTED'].includes(g.refundStatus) ? <Button size="sm" variant="secondary" onClick={() => open('cancel', g)}>Cancel return</Button> : null}
                  {canDecide && g.refundStatus === 'PENDING_APPROVAL' ? (
                    <>
                      <Button size="sm" onClick={() => { open('approve', g); setAmount(g.returnedValue) }}>Approve refund</Button>
                      <Button size="sm" variant="secondary" onClick={() => open('reject', g)}>Reject</Button>
                    </>
                  ) : null}
                  {canSettle && openClaim ? <Button size="sm" onClick={() => { open('settle', g); setAmount(g.outstandingGoods) }}>Merchant refunded</Button> : null}
                  {canDecide && openClaim ? <Button size="sm" variant="secondary" onClick={() => open('close', g)}>Merchant will not repay</Button> : null}
                  {canDecide && g.refundStatus === 'CLOSED_CUSTOMER_BEARS' ? <Button size="sm" variant="secondary" onClick={() => open('reopen', g)}>Re-open</Button> : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <Modal
        open={mode !== null}
        onClose={reset}
        title={mode ? title[mode] : ''}
        description={mode ? help[mode] : ''}
        footer={(
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={reset} disabled={busy}>Close</Button>
            <Button disabled={busy} onClick={submit}>Save</Button>
          </div>
        )}
      >
        <div className="flex flex-col gap-3 text-[13px]">
          {mode === 'create' && shared ? (
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Customer line</span>
              <select name="line" value={lineId} onChange={(e) => setLineId(e.target.value)} className={field}>
                <option value="">Choose the line returned</option>
                {(receiving?.lines ?? []).map((l) => <option key={l.id} value={l.id}>{l.customer.code} · {l.customer.name}</option>)}
              </select>
            </label>
          ) : null}
          {mode === 'settle' ? (
            <label className="flex flex-col gap-1">
              <span className="font-semibold">How the merchant refunded</span>
              <select name="method" value={method} onChange={(e) => setMethod(e.target.value as typeof method)} className={field}>
                <option value="MERCHANT_DEDUCTION">Deduct from what we owe the merchant</option>
                <option value="MERCHANT_CASH">Merchant paid cash into a cashbox</option>
              </select>
            </label>
          ) : null}
          {mode === 'settle' && method === 'MERCHANT_CASH' ? (
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Cashbox</span>
              <select name="cashbox" value={cashbox} onChange={(e) => setCashbox(e.target.value)} className={field}>
                <option value="">Choose the cashbox</option>
                {cashboxes.filter((b) => b.currency.code === target?.currencyCode).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
          ) : null}
          {mode === 'settle' && target && target.physicalStatus !== 'RECEIVED_BY_MERCHANT' ? (
            canDecide ? (
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={exception} onChange={(e) => setException(e.target.checked)} className="mt-0.5" />
                <span>The merchant has not confirmed receiving the goods. I approve recording this refund as an exception (write the reason in the note).</span>
              </label>
            ) : <p className="text-[var(--color-warning-text)]">The merchant has not confirmed receiving the goods yet. Only the Admin or the Owner can record a refund before that.</p>
          ) : null}
          {mode === 'close' ? (
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Who bears the unrefunded part ({target ? formatMoney(target.outstandingGoods, target.currencyCode) : ''})</span>
              <select name="decision" value={decision} onChange={(e) => setDecision(e.target.value as typeof decision)} className={field}>
                <option value="CUSTOMER_BEARS">The customer bears it (nothing more credited)</option>
                <option value="COMPANY_ABSORBS">The company absorbs it (customer credited now)</option>
              </select>
            </label>
          ) : null}
          {mode === 'create' || mode === 'approve' || mode === 'settle' ? (
            <label className="flex flex-col gap-1">
              <span className="font-semibold">{mode === 'create' ? 'Goods value returned' : mode === 'approve' ? 'Goods value approved' : 'Goods money refunded'}</span>
              <input name="amount" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" className={field} />
            </label>
          ) : null}
          {mode !== null ? (
            <label className="flex flex-col gap-1">
              <span className="font-semibold">{mode === 'settle' ? (exception ? 'Reason for the exception' : 'Note (optional)') : mode === 'approve' ? 'Approval note' : 'Reason'}</span>
              <textarea name="reason" value={text} onChange={(e) => setText(e.target.value)} rows={2} className={field} />
            </label>
          ) : null}
          {error ? <p role="alert" className="text-[var(--color-danger-text)]">{error}</p> : null}
        </div>
      </Modal>
    </div>
  )
}
