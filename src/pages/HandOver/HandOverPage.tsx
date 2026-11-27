import { ReverseModal, type ReverseTarget } from '../../components/finance/ReverseModal'
import { HandCoins, MoreHorizontal, TriangleAlert, Truck, Wallet } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useUrlParam } from '../../hooks/useUrlState'
import { apiErrorMessage } from '../../api/client'
import type { DriverMoneyOverviewRow } from '../../api/driverMoney'
import { useAuth } from '../../app/providers/AuthProvider'
import { useApp } from '../../app/providers/AppProvider'
import { CashboxSelect } from '../../components/finance/CashboxSelect'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { Button } from '../../components/ui/Button'
import { SectionHeading } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FormField, inputClassName, selectClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { Pagination } from '../../components/ui/Pagination'
import { StatCard } from '../../components/ui/StatCard'
import { TableSkeleton } from '../../components/ui/Skeleton'
import {
  useCreateHandover,
  useDriverAdvanceRepaid,
  useDriverMoneyOverview,
  useGiveDriverAdvance,
  useHandovers,
  usePayDriverEarnings,
} from '../../hooks/queries/useDriverMoney'
import { compareDecimalStrings, formatDate, formatDateTime, formatMoney, isPositiveDecimal } from '../../lib/formatters'
import { moneyInputError, parseMoneyInput } from '../../lib/moneyInput'

type CashLegKind = 'advance' | 'advance-back' | 'earnings'

const CASH_LEG_TEXT: Record<CashLegKind, { title: string; button: string; cashLabel: string; amountLabel: string; hint: string }> = {
  advance: {
    title: 'Give Advance',
    button: 'Give Advance',
    cashLabel: 'Cash is paid from',
    amountLabel: 'Amount given',
    hint: 'The driver will owe this back. It is kept apart from the cash they hold.',
  },
  'advance-back': {
    title: 'Advance Paid Back',
    button: 'Save',
    cashLabel: 'Cash goes into',
    amountLabel: 'Amount paid back',
    hint: 'Use this when the driver pays an advance back in cash.',
  },
  earnings: {
    title: 'Pay Driver Earnings',
    button: 'Pay Earnings',
    cashLabel: 'Cash is paid from',
    amountLabel: 'Amount paid',
    hint: 'This pays what the company owes the driver for deliveries.',
  },
}

function sumByCurrency(rows: DriverMoneyOverviewRow[], pick: (row: DriverMoneyOverviewRow) => string) {
  const totals = new Map<string, number>()
  for (const row of rows) {
    const code = row.money.currency?.code ?? 'USD'
    totals.set(code, (totals.get(code) ?? 0) + Number.parseFloat(pick(row) || '0'))
  }
  const parts = [...totals.entries()].filter(([, amount]) => amount > 0).map(([code, amount]) => formatMoney(amount.toFixed(2), code))
  return parts.length ? parts.join(' · ') : formatMoney('0.00', 'USD')
}

export function HandOverPage() {
  const { can } = useAuth()
  const [shortageFix, setShortageFix] = useState<ReverseTarget | null>(null)
  const { showToast } = useApp()
  const overview = useDriverMoneyOverview()

  const [historyPage, setHistoryPage] = useState(1)
  const [historyDriver, setHistoryDriver] = useState('')
  const [historyFrom, setHistoryFrom] = useState('')
  const [historyTo, setHistoryTo] = useState('')
  const PAGE_SIZE = 25
  const history = useHandovers({ page: historyPage, pageSize: PAGE_SIZE, driverId: historyDriver || undefined })

  const [handoverFor, setHandoverFor] = useState<DriverMoneyOverviewRow | null>(null)
  const [cashLeg, setCashLeg] = useState<{ kind: CashLegKind; row: DriverMoneyOverviewRow } | null>(null)
  const [menuId, setMenuId] = useState<string | null>(null)

  const rows = overview.data?.data ?? []
  // /hand-over?driverId=<id> (from a workspace or a driver's profile) opens that driver's hand over directly.
  const [driverParam, setDriverParam] = useUrlParam('driverId')
  useEffect(() => {
    if (!driverParam || !can('handovers:write')) return
    const row = rows.find((r) => r.driver.id === driverParam)
    if (row) { setHandoverFor(row); setDriverParam(null) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverParam, rows])
  const totals = useMemo(
    () => ({
      holding: sumByCurrency(rows, (r) => r.money.cashHeld),
      missing: sumByCurrency(rows, (r) => r.money.shortage),
      advances: sumByCurrency(rows, (r) => r.money.advanceOutstanding),
      owedToDrivers: sumByCurrency(rows, (r) => r.money.earningsOwed),
    }),
    [rows],
  )

  if (overview.isLoading && !overview.data) {
    return (
      <div className="page-container">
        <TableSkeleton rows={5} />
      </div>
    )
  }

  const canWrite = can('handovers:write')
  const canFinance = can('finance:write')

  return (
    <div className="page-container flex flex-col gap-5">
      <h1 className="sr-only">Hand Over Money</h1>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Drivers are holding" value={totals.holding} icon={Wallet} accent="delivery" hint="Customer cash not yet handed over" />
        <StatCard label="Missing money" value={totals.missing} icon={TriangleAlert} accent="warning" hint="Confirmed shortages, still owed" />
        <StatCard label="Advances to drivers" value={totals.advances} icon={HandCoins} accent="finance" hint="Not paid back yet" />
        <StatCard label="We owe drivers" value={totals.owedToDrivers} icon={Truck} accent="ops" hint="Delivery earnings not paid yet" />
      </div>

      {rows.length === 0 ? (
        <EmptyState title="No drivers yet" message="Add a driver first. Their money will appear here." />
      ) : (
        <>
        <div className="flex flex-col gap-3 md:hidden" aria-label="Drivers">
          {rows.map((row) => {
            const code = row.money.currency?.code ?? 'USD'
            const holding = isPositiveDecimal(row.money.cashHeld)
            return (
              <article key={row.driver.id} className="ui-card flex flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold">{row.driver.name}</p>
                    <p className="text-[12px] text-[var(--color-text-muted)]">{row.driver.code} · {row.driver.phone}</p>
                  </div>
                  <p className="shrink-0 text-[11.5px] text-[var(--color-text-muted)]">
                    Last: {row.lastHandover ? formatDate(row.lastHandover.handedOverAt) : '—'}
                  </p>
                </div>
                <dl className="grid grid-cols-2 gap-2 rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] p-3 text-[12.5px]">
                  <div><dt className="text-[var(--color-text-muted)]">Holding</dt><dd className="font-bold tabular-nums">{formatMoney(row.money.cashHeld, code)}</dd></div>
                  <div><dt className="text-[var(--color-text-muted)]">Missing</dt><dd className={`font-bold tabular-nums ${isPositiveDecimal(row.money.shortage) ? 'text-[var(--color-danger-text)]' : ''}`}>{formatMoney(row.money.shortage, code)}</dd></div>
                  <div><dt className="text-[var(--color-text-muted)]">Advance owed</dt><dd className="font-bold tabular-nums">{formatMoney(row.money.advanceOutstanding, code)}</dd></div>
                  <div><dt className="text-[var(--color-text-muted)]">We owe</dt><dd className="font-bold tabular-nums">{formatMoney(row.money.earningsOwed, code)}</dd></div>
                </dl>
                <div className="flex gap-2">
                  {canWrite ? (
                    <Button className="flex-1" disabled={!holding} onClick={() => setHandoverFor(row)}>Hand Over</Button>
                  ) : null}
                  {canFinance ? (
                    <>
                      <Button variant="secondary" size="sm" onClick={() => setCashLeg({ kind: 'advance', row })}>Give Advance</Button>
                      <Button variant="secondary" size="sm" onClick={() => setCashLeg({ kind: 'earnings', row })}>Pay Earnings</Button>
                    </>
                  ) : null}
                </div>
              </article>
            )
          })}
        </div>
        <DataTable className="hidden md:block">
          <table className="ui-table w-full">
            <thead>
              <tr>
                <th>Driver</th>
                <th className="col-numeric">Holding</th>
                <th className="col-numeric">Missing</th>
                <th className="col-numeric">Advance owed</th>
                <th className="col-numeric">We owe</th>
                <th>Last hand over</th>
                <th className="w-40" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const code = row.money.currency?.code ?? 'USD'
                const holding = isPositiveDecimal(row.money.cashHeld)
                return (
                  <tr key={row.driver.id}>
                    <td>
                      <p className="font-semibold">{row.driver.name}</p>
                      <p className="text-[12px] text-[var(--color-text-muted)]">{row.driver.code} · {row.driver.phone}</p>
                    </td>
                    <td className="col-numeric tabular-nums">{formatMoney(row.money.cashHeld, code)}</td>
                    <td className="col-numeric tabular-nums">
                      {isPositiveDecimal(row.money.shortage) ? (
                        <span className="font-semibold text-[var(--color-danger-text)]">{formatMoney(row.money.shortage, code)}</span>
                      ) : (
                        formatMoney(row.money.shortage, code)
                      )}
                    </td>
                    <td className="col-numeric tabular-nums">{formatMoney(row.money.advanceOutstanding, code)}</td>
                    <td className="col-numeric tabular-nums">{formatMoney(row.money.earningsOwed, code)}</td>
                    <td>{row.lastHandover ? formatDate(row.lastHandover.handedOverAt) : '—'}</td>
                    <td>
                      <div className="flex items-center justify-end gap-2">
                        {canWrite ? (
                          <Button size="sm" disabled={!holding} onClick={() => setHandoverFor(row)}>
                            Hand Over
                          </Button>
                        ) : null}
                        {canFinance ? (
                          <ActionMenu
                            open={menuId === row.driver.id}
                            onClose={() => setMenuId(null)}
                            trigger={
                              <Button
                                size="sm"
                                variant="secondary"
                                aria-label={`More actions for ${row.driver.name}`}
                                icon={<MoreHorizontal className="size-4" />}
                                onClick={() => setMenuId(menuId === row.driver.id ? null : row.driver.id)}
                              />
                            }
                            items={[
                              { label: 'Give Advance', onClick: () => setCashLeg({ kind: 'advance', row }) },
                              { label: 'Advance Paid Back', onClick: () => setCashLeg({ kind: 'advance-back', row }) },
                              { label: 'Pay Earnings', onClick: () => setCashLeg({ kind: 'earnings', row }) },
                            ]}
                          />
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </DataTable>
        </>
      )}

      <section className="flex flex-col gap-3">
        <SectionHeading label="Hand-over history" accent="delivery" />

        {/* Filters */}
        <div className="flex flex-wrap items-end gap-3">
          <FormField label="Driver" className="min-w-[180px]">
            <select
              className={selectClassName}
              value={historyDriver}
              onChange={(e) => { setHistoryDriver(e.target.value); setHistoryPage(1) }}
            >
              <option value="">All drivers</option>
              {rows.map((r) => (
                <option key={r.driver.id} value={r.driver.id}>{r.driver.name}</option>
              ))}
            </select>
          </FormField>
          <FormField label="From">
            <input
              type="date"
              className={inputClassName}
              value={historyFrom}
              onChange={(e) => { setHistoryFrom(e.target.value); setHistoryPage(1) }}
            />
          </FormField>
          <FormField label="To">
            <input
              type="date"
              className={inputClassName}
              value={historyTo}
              onChange={(e) => { setHistoryTo(e.target.value); setHistoryPage(1) }}
            />
          </FormField>
          {(historyDriver || historyFrom || historyTo) && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => { setHistoryDriver(''); setHistoryFrom(''); setHistoryTo(''); setHistoryPage(1) }}
            >
              Clear
            </Button>
          )}
        </div>

        {history.isLoading && !history.data ? (
          <TableSkeleton rows={5} cols={7} />
        ) : (() => {
          const allRows = history.data?.data ?? []
          const filtered = allRows.filter((h) => {
            if (historyFrom && h.handedOverAt < historyFrom) return false
            if (historyTo && h.handedOverAt.slice(0, 10) > historyTo) return false
            return true
          })
          if (filtered.length === 0) {
            return <EmptyState icon={HandCoins} title="No hand overs" message="No hand overs match the selected filters." />
          }
          return (
            <>
              <ul className="flex flex-col gap-2 md:hidden" aria-label="Hand-over history">
                {filtered.map((h) => (
                  <li key={h.id} className="ui-card p-3 text-[12.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold">{h.handoverNumber} · {h.driver.name}</p>
                      <p className="text-[var(--color-text-muted)]">{formatDateTime(h.handedOverAt)}</p>
                    </div>
                    <p className="mt-1 tabular-nums">
                      Received {formatMoney(h.amountReceived, h.currency.code)}
                      {Number.parseFloat(h.shortageRecorded) > 0 ? ` · Missing ${formatMoney(h.shortageRecorded, h.currency.code)}` : ''}
                      {Number.parseFloat(h.stillHolding) > 0 ? ` · Still holding ${formatMoney(h.stillHolding, h.currency.code)}` : ''}
                    </p>
                    <p className="text-[var(--color-text-muted)]">By {h.createdBy.name}</p>
                  </li>
                ))}
              </ul>
              <DataTable className="hidden md:block">
                <table className="ui-table w-full">
                  <thead>
                    <tr>
                      <th>Number</th>
                      <th>Date</th>
                      <th>Driver</th>
                      <th className="col-numeric">Received</th>
                      <th className="col-numeric">Kept back</th>
                      <th className="col-numeric">Missing</th>
                      <th className="col-numeric">Still holding</th>
                      <th>By</th>
                      {can('finance:reverse') ? <th /> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((h) => {
                      const keptBack = (Number.parseFloat(h.earningsApplied) + Number.parseFloat(h.advanceApplied)).toFixed(2)
                      const hasShortage = Number.parseFloat(h.shortageRecorded) > 0
                      return (
                        <tr key={h.id} title={[h.deductionReason, h.shortageReason].filter(Boolean).join(' · ') || undefined}>
                          <td><span className="font-mono text-[12px]">{h.handoverNumber}</span></td>
                          <td className="text-[var(--color-text-secondary)]">{formatDateTime(h.handedOverAt)}</td>
                          <td className="font-medium">{h.driver.name}</td>
                          <td className="col-numeric tabular-nums font-semibold">{formatMoney(h.amountReceived, h.currency.code)}</td>
                          <td className="col-numeric tabular-nums text-[var(--color-text-secondary)]">{formatMoney(keptBack, h.currency.code)}</td>
                          <td className="col-numeric tabular-nums">
                            {hasShortage ? (
                              <span className="font-semibold text-[var(--color-danger-text)]">{formatMoney(h.shortageRecorded, h.currency.code)}</span>
                            ) : (
                              <span className="text-[var(--color-text-muted)]">—</span>
                            )}
                          </td>
                          <td className="col-numeric tabular-nums text-[var(--color-text-secondary)]">{formatMoney(h.stillHolding, h.currency.code)}</td>
                          <td className="text-[var(--color-text-muted)]">{h.createdBy.name}</td>
                          {can('finance:reverse') ? (
                            <td>{hasShortage ? <Button size="sm" variant="ghost" onClick={() => setShortageFix({ kind: 'HANDOVER_SHORTAGE', id: h.id, label: `Shortage of ${h.handoverNumber} · ${formatMoney(h.shortageRecorded, h.currency.code)} (back to cash held)` })}>Correct shortage</Button> : null}</td>
                          ) : null}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </DataTable>
              {history.data?.pagination && history.data.pagination.totalPages > 1 && (
                <Pagination
                  page={historyPage}
                  totalPages={history.data.pagination.totalPages}
                  totalItems={history.data.pagination.total}
                  pageSize={PAGE_SIZE}
                  onPageChange={setHistoryPage}
                />
              )}
            </>
          )
        })()}
      </section>

      <HandOverModal
        row={handoverFor}
        canKeepBack={can('handovers:net')}
        onClose={() => setHandoverFor(null)}
        onDone={(message) => {
          showToast(message, 'success')
          setHandoverFor(null)
        }}
      />
      <CashLegModal
        target={cashLeg}
        onClose={() => setCashLeg(null)}
        onDone={(message) => {
          showToast(message, 'success')
          setCashLeg(null)
        }}
      />
    <ReverseModal target={shortageFix} onClose={() => setShortageFix(null)} />
    </div>
  )
}

function HandOverModal({
  row,
  canKeepBack,
  onClose,
  onDone,
}: {
  row: DriverMoneyOverviewRow | null
  canKeepBack: boolean
  onClose: () => void
  onDone: (message: string) => void
}) {
  const createHandover = useCreateHandover()
  const [received, setReceived] = useState('')
  const [cashboxId, setCashboxId] = useState('')
  const [keepBackOpen, setKeepBackOpen] = useState(false)
  const [earnings, setEarnings] = useState('')
  const [advance, setAdvance] = useState('')
  const [reason, setReason] = useState('')
  const [missingOpen, setMissingOpen] = useState(false)
  const [missing, setMissing] = useState('')
  const [missingReason, setMissingReason] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [openedFor, setOpenedFor] = useState<string | null>(null)

  // Start fresh each time the modal opens for a driver.
  if (row && openedFor !== row.driver.id) {
    setOpenedFor(row.driver.id)
    setReceived(row.money.cashHeld)
    setCashboxId('')
    setKeepBackOpen(false)
    setEarnings('')
    setAdvance('')
    setReason('')
    setMissingOpen(false)
    setMissing('')
    setMissingReason('')
    setNotes('')
    setError(null)
  }
  if (!row && openedFor) setOpenedFor(null)
  if (!row) return null

  const code = row.money.currency?.code ?? 'USD'
  const held = row.money.cashHeld
  const num = (v: string) => Number.parseFloat(parseMoneyInput(v) ?? '0') || 0
  const stillHolding = (num(held) - num(received) - num(earnings) - num(advance) - num(missing)).toFixed(2)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const receivedErr = received.trim() ? moneyInputError(received) : null
    if (receivedErr) return setError(receivedErr)
    if (!cashboxId) return setError('Choose the cashbox that receives the cash.')
    if (compareDecimalStrings(stillHolding, '0') < 0) {
      return setError('These amounts add up to more than the driver is holding.')
    }
    try {
      await createHandover.mutateAsync({
        driverId: row.driver.id,
        cashboxAccountId: cashboxId,
        amountReceived: received.trim() ? (parseMoneyInput(received) ?? undefined) : '0.00',
        earningsApplied: earnings.trim() ? (parseMoneyInput(earnings) ?? undefined) : undefined,
        advanceApplied: advance.trim() ? (parseMoneyInput(advance) ?? undefined) : undefined,
        deductionReason: reason.trim() || undefined,
        shortage: missing.trim() ? (parseMoneyInput(missing) ?? undefined) : undefined,
        shortageReason: missingReason.trim() || undefined,
        notes: notes.trim() || undefined,
      })
      onDone(`Hand over from ${row.driver.name} saved.`)
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not save the hand over.'))
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Hand over — ${row.driver.name}`}
      description={`Driver is holding ${formatMoney(held, code)}`}
      className="max-w-lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={createHandover.isPending}>Cancel</Button>
          <Button type="submit" form="handover-form" loading={createHandover.isPending}>Save Hand Over</Button>
        </>
      }
    >
      <form id="handover-form" onSubmit={submit} className="flex flex-col gap-4">
        <FormField label={`Money received (${code})`} required hint="The driver normally hands over everything they hold.">
          <input className={inputClassName} inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} />
        </FormField>
        <CashboxSelect currencyId={row.money.currency?.id} value={cashboxId} onChange={setCashboxId} required label="Cash goes into" />

        <p className="rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] px-3 py-2 text-[13px]">
          Driver is still holding after this: <strong>{formatMoney(stillHolding, code)}</strong>
          {compareDecimalStrings(stillHolding, '0') > 0 ? (
            <span className="block text-[12px] text-[var(--color-text-muted)]">
              This stays on the driver as cash they are holding. It is not a shortage unless you record it below.
            </span>
          ) : null}
        </p>

        <div className="flex flex-col gap-2 border-t border-[var(--color-border-soft)] pt-3">
          <button type="button" className="w-fit text-[13px] font-semibold text-[var(--color-brand-link)] hover:underline" onClick={() => setMissingOpen((v) => !v)}>
            {missingOpen ? 'Hide' : 'Some of the money is missing'}
          </button>
          {missingOpen ? (
            <div className="flex flex-col gap-3">
              <FormField label={`Missing amount (${code})`} hint="This stays owed by the driver. It is never cleared automatically.">
                <input className={inputClassName} inputMode="decimal" value={missing} onChange={(e) => setMissing(e.target.value)} />
              </FormField>
              <FormField label="What happened?" required={Boolean(missing.trim())}>
                <input className={inputClassName} value={missingReason} onChange={(e) => setMissingReason(e.target.value)} placeholder="For example: customer paid less than recorded" />
              </FormField>
            </div>
          ) : null}
        </div>

        {canKeepBack ? (
          <div className="flex flex-col gap-2 border-t border-[var(--color-border-soft)] pt-3">
            <button type="button" className="w-fit text-[13px] font-semibold text-[var(--color-brand-link)] hover:underline" onClick={() => setKeepBackOpen((v) => !v)}>
              {keepBackOpen ? 'Hide' : 'Keep earnings or an advance back (manager)'}
            </button>
            {keepBackOpen ? (
              <div className="flex flex-col gap-3">
                <FormField label={`Earnings kept back (${code})`} hint={`The driver is owed ${formatMoney(row.money.earningsOwed, code)}.`}>
                  <input className={inputClassName} inputMode="decimal" value={earnings} onChange={(e) => setEarnings(e.target.value)} />
                </FormField>
                <FormField label={`Advance paid back from this cash (${code})`} hint={`The driver owes ${formatMoney(row.money.advanceOutstanding, code)} in advances.`}>
                  <input className={inputClassName} inputMode="decimal" value={advance} onChange={(e) => setAdvance(e.target.value)} />
                </FormField>
                <FormField label="Reason" required={Boolean(earnings.trim() || advance.trim())} hint="Saved with your name.">
                  <input className={inputClassName} value={reason} onChange={(e) => setReason(e.target.value)} />
                </FormField>
              </div>
            ) : null}
          </div>
        ) : null}

        <FormField label="Notes">
          <input className={inputClassName} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
        </FormField>
        {error ? <p role="alert" className="text-[13px] font-medium text-[var(--color-danger-text)]">{error}</p> : null}
      </form>
    </Modal>
  )
}

function CashLegModal({
  target,
  onClose,
  onDone,
}: {
  target: { kind: CashLegKind; row: DriverMoneyOverviewRow } | null
  onClose: () => void
  onDone: (message: string) => void
}) {
  const give = useGiveDriverAdvance()
  const back = useDriverAdvanceRepaid()
  const pay = usePayDriverEarnings()
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const [cashboxId, setCashboxId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [openedKey, setOpenedKey] = useState<string | null>(null)

  const key = target ? `${target.kind}:${target.row.driver.id}` : null
  if (target && openedKey !== key) {
    setOpenedKey(key)
    setAmount('')
    setDescription('')
    setCashboxId('')
    setError(null)
  }
  if (!target && openedKey) setOpenedKey(null)
  if (!target) return null

  const text = CASH_LEG_TEXT[target.kind]
  const code = target.row.money.currency?.code ?? 'USD'
  const mutation = target.kind === 'advance' ? give : target.kind === 'advance-back' ? back : pay
  const limit =
    target.kind === 'advance-back' ? target.row.money.advanceOutstanding
      : target.kind === 'earnings' ? target.row.money.earningsOwed
        : null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const err = moneyInputError(amount)
    if (err) return setError(err)
    const parsed = parseMoneyInput(amount)!
    if (limit != null && compareDecimalStrings(parsed, limit) > 0) {
      return setError(`This is more than ${formatMoney(limit, code)}.`)
    }
    if (!cashboxId) return setError('Choose the cashbox.')
    try {
      await mutation.mutateAsync({
        driverId: target.row.driver.id,
        cashboxAccountId: cashboxId,
        amount: parsed,
        description: description.trim() || `${text.title} — ${target.row.driver.name}`,
      })
      onDone(`${text.title}: ${formatMoney(parsed, code)} saved.`)
    } catch (e2) {
      setError(apiErrorMessage(e2, 'Could not save.'))
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`${text.title} — ${target.row.driver.name}`}
      description={limit != null ? `Up to ${formatMoney(limit, code)}` : undefined}
      className="max-w-md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>Cancel</Button>
          <Button type="submit" form="cash-leg-form" loading={mutation.isPending}>{text.button}</Button>
        </>
      }
    >
      <form id="cash-leg-form" onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-[13px] text-[var(--color-text-secondary)]">{text.hint}</p>
        <FormField label={`${text.amountLabel} (${code})`} required>
          <input className={inputClassName} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </FormField>
        <CashboxSelect currencyId={target.row.money.currency?.id} value={cashboxId} onChange={setCashboxId} required label={text.cashLabel} />
        <FormField label="Note">
          <input className={inputClassName} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" />
        </FormField>
        {error ? <p role="alert" className="text-[13px] font-medium text-[var(--color-danger-text)]">{error}</p> : null}
      </form>
    </Modal>
  )
}
