import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { opsApi } from '../../api/operationsFlow'
import type { ApiLoadListItem } from '../../api/types'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { inputClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { formatDate, formatDateTime } from '../../lib/formatters'

const REF_LABEL: Record<string, string> = { AIR: 'AWB number', SEA: 'Bill of lading / container', LAND: 'CMR / truck plate' }

/** The load's transport reference (AWB / B/L / CMR) and the actual arrival, kept apart from the depot verification. */
export function LoadTransportCard({ load }: { load: ApiLoadListItem }) {
  const { can } = useAuth()
  const [edit, setEdit] = useState<'transport' | 'arrival' | null>(null)
  const closed = load.status === 'CLOSED'
  const fact = (label: string, value: React.ReactNode) => (
    <div className="flex flex-col gap-0.5"><span className="text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">{label}</span><span className="text-[13px] font-medium">{value}</span></div>
  )
  return (
    <Card accent="transport" accentEdge className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 sm:p-3.5 xl:grid-cols-5">
      {fact('Carrier', load.carrierName || '—')}
      {fact(REF_LABEL[load.method] ?? 'Transport reference', load.transportReference || '—')}
      {fact('Expected → actual arrival', `${formatDate(load.estimatedArrivalDate)} → ${load.actualArrivalDate ? formatDate(load.actualArrivalDate) : 'not arrived'}`)}
      {fact('Arrived at', load.arrivalLocation || '—')}
      {fact('Depot verification', load.verifiedAt ? `Verified ${formatDateTime(load.verifiedAt)}` : load.arrivalProcessedAt ? <Link className="text-[var(--color-brand-link)] hover:underline" to="/depot">Counting at the depot</Link> : 'After arrival')}
      <div className="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-5">
        {can('loads:write') && !closed ? <Button size="sm" variant="secondary" onClick={() => setEdit('transport')}>Edit carrier and reference</Button> : null}
        {can('arrival:write') && load.arrivalProcessedAt && !closed ? <Button size="sm" variant="secondary" onClick={() => setEdit('arrival')}>Edit arrival date and place</Button> : null}
      </div>
      {edit ? <EditModal load={load} mode={edit} onClose={() => setEdit(null)} /> : null}
    </Card>
  )
}

function EditModal({ load, mode, onClose }: { load: ApiLoadListItem; mode: 'transport' | 'arrival'; onClose: () => void }) {
  const qc = useQueryClient()
  const { run, loading } = useAsyncAction()
  const [a, setA] = useState(mode === 'transport' ? (load.carrierName ?? '') : (load.actualArrivalDate?.slice(0, 10) ?? ''))
  const [b, setB] = useState(mode === 'transport' ? (load.transportReference ?? '') : (load.arrivalLocation ?? ''))
  const save = () => run(
    () => mode === 'transport'
      ? opsApi.updateTransport(load.id, { carrierName: a.trim() || null, transportReference: b.trim() || null })
      : opsApi.updateArrivalDetails(load.id, { actualArrivalDate: a || null, arrivalLocation: b.trim() || null }),
    'Load updated.',
  ).then(() => { for (const k of [['load'], ['loads'], ['depot']]) void qc.invalidateQueries({ queryKey: k }); onClose() }).catch(() => undefined)
  return (
    <Modal open onClose={onClose} title={mode === 'transport' ? 'Carrier and transport reference' : 'Actual arrival'}
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={loading} onClick={save}>Save</Button></div>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {mode === 'transport' ? (
          <>
            <label className="flex flex-col gap-1 text-[13px]">Carrier (airline / company)<input className={inputClassName} value={a} maxLength={200} onChange={(e) => setA(e.target.value)} /></label>
            <label className="flex flex-col gap-1 text-[13px]">{REF_LABEL[load.method] ?? 'Reference'}<input className={inputClassName} value={b} maxLength={200} onChange={(e) => setB(e.target.value)} /></label>
          </>
        ) : (
          <>
            <label className="flex flex-col gap-1 text-[13px]">Arrival date<input type="date" className={inputClassName} value={a} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setA(e.target.value)} /></label>
            <label className="flex flex-col gap-1 text-[13px]">Arrived at (depot / airport)<input className={inputClassName} value={b} maxLength={200} onChange={(e) => setB(e.target.value)} /></label>
          </>
        )}
      </div>
    </Modal>
  )
}
