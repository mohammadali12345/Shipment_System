import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import { useState } from 'react'
import { apiErrorMessage } from '../../api/client'
import { cashboxesApi } from '../../api/cashboxes'
import { driverMoneyApi, type DriverShortageAction } from '../../api/driverMoney'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { ReverseModal, type ReverseTarget } from '../../components/finance/ReverseModal'
import { Button } from '../../components/ui/Button'
import { Card, CardHeader } from '../../components/ui/Card'
import { inputClassName, selectClassName, textareaClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { formatDateTime, formatMoney } from '../../lib/formatters'

type Kind = DriverShortageAction['kind']
const KIND_LABEL: Record<Kind, string> = { REPAYMENT: 'Repaid in cash', EARNINGS_DEDUCTION: 'Deducted from earnings', WRITE_OFF: 'Written off' }

/**
 * Driver shortage (owner decisions S1–S5): cash repayment (hand-over rights), deduction from earnings owed (Admin/Owner,
 * the driver acknowledges), write-off (Admin, company loss). Each action is reversible only as a mistake (Admin).
 */
export function DriverShortagePanel({ driverId, driverName }: { driverId: string; driverName: string }) {
  const { can, role } = useAuth()
  const { showToast } = useApp()
  const qc = useQueryClient()
  const money = useQuery({ queryKey: ['driver-money', driverId], queryFn: ({ signal }) => driverMoneyApi.forDriver(driverId, signal), enabled: can('handovers:read') })
  const actions = useQuery({ queryKey: ['driver-shortage-actions', driverId], queryFn: ({ signal }) => driverMoneyApi.shortageActions(driverId, signal), enabled: can('handovers:read') })
  const [kind, setKind] = useState<Kind | null>(null)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [cashbox, setCashbox] = useState('')
  const [ack, setAck] = useState(false)
  const [ackName, setAckName] = useState('')
  const [reverse, setReverse] = useState<ReverseTarget | null>(null)
  const cashboxes = useQuery({ queryKey: ['cashboxes', 'all'], queryFn: ({ signal }) => cashboxesApi.list(undefined, signal), enabled: kind === 'REPAYMENT' })
  const reset = () => { setKind(null); setAmount(''); setReason(''); setCashbox(''); setAck(false); setAckName('') }
  const save = useMutation({
    mutationFn: () => driverMoneyApi.shortageAction(driverId, { kind: kind!, amount, reason, cashboxAccountId: kind === 'REPAYMENT' ? cashbox : undefined, driverAcknowledged: kind === 'EARNINGS_DEDUCTION' ? ack : undefined, acknowledgedName: kind === 'EARNINGS_DEDUCTION' ? ackName : undefined }),
    onSuccess: () => { showToast('Shortage updated.', 'success'); reset(); void qc.invalidateQueries() },
    onError: (e) => showToast(apiErrorMessage(e, 'That was refused.'), 'error'),
  })
  if (!can('handovers:read')) return null
  const shortage = money.data?.shortage ?? '0.00'
  const earnings = money.data?.earningsOwed ?? '0.00'
  const code = money.data?.currency?.code ?? 'USD'
  const owes = Number(shortage) > 0
  const history = actions.data?.data ?? []
  if (!owes && history.length === 0) return null

  return (
    <Card accent="finance" className="overflow-hidden">
      <CardHeader bordered title="Shortage" subtitle={owes ? `${driverName} owes ${formatMoney(shortage, code)} · earnings owed to the driver ${formatMoney(earnings, code)}` : 'Nothing outstanding'} icon={AlertTriangle} accent="finance" />
      <div className="flex flex-col gap-3 p-4">
        {owes ? (
          <div className="flex flex-wrap gap-2">
            {can('handovers:write') ? <Button size="sm" onClick={() => { reset(); setKind('REPAYMENT'); setAmount(shortage) }}>Driver repays cash</Button> : null}
            {role === 'ADMIN' || role === 'OWNER' ? <Button size="sm" variant="secondary" disabled={Number(earnings) <= 0} onClick={() => { reset(); setKind('EARNINGS_DEDUCTION'); setAmount(Math.min(Number(shortage), Number(earnings)).toFixed(2)) }}>Deduct from earnings</Button> : null}
            {role === 'ADMIN' ? <Button size="sm" variant="secondary" onClick={() => { reset(); setKind('WRITE_OFF'); setAmount(shortage) }}>Write off</Button> : null}
          </div>
        ) : null}
        {history.length ? (
          <ul className="flex flex-col gap-1.5 text-[12.5px]">
            {history.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2 transition-shadow duration-150 hover:shadow-sm">
                <span className={a.reversedAt ? 'text-[var(--color-text-muted)] line-through' : ''}>
                  {a.actionNumber} · {KIND_LABEL[a.kind]} · <span className="tabular-nums font-semibold">{formatMoney(a.amount, code)}</span> · {a.reason}{a.acknowledgedName ? ` · acknowledged by ${a.acknowledgedName}` : ''} · {formatDateTime(a.occurredAt)}
                </span>
                {!a.reversedAt && can('finance:reverse') ? <Button size="sm" variant="ghost" onClick={() => setReverse({ kind: 'DRIVER_SHORTAGE_ACTION', id: a.id, label: `${a.actionNumber} · ${KIND_LABEL[a.kind]} ${formatMoney(a.amount, code)}` })}>Reverse</Button> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <Modal
        open={kind !== null}
        onClose={reset}
        title={kind ? KIND_LABEL[kind] : ''}
        description={kind === 'EARNINGS_DEDUCTION' ? 'No cash moves: the company owes the driver less, and the shortage goes down by the same amount. The driver must agree.' : kind === 'WRITE_OFF' ? 'The company absorbs the shortage. It is recorded as a company loss.' : 'The driver pays the shortage back in cash.'}
        footer={(
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={reset} disabled={save.isPending}>Cancel</Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending}>Save</Button>
          </div>
        )}
      >
        <div className="flex flex-col gap-3 text-[13px]">
          <label className="flex flex-col gap-1"><span className="font-semibold">Amount</span><input name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClassName} /></label>
          {kind === 'REPAYMENT' ? (
            <label className="flex flex-col gap-1"><span className="font-semibold">Cashbox</span>
              <select name="cashbox" value={cashbox} onChange={(e) => setCashbox(e.target.value)} className={selectClassName}>
                <option value="">Choose the cashbox</option>
                {(cashboxes.data?.data ?? []).filter((b) => b.currency.code === code).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
          ) : null}
          <label className="flex flex-col gap-1"><span className="font-semibold">Reason</span><textarea name="reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClassName} /></label>
          {kind === 'EARNINGS_DEDUCTION' ? (
            <>
              <label className="flex items-start gap-2"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5" /><span>The driver agrees to this deduction.</span></label>
              <label className="flex flex-col gap-1"><span className="font-semibold">Driver's name (as acknowledgement)</span><input name="ackName" value={ackName} onChange={(e) => setAckName(e.target.value)} className={inputClassName} /></label>
            </>
          ) : null}
        </div>
      </Modal>
      <ReverseModal target={reverse} onClose={() => { setReverse(null); void qc.invalidateQueries() }} />
    </Card>
  )
}
