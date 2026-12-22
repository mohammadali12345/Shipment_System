import { customerLabel } from '../../lib/customerLabel'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Truck } from 'lucide-react'
import { Fragment, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { opsApi, type DepotIssue, type DepotLoadSummary, type DepotShipmentRow, type VerificationState } from '../../api/operationsFlow'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { AssignDriverModal } from '../../components/shared/AssignDriverModal'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { selectClassName } from '../../components/ui/FormField'
import { SearchInput } from '../../components/ui/SearchInput'
import { Segmented } from '../../components/ui/Segmented'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge, type StatusBadgeVariant } from '../../components/ui/StatusBadge'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { useDepotCount } from '../../hooks/queries/useDepotCount'
import { byCustomer, totalWeight } from '../../lib/byCustomer'
import { rangeLabel } from '../../lib/cartons'
import { formatDate, formatDateTime, formatWeight } from '../../lib/formatters'
import { mapMethodLabel } from '../../lib/apiStatusMaps'
import { ArrivalAction, StageAction } from '../LebanonArrival/ArrivalLoads'
import { CountBadge, CustomerChecklistModal } from './CustomerChecklistModal'
import { IssueModal } from './IssueModal'
import { CustomerContact, CustomerFacts, CustomerNames, ISSUE_KINDS, ReasonModal, useDepotRefresh } from './depotShared'

const STATE_LABEL: Record<VerificationState, { label: string; variant: StatusBadgeVariant }> = {
  NOT_ARRIVED: { label: 'Expected', variant: 'neutral' },
  NOT_STARTED: { label: 'Arrived · not counted', variant: 'warning' },
  IN_PROGRESS: { label: 'Counting', variant: 'partial' },
  VERIFIED: { label: 'Verified', variant: 'success' },
}

const SHOW = [
  { value: 'all', label: 'All' },
  { value: 'mine', label: 'Given to me' },
  { value: 'expected', label: 'On the way' },
  { value: 'to-count', label: 'To count' },
  { value: 'issues', label: 'Discrepancies' },
  { value: 'verified', label: 'Verified' },
] as const
type Show = (typeof SHOW)[number]['value']
const METHODS = [{ value: 'ALL', label: 'All' }, { value: 'AIR', label: 'Air' }, { value: 'SEA', label: 'Sea' }, { value: 'LAND', label: 'Land' }] as const

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Beirut', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const isLate = (l: DepotLoadSummary) => l.status === 'ON_THE_WAY' && Boolean(l.estimatedArrivalDate) && l.estimatedArrivalDate!.slice(0, 10) < today()
const unresolvedOf = (l: DepotLoadSummary) => l.counts.openIssues + l.counts.escalatedIssues
/** Everything expected that was not received, counted or not (277 expected, 27 received = 250). */
const notReceived = (l: DepotLoadSummary) => Math.max(0, l.counts.expectedParcels - l.counts.verifiedParcels)

function shows(show: Show, l: DepotLoadSummary, userId?: string) {
  if (show === 'mine') return l.depotAssignee?.id === userId && !l.verifiedAt
  if (show === 'expected') return l.status === 'ON_THE_WAY'
  if (show === 'to-count') return l.status !== 'ON_THE_WAY' && !l.verifiedAt
  if (show === 'issues') return unresolvedOf(l) > 0
  return show === 'all' || Boolean(l.verifiedAt)
}

/** Incoming and arrived loads: what is inside, the carton count, the discrepancies and the verification. */
export function LoadsTab() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const { data, isLoading, error } = useQuery({ queryKey: ['depot', 'loads'], queryFn: ({ signal }) => opsApi.depotLoads(signal) })
  const [method, setMethod] = useState<(typeof METHODS)[number]['value']>('ALL')
  const [q, setQ] = useState('')
  const show = SHOW.find((s) => s.value === params.get('show'))?.value ?? 'all'
  if (isLoading) return <TableSkeleton rows={5} />
  if (!data) return <p role="alert" className="text-sm text-[var(--color-danger-text)]">{apiErrorMessage(error, 'The loads could not be loaded.')}</p>
  const s = q.trim().toLowerCase()
  const loads = data.data.filter((l) =>
    (method === 'ALL' || l.method === method)
    && shows(show, l, user?.id)
    && (!s || [l.loadNumber, l.transportReference, l.carrierName, l.searchText].some((v) => v?.toLowerCase().includes(s))))
  const current = (loads.find((l) => l.id === params.get('load')) ?? loads.find((l) => !l.verifiedAt && l.status !== 'ON_THE_WAY') ?? loads[0])?.id ?? null
  const go = (next: Record<string, string>) => setParams({ tab: 'loads', show, ...next })
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="max-w-full overflow-x-auto"><Segmented label="Which loads" value={show} onChange={(v) => go({ show: v })} options={[...SHOW]} /></div>
        <Segmented label="Transport" value={method} onChange={setMethod} options={[...METHODS]} />
        <SearchInput className="min-w-[220px] flex-1" value={q} onChange={setQ} placeholder="Load, reference, customer, code or shipment…" />
      </div>
      {!current ? <EmptyState icon={Truck} title="No loads here" message="Loads on the way and arrived loads appear here. Try another filter." /> : (
        <div className="grid gap-4 xl:grid-cols-[minmax(280px,340px)_minmax(0,1fr)]">
          <ul className="flex max-h-[420px] flex-col gap-2 overflow-y-auto p-0.5 xl:max-h-[75vh]" aria-label="Depot loads">
            {loads.map((l) => <LoadCard key={l.id} load={l} active={l.id === current} onClick={() => go({ load: l.id })} />)}
          </ul>
          <LoadVerification key={current} loadId={current} />
        </div>
      )}
    </div>
  )
}

function LoadCard({ load, active, onClick }: { load: DepotLoadSummary; active: boolean; onClick: () => void }) {
  const st = STATE_LABEL[load.verificationState]
  const c = load.counts
  const late = isLate(load)
  const pct = c.expectedParcels ? Math.round((c.verifiedParcels / c.expectedParcels) * 100) : 0
  const issues = unresolvedOf(load)
  return (
    <li>
      <button type="button" onClick={onClick} aria-pressed={active} className={`ui-card w-full p-3 text-left transition ${active ? 'ring-2 ring-[var(--color-brand-primary)]' : 'hover:bg-[var(--color-surface-muted)]'}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold">{load.loadNumber}</span>
          <StatusBadge label={late ? 'Late' : st.label} variant={late ? 'danger' : st.variant} />
        </div>
        <div className="mt-1 text-xs text-[var(--color-text-muted)]">
          {mapMethodLabel(load.method)}{load.transportReference ? ` · ${load.transportReference}` : ''}
          {load.actualArrivalDate ? ` · arrived ${formatDate(load.actualArrivalDate)}` : load.estimatedArrivalDate ? ` · expected ${formatDate(load.estimatedArrivalDate)}` : ' · no arrival date'}
        </div>
        <div className="mt-2 text-sm tabular-nums">{c.expectedParcels} carton(s) · {c.customers} customer(s)</div>
        {load.customers?.length ? <div className="mt-0.5 text-xs font-medium"><CustomerNames customers={load.customers} /></div> : null}
        {load.status !== 'ON_THE_WAY' ? (
          <>
            <div className="text-xs tabular-nums text-[var(--color-text-muted)]">{c.verifiedParcels} received · {notReceived(load)} missing / remaining</div>
            <div className="mt-1 h-1.5 overflow-hidden rounded bg-[var(--color-surface-muted)]" aria-hidden><div className="h-full bg-[var(--color-brand-primary)]" style={{ width: `${pct}%` }} /></div>
          </>
        ) : null}
        {load.depotAssignee ? <div className="mt-1 text-xs text-[var(--color-text-muted)]">Given to {load.depotAssignee.name}</div> : null}
        {issues ? <div className="mt-1 text-xs text-[var(--color-danger-text)]">{issues} discrepancy(ies) not resolved</div> : null}
      </button>
    </li>
  )
}

function LoadVerification({ loadId }: { loadId: string }) {
  const { can } = useAuth()
  const refresh = useDepotRefresh()
  const { run, loading } = useAsyncAction()
  const canWrite = can('arrival:write')
  const canVerify = can('depot:verify')
  const canResolve = can('depot:resolve')
  const canPlan = can('deliveries:assign')
  const { data: load, isLoading, error } = useQuery({ queryKey: ['depot', 'load', loadId], queryFn: ({ signal }) => opsApi.depotLoad(loadId, signal) })
  const staff = useQuery({ queryKey: ['depot', 'staff'], queryFn: ({ signal }) => opsApi.depotStaff(signal), enabled: canVerify })
  const [counting, setCounting] = useState<string | null>(null)
  const count = useDepotCount()
  const { showToast } = useApp()
  const [issueOpen, setIssueOpen] = useState(false)
  const [reopenOpen, setReopenOpen] = useState(false)
  const [resolve, setResolve] = useState<DepotIssue | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [planning, setPlanning] = useState<DepotShipmentRow[] | null>(null)
  if (isLoading) return <TableSkeleton rows={6} />
  if (!load) return <p role="alert" className="text-sm text-[var(--color-danger-text)]">{apiErrorMessage(error, 'The load could not be loaded.')}</p>
  const c = load.counts
  const arrived = Boolean(load.arrivalProcessedAt)
  const act = (fn: () => Promise<unknown>, msg: string) => run(fn, msg).then(refresh).catch(() => undefined)
  const unresolved = unresolvedOf(load)
  const why = c.checkedShipments < c.shipments ? 'Count every shipment first' : unresolved ? 'Every discrepancy must be resolved first' : undefined
  const actionLoad = { id: load.id, loadNumber: load.loadNumber, status: load.status, _count: { shipments: c.shipments } }
  // Before the load is Ready for Delivery a driver is planned; afterwards the driver is assigned.
  const ready = load.status === 'READY_FOR_DELIVERY' || load.status === 'CLOSED'
  const assignable = ready ? ['READY', 'ASSIGNED', 'DELAYED', 'RESCHEDULED', 'FAILED'] : ['READY']
  const pickable = load.shipments.filter((s) => canPlan && (s.delivery ? !s.delivery.goodsHandedOverAt && assignable.includes(s.delivery.deliveryStatus) : !arrived))
  const chosen = pickable.filter((s) => picked.has(s.id))
  const customers = byCustomer(load.shipments)
  const countingGroup = customers.find((g) => g.customer.id === counting)
  const canCount = canWrite && arrived && !load.verifiedAt
  const allHere = (rows: DepotShipmentRow[]) => count.mutate(
    rows.map((s) => ({ shipmentId: s.id, parcels: s.parcels, receivedParcels: s.parcels, damagedParcels: 0, cartons: Array.from({ length: s.cartons.to - s.cartons.from + 1 }, (_, i) => s.cartons.from + i) })),
    {
      onSuccess: ({ queued }) => showToast(queued ? 'Saved on this device. It is sent when the connection is back.' : `${customerLabel(rows[0].customer)}: all ${rows.reduce((t, s) => t + s.parcels, 0)} carton(s) are here.`, 'success'),
      onError: (e) => showToast(apiErrorMessage(e, 'The count could not be saved.'), 'error'),
    },
  )
  const areas = [...new Set((planning ?? []).map((s) => s.customer.areaId))]

  return (
    <section className="ui-card flex min-w-0 flex-col gap-4 p-4" aria-label={`Verification of ${load.loadNumber}`}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold"><Link className="hover:underline" to={`/loads/${load.id}`}>{load.loadNumber}</Link></h2>
          <p className="text-sm text-[var(--color-text-muted)]">
            {mapMethodLabel(load.method)} · {load.origin ?? '—'} → {load.destination ?? '—'}
            {load.carrierName ? ` · ${load.carrierName}` : ''}{load.transportReference ? ` · ref ${load.transportReference}` : ''}
            {load.arrivalLocation ? ` · at ${load.arrivalLocation}` : ''}
            {!arrived ? ` · expected ${formatDate(load.estimatedArrivalDate)}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {load.status === 'ON_THE_WAY' ? <ArrivalAction load={actionLoad} label="Mark arrived" />
            : load.status === 'ARRIVED' && !arrived ? <ArrivalAction load={actionLoad} label="Check in" />
              : canWrite && (load.status === 'ARRIVED' || load.status === 'UNLOADING') ? <StageAction load={actionLoad} /> : null}
          {canWrite && arrived && !load.verifiedAt ? <Button size="sm" variant="secondary" icon={<AlertTriangle className="size-4" />} onClick={() => setIssueOpen(true)}>Report discrepancy</Button> : null}
          {canVerify && arrived && !load.verifiedAt ? (
            <Button size="sm" icon={<CheckCircle2 className="size-4" />} disabled={loading || Boolean(why)} title={why} onClick={() => act(() => opsApi.completeVerification(load.id), `${load.loadNumber} verified.`)}>Complete verification</Button>
          ) : null}
          {load.verifiedAt && canVerify ? <Button size="sm" variant="secondary" onClick={() => setReopenOpen(true)}>Reopen</Button> : null}
        </div>
      </header>

      <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5" role="group" aria-label="Carton counts">
        <Count label="Expected" value={c.expectedParcels} />
        <Count label="Received" value={c.verifiedParcels} />
        <Count label="Missing / remaining" value={notReceived(load)} danger={c.missingParcels > 0} />
        <Count label="Damaged" value={c.damagedParcels} danger={c.damagedParcels > 0} />
        <Count label="Extra" value={c.unexpected} danger={c.unexpected > 0} />
      </div>
      <p className="text-sm">
        {load.verifiedAt
          ? <>Verified by {load.verifiedBy ?? '—'} on {formatDateTime(load.verifiedAt)}.</>
          : !arrived
            ? <>Not arrived yet. Cartons are counted after the load is marked arrived.</>
            : <>Counted {c.checkedShipments} of {c.shipments} shipments{notReceived(load) ? <>: {c.missingParcels} carton(s) missing, {c.remainingParcels} not counted yet</> : null}. {unresolved ? `${unresolved} discrepancy(ies) must be resolved before the load is verified.` : ''}</>}
      </p>
      {canVerify && !load.verifiedAt ? (
        <label className="flex flex-wrap items-center gap-2 text-sm">Given to
          <select className={selectClassName} style={{ width: 'auto' }} disabled={loading || !staff.data} value={load.depotAssignee?.id ?? ''}
            onChange={(e) => { const id = e.target.value || null; void act(() => opsApi.assignDepotLoad(load.id, id), id ? 'Load given to the depot worker.' : 'Task taken back.') }}>
            <option value="">Nobody</option>
            {load.depotAssignee && !staff.data?.data.some((u) => u.id === load.depotAssignee!.id) ? <option value={load.depotAssignee.id}>{load.depotAssignee.name}</option> : null}
            {staff.data?.data.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </label>
      ) : load.depotAssignee ? <p className="text-sm">Given to <b>{load.depotAssignee.name}</b>.</p> : null}

      {pickable.length ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={chosen.length === pickable.length} onChange={(e) => setPicked(new Set(e.target.checked ? pickable.map((s) => s.id) : []))} />Select all</label>
          <Button size="sm" variant="secondary" disabled={!chosen.length} onClick={() => setPlanning(chosen)}>{ready ? 'Assign driver' : 'Plan driver'}{chosen.length ? ` (${chosen.length})` : ''}</Button>
        </div>
      ) : null}
      <div className="overflow-x-auto">
        <table className="ui-table w-full min-w-[660px] text-left text-[13px]">
          <thead><tr>{pickable.length ? <th className="w-8"><span className="sr-only">Select</span></th> : null}<th>Shipment</th><th>Cartons</th><th>Weight</th><th>Received</th><th>Driver</th></tr></thead>
          <tbody>
            {customers.map(({ customer, rows }) => {
              const uncounted = rows.filter((s) => !s.depotCheck)
              return (
            <Fragment key={customer.id}>
              <tr className="bg-[var(--color-surface-muted)]">
                <td colSpan={pickable.length ? 6 : 5}>
                  <div className="flex max-w-[min(500px,calc(100vw-5rem))] flex-wrap items-center gap-x-5 gap-y-2 whitespace-normal">
                    <div className="w-full"><CustomerContact customer={customer} onOpen={() => setCounting(customer.id)} /></div>
                    <CustomerFacts cartons={rows.reduce((t, s) => t + s.parcels, 0)} weightKg={totalWeight(rows.map((s) => s.weightKg))} balances={load.balances[customer.id] ?? []} />
                    <span className="flex gap-1">
                      {canCount && uncounted.length ? <Button size="sm" variant="secondary" disabled={count.isPending} title="Every carton not counted yet is here, none damaged" onClick={() => allHere(uncounted)}>All here</Button> : null}
                      <Button size="sm" variant="ghost" onClick={() => setCounting(customer.id)}>{canCount ? 'Check cartons' : 'Cartons'}</Button>
                    </span>
                  </div>
                </td>
              </tr>
            {rows.map((s) => {
              const planned = s.delivery?.plannedDriver ?? s.plannedDriver
              return (
                <tr key={s.id}>
                  {pickable.length ? (
                    <td>{pickable.includes(s) ? <input type="checkbox" aria-label={`Select ${customerLabel(s.customer)}, ${s.shipmentNumber}`} checked={picked.has(s.id)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(s.id); else n.delete(s.id); return n })} /> : null}</td>
                  ) : null}
                  <td><Link className="font-medium hover:underline" to={`/shipments/${s.id}`}>{s.shipmentNumber}</Link><span className="block text-xs text-[var(--color-text-muted)]">{[s.goodsType?.name, s.description].filter(Boolean).join(' · ')}</span></td>
                  <td className="whitespace-nowrap tabular-nums">{s.parcels} · {rangeLabel(s.cartons)}{s.packageBagNumber ? <span className="block text-xs text-[var(--color-text-muted)]">bag {s.packageBagNumber}</span> : null}</td>
                  <td className="whitespace-nowrap tabular-nums">{formatWeight(s.weightKg)}</td>
                  <td>
                    <CountBadge check={s.depotCheck} parcels={s.parcels} />
                    {s.depotCheck ? <span className="block text-xs text-[var(--color-text-muted)]">{s.depotCheck.checkedBy ?? '—'}, {formatDateTime(s.depotCheck.checkedAt)}</span> : null}
                  </td>
                  <td>
                    {s.delivery?.driver ? <Link className="hover:underline" to={`/drivers/${s.delivery.driver.id}`}>{s.delivery.driver.name}</Link> : planned ? `${planned.name} (planned)` : '—'}
                    {s.delivery?.goodsHandedOverAt ? <span className="block text-xs text-[var(--color-text-muted)]">Handed over</span> : null}
                  </td>
                </tr>
              )
            })}
            </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>

      <div>
        <h3 className="mb-2 font-semibold">Discrepancies</h3>
        {load.depotIssues.length === 0 ? <p className="text-sm text-[var(--color-text-muted)]">None reported.</p> : (
          <ul className="flex flex-col gap-2">
            {load.depotIssues.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--color-border)] p-2 text-sm">
                <div className="min-w-0 flex-1">
                  <b>{i.customer ? `${customerLabel(i.customer)} · ` : ''}{i.issueNumber}</b> · {ISSUE_KINDS.find((k) => k.value === i.kind)?.label}{i.parcels ? ` · ${i.parcels} carton(s)` : ''}{i.shipmentNumber ? ` · ${i.shipmentNumber}` : ''}{i.reference ? ` · ${i.reference}` : ''}
                  <div className="text-[var(--color-text-muted)]">{i.description}</div>
                  <div className="text-xs text-[var(--color-text-muted)]">Reported by {i.reportedBy ?? '—'}, {formatDateTime(i.reportedAt)}{i.resolution ? ` · Resolved by ${i.resolvedBy ?? '—'}: ${i.resolution}` : ''}</div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge label={i.status === 'OPEN' ? 'Open' : i.status === 'ESCALATED' ? 'With supervisor' : 'Resolved'} variant={i.status === 'OPEN' ? 'danger' : i.status === 'ESCALATED' ? 'warning' : 'success'} />
                  {canWrite && !canResolve && i.status === 'OPEN' ? <Button size="sm" variant="secondary" disabled={loading} onClick={() => act(() => opsApi.updateIssue(i.id, { action: 'ESCALATE' }), `${i.issueNumber} sent to the supervisor.`)}>Escalate</Button> : null}
                  {canResolve && i.status !== 'RESOLVED' ? <Button size="sm" variant="secondary" onClick={() => setResolve(i)}>Resolve</Button> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {load.history.length ? (
        <details>
          <summary className="cursor-pointer font-semibold">Who did what ({load.history.length})</summary>
          <ul className="mt-2 flex flex-col gap-1 text-sm">{load.history.map((h) => <li key={h.id}><span className="text-[var(--color-text-muted)]">{formatDateTime(h.at)} · {h.by ?? 'System'}:</span> {h.text}</li>)}</ul>
        </details>
      ) : null}

      {countingGroup ? (
        <CustomerChecklistModal customer={countingGroup.customer} balances={load.balances[countingGroup.customer.id] ?? []} canCount={canWrite} onClose={() => setCounting(null)}
          shipments={countingGroup.rows.map((s) => ({ ...s, goods: [s.goodsType?.name, s.description].filter(Boolean).join(' · '), locked: !arrived ? 'Not arrived yet. Cartons are counted after the load is checked in.' : load.verifiedAt ? 'This load is already verified. A supervisor can reopen it.' : null }))} />
      ) : null}
      {issueOpen ? <IssueModal loadId={load.id} shipments={load.shipments} onClose={() => setIssueOpen(false)} onDone={() => { setIssueOpen(false); refresh() }} /> : null}
      {reopenOpen ? <ReasonModal title={`Reopen ${load.loadNumber}`} label="Why is the verification reopened?" min={5} onClose={() => setReopenOpen(false)} onSubmit={(reason) => run(() => opsApi.reopenVerification(load.id, reason), 'Verification reopened.').then(() => { setReopenOpen(false); refresh() }).catch(() => undefined)} /> : null}
      {resolve ? <ReasonModal title={`Resolve ${resolve.issueNumber}`} label="How was it resolved? (at least 5 characters)" min={5} onClose={() => setResolve(null)} onSubmit={(resolution) => run(() => opsApi.updateIssue(resolve.id, { action: 'RESOLVE', resolution }), 'Discrepancy resolved.').then(() => { setResolve(null); refresh() }).catch(() => undefined)} /> : null}
      {planning ? (
        <AssignDriverModal open onClose={() => setPlanning(null)} mode={ready ? 'assign' : 'plan'}
          deliveryIds={arrived ? planning.flatMap((s) => (s.delivery ? [s.delivery.id] : [])) : []}
          shipmentIds={arrived ? undefined : planning.map((s) => s.id)}
          suggestedAreaId={areas.length === 1 ? areas[0] ?? undefined : undefined}
          onAssigned={() => { setPicked(new Set()); refresh() }} />
      ) : null}
    </section>
  )
}

function Count({ label, value, danger }: { label: string; value: number; danger?: boolean }) {
  return (
    <div className="rounded border border-[var(--color-border)] p-2">
      <div className="text-xs text-[var(--color-text-muted)]">{label}</div>
      <div className={`text-lg font-semibold tabular-nums ${danger ? 'text-[var(--color-danger-text)]' : ''}`}>{value}</div>
    </div>
  )
}
