import { Landmark } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import type { CashCountRow, CashMovementKind, CashMovementRow, CashSummaryRow } from '../../api/cashControl'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { ReverseModal, type ReverseTarget } from '../../components/finance/ReverseModal'
import { Button } from '../../components/ui/Button'
import { BusinessDateInput } from '../../components/forms/BusinessDateInput'
import { SectionHeading } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { FormField, inputClassName, selectClassName, textareaClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { StatCard } from '../../components/ui/StatCard'
import { TableSkeleton } from '../../components/ui/Skeleton'
import {
  useCashCounts,
  useCashMovements,
  useCashSummary,
  useDecideCashCount,
  useRecordCashCount,
  useRecordCashMovement,
} from '../../hooks/queries/useCashControl'
import { formatDateTime, formatMoney } from '../../lib/formatters'
import { moneyInputError, parseMoneyInput } from '../../lib/moneyInput'

const KIND_LABEL: Record<CashMovementKind, string> = {
  OPENING_BALANCE: 'Opening balance',
  OWNER_INJECTION: 'Owner put money in',
  COMPANY_INJECTION: 'Company put money in',
  OWNER_WITHDRAWAL: 'Owner took money out',
}

const COUNT_STATUS_LABEL: Record<CashCountRow['status'], string> = {
  MATCHED: 'Matched',
  PENDING_APPROVAL: 'Waiting for approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
}

function MovementModal({
  onClose,
  boxes,
  initialKind,
  initialBoxId,
}: {
  onClose: () => void
  boxes: CashSummaryRow[]
  initialKind: CashMovementKind
  initialBoxId: string
}) {
  const { showToast } = useApp()
  const record = useRecordCashMovement()
  const [kind, setKind] = useState(initialKind)
  const [boxId, setBoxId] = useState(initialBoxId)
  const [amount, setAmount] = useState('')
  const [person, setPerson] = useState('')
  const [reason, setReason] = useState('')
  const [date, setDate] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [duplicate, setDuplicate] = useState(false)

  const box = boxes.find((b) => b.id === boxId)
  const out = kind === 'OWNER_WITHDRAWAL'

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const amountError = moneyInputError(amount)
    if (amountError) return setError(amountError)
    if (!boxId) return setError('Choose the cashbox.')
    if (reason.trim().length < 5) return setError('Write the reason (at least 5 characters).')
    setError(null)
    try {
      await record.mutateAsync({
        kind,
        accountId: boxId,
        amount: parseMoneyInput(amount)!,
        person: person.trim() || undefined,
        reason: reason.trim(),
        occurredAt: date || undefined,
        confirmDuplicate: duplicate || undefined,
      })
      showToast(`${KIND_LABEL[kind]}: ${formatMoney(parseMoneyInput(amount)!, box?.currency.code ?? 'USD')} recorded.`, 'success')
      onClose()
    } catch (err) {
      const message = apiErrorMessage(err, 'Could not record this.')
      if (/just recorded|confirm it/i.test(message)) setDuplicate(true)
      setError(message)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={KIND_LABEL[kind]}
      description="This is not income and not an expense. It only changes the cash in the box, and stays in the history."
      mobileSheet
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={record.isPending}>Cancel</Button>
          <Button type="submit" form="cash-movement-form" disabled={record.isPending}>
            {record.isPending ? 'Saving…' : duplicate ? 'Record it again' : 'Save'}
          </Button>
        </>
      }
    >
      <form id="cash-movement-form" onSubmit={submit} className="flex flex-col gap-4">
        <FormField label="What happened?">
          <select className={selectClassName} value={kind} onChange={(e) => setKind(e.target.value as CashMovementKind)} disabled={record.isPending}>
            {(Object.keys(KIND_LABEL) as CashMovementKind[]).map((k) => (
              <option key={k} value={k}>{KIND_LABEL[k]}</option>
            ))}
          </select>
        </FormField>
        <FormField label="Cashbox" required>
          <select className={selectClassName} value={boxId} onChange={(e) => setBoxId(e.target.value)} disabled={record.isPending}>
            <option value="">Select cashbox…</option>
            {boxes.map((b) => (
              <option key={b.id} value={b.id}>{b.name} · {b.currency.code} · {formatMoney(b.balance, b.currency.code)}</option>
            ))}
          </select>
        </FormField>
        <FormField label={`Amount${box ? ` (${box.currency.code})` : ''}`} required error={error ?? undefined} hint={out ? 'Cannot be more than the cash in the box.' : undefined}>
          <input className={inputClassName} inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setDuplicate(false) }} disabled={record.isPending} />
        </FormField>
        <FormField label={out ? 'Who took it?' : 'Who put it in?'} hint="Optional.">
          <input className={inputClassName} value={person} onChange={(e) => setPerson(e.target.value)} maxLength={120} disabled={record.isPending} />
        </FormField>
        <BusinessDateInput label="Date" valueIso={date} hint="DD/MM/YYYY. Leave empty for now." onChangeIso={setDate} />
        <FormField label="Reason" required>
          <textarea className={textareaClassName} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} disabled={record.isPending} />
        </FormField>
      </form>
    </Modal>
  )
}

function CountModal({ box, onClose }: { box: CashSummaryRow; onClose: () => void }) {
  const { showToast } = useApp()
  const record = useRecordCashCount()
  const [counted, setCounted] = useState('')
  const [why, setWhy] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = /^0+(\.0{1,2})?$/.test(counted.trim()) ? '0.00' : parseMoneyInput(counted)
    if (!clean) return setError('Enter the cash you counted, e.g. 1,250.50 (use 0 if the box is empty).')
    setError(null)
    try {
      const result = await record.mutateAsync({ accountId: box.id, countedAmount: clean, explanation: why.trim() || undefined })
      showToast(result.status === 'MATCHED' ? 'The count matches the system.' : 'The difference was recorded and is waiting for approval.', result.status === 'MATCHED' ? 'success' : 'info')
      onClose()
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not record the count.'))
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Count cash — ${box.name}`}
      description={`The system shows ${formatMoney(box.balance, box.currency.code)}. Count what is physically in the box.`}
      mobileSheet
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={record.isPending}>Cancel</Button>
          <Button type="submit" form="cash-count-form" disabled={record.isPending}>{record.isPending ? 'Saving…' : 'Save count'}</Button>
        </>
      }
    >
      <form id="cash-count-form" onSubmit={submit} className="flex flex-col gap-4">
        <FormField label={`Cash counted (${box.currency.code})`} required error={error ?? undefined}>
          <input className={inputClassName} inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} disabled={record.isPending} autoFocus />
        </FormField>
        <FormField label="If there is a difference, explain it" hint="Required when the count does not match. Nothing changes until an approver decides.">
          <textarea className={textareaClassName} rows={2} value={why} onChange={(e) => setWhy(e.target.value)} maxLength={500} disabled={record.isPending} />
        </FormField>
      </form>
    </Modal>
  )
}

function DecisionModal({ count, onClose }: { count: CashCountRow; onClose: () => void }) {
  const { showToast } = useApp()
  const decide = useDecideCashCount()
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  const go = async (decision: 'APPROVE' | 'REJECT') => {
    if (decision === 'REJECT' && note.trim().length < 5) return setError('Write why you reject it (at least 5 characters).')
    setError(null)
    try {
      await decide.mutateAsync({ id: count.id, decision, note: note.trim() || undefined })
      showToast(decision === 'APPROVE' ? 'Approved. The cashbox now matches the count.' : 'Rejected. Nothing was changed.', 'success')
      onClose()
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not save the decision.'))
    }
  }

  const diff = Number(count.difference)
  return (
    <Modal
      open
      onClose={onClose}
      title={`Cash difference — ${count.countNumber}`}
      description={`${count.account.label ?? 'Cashbox'}: counted ${formatMoney(count.countedAmount, count.currency.code)}, system ${formatMoney(count.systemBalance, count.currency.code)}`}
      mobileSheet
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={decide.isPending}>Close</Button>
          <Button variant="danger" onClick={() => go('REJECT')} disabled={decide.isPending}>Reject</Button>
          <Button onClick={() => go('APPROVE')} disabled={decide.isPending}>Approve</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[13px]">
        <p>
          {diff < 0 ? 'Cash is missing: ' : 'Extra cash was found: '}
          <strong>{formatMoney(String(Math.abs(diff)), count.currency.code)}</strong>
          {count.explanation ? ` — “${count.explanation}”` : ''}
        </p>
        <p className="text-[var(--color-text-secondary)]">
          Approving posts one adjustment so the system matches the count. It is not an expense and not income. Rejecting records the difference and changes nothing.
        </p>
        <FormField label="Note" error={error ?? undefined}>
          <textarea className={textareaClassName} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} disabled={decide.isPending} />
        </FormField>
      </div>
    </Modal>
  )
}

export function CashboxesPage() {
  const { can } = useAuth()
  const canFund = can('cash:write')
  const canCount = can('cash:count')
  const canApprove = can('finance:approve')
  const canReverse = can('finance:reverse')
  const summary = useCashSummary()
  const movements = useCashMovements()
  const counts = useCashCounts()
  const boxes = summary.data?.data ?? []

  const [movementOpen, setMovementOpen] = useState<{ kind: CashMovementKind; boxId: string } | null>(null)
  const [countBox, setCountBox] = useState<CashSummaryRow | null>(null)
  const [decideRow, setDecideRow] = useState<CashCountRow | null>(null)
  const [reverseTarget, setReverseTarget] = useState<ReverseTarget | null>(null)

  if (summary.isLoading && !summary.data) {
    return (
      <div className="page-container">
        <TableSkeleton rows={4} />
      </div>
    )
  }

  const waiting = (counts.data?.data ?? []).filter((c) => c.status === 'PENDING_APPROVAL')

  return (
    <div className="page-container flex flex-col gap-6">
      <h1 className="sr-only">Cash</h1>

      {canFund ? (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={() => setMovementOpen({ kind: 'OPENING_BALANCE', boxId: boxes[0]?.id ?? '' })}>Opening balance</Button>
          <Button variant="secondary" size="sm" onClick={() => setMovementOpen({ kind: 'OWNER_INJECTION', boxId: boxes[0]?.id ?? '' })}>Put money in</Button>
          <Button variant="secondary" size="sm" onClick={() => setMovementOpen({ kind: 'OWNER_WITHDRAWAL', boxId: boxes[0]?.id ?? '' })}>Take money out</Button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
        {boxes.map((b) => (
          <div key={b.id} className="flex flex-col gap-2">
            <StatCard label={b.name} value={formatMoney(b.balance, b.currency.code)} icon={Landmark} accent="finance" />
            <div className="flex flex-wrap items-center gap-2 px-1 text-[12px] text-[var(--color-text-secondary)]">
              {b.lastCount ? (
                <span>Last count {formatDateTime(b.lastCount.countedAt)} · {COUNT_STATUS_LABEL[b.lastCount.status]}</span>
              ) : (
                <span>Never counted</span>
              )}
              {b.pendingCounts > 0 ? <span className="font-semibold">{b.pendingCounts} waiting for approval</span> : null}
              {canCount ? (
                <button type="button" className="ml-auto font-semibold text-[var(--color-brand-link)] hover:underline" onClick={() => setCountBox(b)}>Count cash</button>
              ) : null}
              <Link to={`/accounts?highlight=${b.id}`} className="font-semibold text-[var(--color-brand-link)] hover:underline">Ledger</Link>
            </div>
          </div>
        ))}
      </div>

      {waiting.length > 0 ? (
        <section>
          <SectionHeading label="Cash differences waiting for approval" accent="finance" />
          <DataTable>
            <table className="ui-table w-full min-w-[640px]">
              <thead>
                <tr><th>Count</th><th>Cashbox</th><th className="col-numeric">Difference</th><th>Explanation</th><th>Counted by</th><th /></tr>
              </thead>
              <tbody>
                {waiting.map((c) => (
                  <tr key={c.id}>
                    <td>{c.countNumber}</td>
                    <td>{c.account.label ?? 'Cashbox'}</td>
                    <td className="col-numeric">{formatMoney(c.difference, c.currency.code)}</td>
                    <td>{c.explanation ?? '—'}</td>
                    <td>{c.createdBy.name}</td>
                    <td>{canApprove ? <Button size="sm" variant="secondary" onClick={() => setDecideRow(c)}>Review</Button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTable>
        </section>
      ) : null}

      <section>
        <SectionHeading label="Money put in and taken out" accent="finance" />
        <DataTable>
          <table className="ui-table w-full min-w-[720px]">
            <thead>
              <tr><th>No.</th><th>What</th><th>Cashbox</th><th className="col-numeric">Amount</th><th>Who / why</th><th>Date</th>{canReverse ? <th /> : null}</tr>
            </thead>
            <tbody>
              {(movements.data?.data ?? []).length === 0 ? (
                <tr><td colSpan={canReverse ? 7 : 6} className="text-center text-[var(--color-text-muted)]">Nothing recorded yet.</td></tr>
              ) : (
                (movements.data?.data ?? []).map((m: CashMovementRow) => (
                  <tr key={m.id} className={m.reversedAt ? 'opacity-60' : undefined}>
                    <td>{m.movementNumber}{m.reversedAt ? ' · Reversed' : ''}</td>
                    <td>{KIND_LABEL[m.kind]}</td>
                    <td>{m.account.label ?? 'Cashbox'}</td>
                    <td className="col-numeric">{formatMoney(m.amount, m.currency.code)}</td>
                    <td>{[m.person, m.reason].filter(Boolean).join(' — ')}</td>
                    <td>{formatDateTime(m.occurredAt)}</td>
                    {canReverse ? (
                      <td>
                        {m.reversedAt ? null : (
                          <Button size="sm" variant="secondary" onClick={() => setReverseTarget({ kind: 'CASH_MOVEMENT', id: m.id, label: `${KIND_LABEL[m.kind]} ${m.movementNumber} · ${formatMoney(m.amount, m.currency.code)}` })}>Reverse</Button>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </DataTable>
      </section>

      <section>
        <SectionHeading label="Cash counts" accent="finance" />
        <DataTable>
          <table className="ui-table w-full min-w-[720px]">
            <thead>
              <tr><th>No.</th><th>Cashbox</th><th className="col-numeric">Counted</th><th className="col-numeric">System</th><th className="col-numeric">Difference</th><th>Status</th><th>Date</th></tr>
            </thead>
            <tbody>
              {(counts.data?.data ?? []).length === 0 ? (
                <tr><td colSpan={7} className="text-center text-[var(--color-text-muted)]">No counts yet.</td></tr>
              ) : (
                (counts.data?.data ?? []).map((c) => (
                  <tr key={c.id}>
                    <td>{c.countNumber}</td>
                    <td>{c.account.label ?? 'Cashbox'}</td>
                    <td className="col-numeric">{formatMoney(c.countedAmount, c.currency.code)}</td>
                    <td className="col-numeric">{formatMoney(c.systemBalance, c.currency.code)}</td>
                    <td className="col-numeric">{formatMoney(c.difference, c.currency.code)}</td>
                    <td>{COUNT_STATUS_LABEL[c.status]}</td>
                    <td>{formatDateTime(c.countedAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </DataTable>
      </section>

      {can('finance:sensitive') ? (
        <p className="text-[13px]">
          <Link to="/data-checks" className="font-semibold text-[var(--color-brand-link)] hover:underline">Run the data checks</Link>
          <span className="text-[var(--color-text-secondary)]"> — looks for money that does not add up.</span>
        </p>
      ) : null}

      {movementOpen ? (
        <MovementModal
          key={`${movementOpen.kind}-${movementOpen.boxId}`}
          onClose={() => setMovementOpen(null)}
          boxes={boxes}
          initialKind={movementOpen.kind}
          initialBoxId={movementOpen.boxId}
        />
      ) : null}
      {countBox ? <CountModal key={countBox.id} box={countBox} onClose={() => setCountBox(null)} /> : null}
      {decideRow ? <DecisionModal key={decideRow.id} count={decideRow} onClose={() => setDecideRow(null)} /> : null}
      <ReverseModal target={reverseTarget} onClose={() => setReverseTarget(null)} />
    </div>
  )
}
