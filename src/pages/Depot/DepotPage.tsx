import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Boxes, CheckCircle2, ClipboardCheck, PackageCheck, PackageX, Truck, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { opsApi, type DepotIssue, type DepotIssueKind, type DepotLoadSummary, type DepotShipmentRow, type DriverBoardDelivery, type VerificationState } from '../../api/operationsFlow'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'
import { inputClassName, selectClassName, textareaClassName } from '../../components/ui/FormField'
import { EmptyState } from '../../components/ui/EmptyState'
import { Modal } from '../../components/ui/Modal'
import { Segmented } from '../../components/ui/Segmented'
import { StatCard } from '../../components/ui/StatCard'
import { StatusBadge, type StatusBadgeVariant } from '../../components/ui/StatusBadge'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { formatDate, formatDateTime } from '../../lib/formatters'
import { mapMethodLabel } from '../../lib/apiStatusMaps'

const STATE_LABEL: Record<VerificationState, { label: string; variant: StatusBadgeVariant }> = {
  NOT_ARRIVED: { label: 'Expected', variant: 'neutral' },
  NOT_STARTED: { label: 'Arrived · not counted', variant: 'warning' },
  IN_PROGRESS: { label: 'Counting', variant: 'partial' },
  VERIFIED: { label: 'Verified', variant: 'success' },
}

const CHECK_LABEL: Record<string, { label: string; variant: StatusBadgeVariant }> = {
  RECEIVED: { label: 'All here', variant: 'success' },
  PARTIAL: { label: 'Some missing', variant: 'warning' },
  MISSING: { label: 'Missing', variant: 'danger' },
  DAMAGED: { label: 'Damaged', variant: 'danger' },
}

const ISSUE_KINDS: Array<{ value: DepotIssueKind; label: string }> = [
  { value: 'MISSING', label: 'Missing goods' },
  { value: 'DAMAGED', label: 'Damaged goods' },
  { value: 'UNEXPECTED', label: 'Extra / unexpected goods' },
  { value: 'MISMATCH', label: 'Does not match the record' },
]

/**
 * Depot workspace (Lebanon warehouse): expected loads, carton counts per shipment, discrepancies with escalation,
 * verification (separate from physical arrival), and the driver board where goods are handed over.
 * Nothing here moves money.
 */
export function DepotPage() {
  const [tab, setTab] = useState<'loads' | 'drivers'>('loads')
  return (
    <div className="page-container flex flex-col gap-5">
      <Segmented
        label="Depot view"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'loads', label: 'Loads and verification', icon: ClipboardCheck },
          { value: 'drivers', label: 'Driver board and handover', icon: Users },
        ]}
      />
      {tab === 'loads' ? <LoadsTab /> : <DriverBoardTab />}
    </div>
  )
}

function useRefresh() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['depot'] })
    void qc.invalidateQueries({ queryKey: ['deliveries'] })
    void qc.invalidateQueries({ queryKey: ['warehouse-distribution'] })
  }
}

function LoadsTab() {
  const { data, isLoading } = useQuery({ queryKey: ['depot', 'loads'], queryFn: ({ signal }) => opsApi.depotLoads(signal) })
  const loads = data?.data ?? []
  const [selected, setSelected] = useState<string | null>(null)
  const current = selected ?? loads.find((l) => l.verificationState !== 'VERIFIED' && l.verificationState !== 'NOT_ARRIVED')?.id ?? loads[0]?.id ?? null
  const totals = useMemo(() => loads.reduce((t, l) => ({
    expected: t.expected + (l.verificationState === 'NOT_ARRIVED' ? 1 : 0),
    toCount: t.toCount + (l.verificationState === 'NOT_STARTED' || l.verificationState === 'IN_PROGRESS' ? 1 : 0),
    remaining: t.remaining + (l.verificationState === 'NOT_ARRIVED' ? 0 : l.counts.remainingParcels),
    issues: t.issues + l.counts.openIssues,
  }), { expected: 0, toCount: 0, remaining: 0, issues: 0 }), [loads])

  if (isLoading) return <TableSkeleton rows={5} />
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Loads expected" value={totals.expected} icon={Truck} accent="transport" hint="On the way, not arrived" />
        <StatCard label="Loads to count" value={totals.toCount} icon={ClipboardCheck} accent="ops" hint="Arrived, not verified" />
        <StatCard label="Cartons still to count" value={totals.remaining} icon={Boxes} accent="delivery" />
        <StatCard label="Open discrepancies" value={totals.issues} icon={AlertTriangle} accent="system" hint="Escalate or resolve before verifying" />
      </div>
      {loads.length === 0 ? (
        <EmptyState icon={Truck} title="No loads for the depot" message="Loads on the way and arrived loads not yet verified appear here." />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(280px,360px)_1fr]">
          <ul className="flex flex-col gap-2" aria-label="Depot loads">
            {loads.map((l) => <LoadCard key={l.id} load={l} active={l.id === current} onClick={() => setSelected(l.id)} />)}
          </ul>
          {current ? <LoadVerification loadId={current} /> : null}
        </div>
      )}
    </>
  )
}

function LoadCard({ load, active, onClick }: { load: DepotLoadSummary; active: boolean; onClick: () => void }) {
  const st = STATE_LABEL[load.verificationState]
  const c = load.counts
  const pct = c.expectedParcels ? Math.round((c.verifiedParcels / c.expectedParcels) * 100) : 0
  return (
    <li>
      <button type="button" onClick={onClick} aria-pressed={active}
        className={`ui-card w-full p-3 text-left transition ${active ? 'ring-2 ring-[var(--color-brand-primary)]' : 'hover:bg-[var(--color-surface-muted)]'}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold">{load.loadNumber}</span>
          <StatusBadge label={st.label} variant={st.variant} />
        </div>
        <div className="mt-1 text-xs text-[var(--color-text-muted)]">
          {mapMethodLabel(load.method)}{load.transportReference ? ` · ${load.transportReference}` : ''}
          {load.verificationState === 'NOT_ARRIVED' ? ` · ETA ${formatDate(load.estimatedArrivalDate)}` : load.actualArrivalDate ? ` · arrived ${formatDate(load.actualArrivalDate)}` : ''}
        </div>
        <div className="mt-2 text-sm tabular-nums">
          {c.expectedParcels} expected · <b>{c.verifiedParcels}</b> counted · {c.remainingParcels} remaining
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded bg-[var(--color-surface-muted)]" aria-hidden>
          <div className="h-full bg-[var(--color-brand-primary)]" style={{ width: `${pct}%` }} />
        </div>
        {c.openIssues ? <div className="mt-1 text-xs text-[var(--color-danger-text)]">{c.openIssues} open discrepancy(ies)</div> : null}
      </button>
    </li>
  )
}

function LoadVerification({ loadId }: { loadId: string }) {
  const { can, user } = useAuth()
  const refresh = useRefresh()
  const { run, loading } = useAsyncAction()
  const { data: load, isLoading } = useQuery({ queryKey: ['depot', 'load', loadId], queryFn: ({ signal }) => opsApi.depotLoad(loadId, signal) })
  const [counting, setCounting] = useState<DepotShipmentRow | null>(null)
  const [issueOpen, setIssueOpen] = useState(false)
  const [reopenOpen, setReopenOpen] = useState(false)
  const [resolve, setResolve] = useState<DepotIssue | null>(null)
  const canWrite = can('arrival:write')
  const supervisor = user?.role === 'ADMIN' || user?.role === 'OWNER'
  if (isLoading || !load) return <TableSkeleton rows={6} />
  const c = load.counts
  const arrived = load.verificationState !== 'NOT_ARRIVED'
  const act = (fn: () => Promise<unknown>, msg: string) => run(fn, msg).then(refresh).catch(() => undefined)
  const unresolved = load.depotIssues.filter((i) => i.status === 'OPEN')

  return (
    <section className="ui-card flex flex-col gap-4 p-4" aria-label={`Verification of ${load.loadNumber}`}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold"><Link className="hover:underline" to={`/loads/${load.id}`}>{load.loadNumber}</Link></h2>
          <p className="text-sm text-[var(--color-text-muted)]">
            {mapMethodLabel(load.method)} · {load.origin ?? '—'} → {load.destination ?? '—'}
            {load.carrierName ? ` · ${load.carrierName}` : ''}{load.transportReference ? ` · ref ${load.transportReference}` : ''}
            {load.arrivalLocation ? ` · at ${load.arrivalLocation}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canWrite && arrived && !load.verifiedAt ? <Button size="sm" variant="secondary" icon={<AlertTriangle className="size-4" />} onClick={() => setIssueOpen(true)}>Report discrepancy</Button> : null}
          {canWrite && arrived && !load.verifiedAt ? (
            <Button size="sm" icon={<CheckCircle2 className="size-4" />} disabled={loading || c.checkedShipments < c.shipments || unresolved.length > 0}
              onClick={() => act(() => opsApi.completeVerification(load.id), `${load.loadNumber} verified.`)}
              title={c.checkedShipments < c.shipments ? 'Count every shipment first' : unresolved.length ? 'Escalate or resolve the open discrepancies first' : undefined}>
              Complete verification
            </Button>
          ) : null}
          {load.verifiedAt && supervisor ? <Button size="sm" variant="secondary" onClick={() => setReopenOpen(true)}>Reopen</Button> : null}
        </div>
      </header>

      <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5" role="group" aria-label="Carton counts">
        <Count label="Expected" value={c.expectedParcels} />
        <Count label="Counted" value={c.verifiedParcels} strong />
        <Count label="Remaining" value={c.remainingParcels} />
        <Count label="Missing" value={c.missingParcels} tone={c.missingParcels ? 'danger' : undefined} />
        <Count label="Damaged" value={c.damagedParcels} tone={c.damagedParcels ? 'danger' : undefined} />
      </div>
      <p className="text-sm">
        {load.verifiedAt
          ? <>Verified on {formatDateTime(load.verifiedAt)}.</>
          : !arrived
            ? <>Not arrived yet. Cartons are counted after the arrival is checked in (Lebanon Arrival).</>
            : <>Shipments counted: <b>{c.checkedShipments}</b> of {c.shipments}. The load is verified only when every shipment is counted and no discrepancy is open.</>}
      </p>

      <div className="overflow-x-auto">
        <table className="ui-table w-full min-w-[760px] text-left text-[13px]">
          <thead><tr><th>Shipment</th><th>Customer</th><th>Bag</th><th className="text-right">Expected</th><th className="text-right">Counted</th><th>Check</th><th>Driver</th><th /></tr></thead>
          <tbody>
            {load.shipments.map((s) => {
              const chk = s.depotCheck ? CHECK_LABEL[s.depotCheck.status] : null
              return (
                <tr key={s.id}>
                  <td><Link className="font-medium hover:underline" to={`/shipments/${s.id}`}>{s.shipmentNumber}</Link></td>
                  <td><Link className="hover:underline" to={`/customers/${s.customer.id}`}>{s.customer.name}</Link> <span className="text-xs text-[var(--color-text-muted)]">{s.customer.code}</span></td>
                  <td>{s.packageBagNumber ?? '—'}</td>
                  <td className="text-right tabular-nums">{s.parcels}</td>
                  <td className="text-right tabular-nums">{s.depotCheck ? `${s.depotCheck.receivedParcels}${s.depotCheck.damagedParcels ? ` (${s.depotCheck.damagedParcels} damaged)` : ''}` : '—'}</td>
                  <td>{chk ? <StatusBadge label={chk.label} variant={chk.variant} /> : <StatusBadge label="Not counted" variant="neutral" />}</td>
                  <td>{s.delivery?.driver?.name ?? (s.delivery?.plannedDriver ? `${s.delivery.plannedDriver.name} (planned)` : '—')}{s.delivery?.goodsHandedOverAt ? ' · handed over' : ''}</td>
                  <td>{canWrite && arrived && !load.verifiedAt ? <Button size="sm" variant="ghost" onClick={() => setCounting(s)}>{s.depotCheck ? 'Recount' : 'Count'}</Button> : null}</td>
                </tr>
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
                <div>
                  <b>{i.issueNumber}</b> · {ISSUE_KINDS.find((k) => k.value === i.kind)?.label}{i.parcels ? ` · ${i.parcels} carton(s)` : ''}{i.reference ? ` · ${i.reference}` : ''}
                  <div className="text-[var(--color-text-muted)]">{i.description}{i.resolution ? ` — Resolution: ${i.resolution}` : ''}</div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge label={i.status === 'OPEN' ? 'Open' : i.status === 'ESCALATED' ? 'With supervisor' : 'Resolved'} variant={i.status === 'OPEN' ? 'danger' : i.status === 'ESCALATED' ? 'warning' : 'success'} />
                  {canWrite && i.status === 'OPEN' ? <Button size="sm" variant="ghost" onClick={() => act(() => opsApi.updateIssue(i.id, { action: 'ESCALATE' }), `${i.issueNumber} sent to a supervisor.`)}>Escalate</Button> : null}
                  {supervisor && i.status !== 'RESOLVED' ? <Button size="sm" variant="ghost" onClick={() => setResolve(i)}>Resolve</Button> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {counting ? <CountModal row={counting} onClose={() => setCounting(null)} onDone={() => { setCounting(null); refresh() }} /> : null}
      {issueOpen ? <IssueModal loadId={load.id} shipments={load.shipments} onClose={() => setIssueOpen(false)} onDone={() => { setIssueOpen(false); refresh() }} /> : null}
      {reopenOpen ? <ReasonModal title={`Reopen ${load.loadNumber}`} label="Why is the verification reopened?" min={5} onClose={() => setReopenOpen(false)} onSubmit={(reason) => run(() => opsApi.reopenVerification(load.id, reason), 'Verification reopened.').then(() => { setReopenOpen(false); refresh() }).catch(() => undefined)} /> : null}
      {resolve ? <ReasonModal title={`Resolve ${resolve.issueNumber}`} label="How was it resolved?" min={3} onClose={() => setResolve(null)} onSubmit={(resolution) => run(() => opsApi.updateIssue(resolve.id, { action: 'RESOLVE', resolution }), 'Discrepancy resolved.').then(() => { setResolve(null); refresh() }).catch(() => undefined)} /> : null}
    </section>
  )
}

function Count({ label, value, strong, tone }: { label: string; value: number; strong?: boolean; tone?: 'danger' }) {
  return (
    <div className="rounded border border-[var(--color-border)] p-2">
      <div className="text-xs text-[var(--color-text-muted)]">{label}</div>
      <div className={`text-lg tabular-nums ${strong ? 'font-bold' : 'font-semibold'} ${tone === 'danger' ? 'text-[var(--color-danger-text)]' : ''}`}>{value}</div>
    </div>
  )
}

function CountModal({ row, onClose, onDone }: { row: DepotShipmentRow; onClose: () => void; onDone: () => void }) {
  const { run, loading } = useAsyncAction()
  const [received, setReceived] = useState(String(row.depotCheck?.receivedParcels ?? row.parcels))
  const [damaged, setDamaged] = useState(String(row.depotCheck?.damagedParcels ?? 0))
  const [note, setNote] = useState(row.depotCheck?.note ?? '')
  const r = Number(received), dmg = Number(damaged)
  const invalid = !Number.isInteger(r) || r < 0 || !Number.isInteger(dmg) || dmg < 0 || dmg > r
  return (
    <Modal open onClose={onClose} title={`Count cartons — ${row.shipmentNumber}`} description={`${row.parcels} carton(s) expected for ${row.customer.name}.`}
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={invalid || loading} onClick={() => run(() => opsApi.checkShipment(row.id, { receivedParcels: r, damagedParcels: dmg, note: note.trim() || undefined }), 'Count saved.').then(onDone).catch(() => undefined)}>Save count</Button></div>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">Cartons counted<input className={inputClassName} type="number" min={0} inputMode="numeric" value={received} onChange={(e) => setReceived(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm">Of which damaged<input className={inputClassName} type="number" min={0} inputMode="numeric" value={damaged} onChange={(e) => setDamaged(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm sm:col-span-2">Note<textarea className={textareaClassName} rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      {!invalid && r < row.parcels ? <p className="mt-2 text-sm text-[var(--color-warning-text)]">{row.parcels - r} carton(s) missing. Also report a discrepancy so a supervisor follows it up.</p> : null}
    </Modal>
  )
}

function IssueModal({ loadId, shipments, onClose, onDone }: { loadId: string; shipments: DepotShipmentRow[]; onClose: () => void; onDone: () => void }) {
  const { run, loading } = useAsyncAction()
  const [kind, setKind] = useState<DepotIssueKind>('MISSING')
  const [shipmentId, setShipmentId] = useState('')
  const [parcels, setParcels] = useState('0')
  const [reference, setReference] = useState('')
  const [description, setDescription] = useState('')
  return (
    <Modal open onClose={onClose} title="Report a discrepancy" description="Missing, damaged, extra or mismatched goods. It stays open until it is escalated or resolved."
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={loading || description.trim().length < 3} onClick={() => run(() => opsApi.reportIssue(loadId, { kind, shipmentId: shipmentId || undefined, parcels: Number(parcels) || 0, reference: reference.trim() || undefined, description: description.trim() }), 'Discrepancy reported.').then(onDone).catch(() => undefined)}>Report</Button></div>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">What<select className={selectClassName} value={kind} onChange={(e) => setKind(e.target.value as DepotIssueKind)}>{ISSUE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select></label>
        <label className="flex flex-col gap-1 text-sm">Shipment (if known)<select className={selectClassName} value={shipmentId} onChange={(e) => setShipmentId(e.target.value)}><option value="">— none / unknown —</option>{shipments.map((s) => <option key={s.id} value={s.id}>{s.shipmentNumber} · {s.customer.name}</option>)}</select></label>
        <label className="flex flex-col gap-1 text-sm">Cartons<input className={inputClassName} type="number" min={0} value={parcels} onChange={(e) => setParcels(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm">Reference / label on the carton<input className={inputClassName} value={reference} onChange={(e) => setReference(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm sm:col-span-2">Description<textarea className={textareaClassName} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      </div>
    </Modal>
  )
}

export function ReasonModal({ title, label, min, onClose, onSubmit }: { title: string; label: string; min: number; onClose: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState('')
  return (
    <Modal open onClose={onClose} title={title}
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={reason.trim().length < min} onClick={() => onSubmit(reason.trim())}>Confirm</Button></div>}>
      <label className="flex flex-col gap-1 text-sm">{label}<textarea className={textareaClassName} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
    </Modal>
  )
}

function DriverBoardTab() {
  const { can } = useAuth()
  const refresh = useRefresh()
  const { run, loading } = useAsyncAction()
  const { data, isLoading } = useQuery({ queryKey: ['depot', 'driver-board'], queryFn: ({ signal }) => opsApi.driverBoard(signal) })
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [back, setBack] = useState<DriverBoardDelivery | null>(null)
  const rows = data?.data ?? []
  const canWrite = can('arrival:write')
  if (isLoading) return <TableSkeleton rows={5} />
  if (rows.length === 0) return <EmptyState icon={Users} title="No driver has deliveries" message="Assigned and planned deliveries appear here, grouped by driver." />
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const handOver = (ids: string[]) => run(() => opsApi.handOver(ids), `${ids.length} delivery(ies) handed over.`).then(() => { setPicked(new Set()); refresh() }).catch(() => undefined)

  return (
    <div className="flex flex-col gap-4">
      {canWrite && picked.size ? (
        <div className="ui-card sticky top-2 z-10 flex items-center justify-between gap-2 p-3">
          <span className="text-sm">{picked.size} selected</span>
          <Button size="sm" disabled={loading} icon={<PackageCheck className="size-4" />} onClick={() => handOver([...picked])}>Hand over goods</Button>
        </div>
      ) : null}
      {rows.map((r) => {
        const waiting = r.assigned.filter((d) => !d.goodsHandedOverAt || d.goodsHandedOverDriverId !== d.driverId)
        return (
          <section key={r.driver.id} className="ui-card p-4" aria-label={`Driver ${r.driver.name}`}>
            <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <Link className="font-semibold hover:underline" to={`/drivers/${r.driver.id}`}>{r.driver.name}</Link>
                {r.driver.phone ? <a className="ml-2 text-sm text-[var(--color-text-muted)]" href={`tel:${r.driver.phone}`}>{r.driver.phone}</a> : null}
                <div className="text-xs text-[var(--color-text-muted)]">{r.assigned.length} assigned · {waiting.length} to hand over · {r.planned.length} planned (not arrived / not assigned)</div>
              </div>
              {canWrite && waiting.length ? <Button size="sm" variant="secondary" disabled={loading} onClick={() => handOver(waiting.filter((d) => !blocked(d)).map((d) => d.id))}>Hand over all ready</Button> : null}
            </header>
            <ul className="flex flex-col divide-y divide-[var(--color-border)]">
              {[...r.assigned, ...r.planned].map((d) => {
                const isPlanned = !d.driverId
                const handed = Boolean(d.goodsHandedOverAt && d.goodsHandedOverDriverId === d.driverId)
                const why = blocked(d)
                return (
                  <li key={d.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                    {canWrite && !isPlanned && !handed && !why ? <input type="checkbox" aria-label={`Select ${d.deliveryNumber}`} checked={picked.has(d.id)} onChange={() => toggle(d.id)} /> : <span className="w-4" />}
                    <div className="min-w-[180px] flex-1">
                      <b>{d.deliveryNumber ?? '—'}</b> · <Link className="hover:underline" to={`/customers/${d.customer.id}`}>{d.customer.name}</Link> <span className="text-xs text-[var(--color-text-muted)]">{d.customer.code}</span>
                      <div className="text-xs text-[var(--color-text-muted)]">{d.area?.name ?? 'No area'} · {d.shipment?.shipmentNumber}{d.shipment?.packageBagNumber ? ` · bag ${d.shipment.packageBagNumber}` : ''} · {d.shipment?.parcels ?? 0} carton(s){d.plannedDeliveryDate ? ` · planned ${formatDate(d.plannedDeliveryDate)}` : ''}</div>
                    </div>
                    {isPlanned ? <StatusBadge label="Planned" variant="neutral" />
                      : handed ? <StatusBadge label="Handed over" variant="success" />
                        : why ? <span className="flex items-center gap-1 text-xs text-[var(--color-danger-text)]"><PackageX className="size-4" />{why}</span>
                          : d.shipment?.depotCheck && d.shipment.depotCheck.receivedParcels < d.shipment.parcels
                            ? <StatusBadge label={`${d.shipment.depotCheck.receivedParcels}/${d.shipment.parcels} here`} variant="warning" />
                            : <StatusBadge label="At depot" variant="info" />}
                    {canWrite && handed && d.deliveryStatus !== 'OUT_FOR_DELIVERY' ? <Button size="sm" variant="ghost" onClick={() => setBack(d)}>Back to depot</Button> : null}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
      {back ? <ReasonModal title={`Goods of ${back.deliveryNumber} back to the depot`} label="Why did the goods come back?" min={3} onClose={() => setBack(null)} onSubmit={(reason) => run(() => opsApi.returnToDepot(back.id, reason), 'Goods are back at the depot.').then(() => { setBack(null); refresh() }).catch(() => undefined)} /> : null}
    </div>
  )
}

/** Goods that cannot be handed over (shown, never hidden). Partial or damaged goods go once their discrepancy is resolved. */
function blocked(d: DriverBoardDelivery): string | null {
  if (!d.driverId) return null
  if (!['ASSIGNED', 'DELAYED', 'RESCHEDULED'].includes(d.deliveryStatus)) return null
  const chk = d.shipment?.depotCheck
  if (!chk) return 'Not counted at the depot yet'
  if (chk.status === 'MISSING') return 'Goods missing at the depot'
  return null
}
