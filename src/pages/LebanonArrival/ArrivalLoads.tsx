import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, MapPinned, PlaneTakeoff } from 'lucide-react'
import { apiErrorMessage } from '../../api/client'
import type { ApiLoadListItem } from '../../api/types'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'
import { SectionHeading } from '../../components/ui/Card'
import { EmptyState } from '../../components/ui/EmptyState'
import { Segmented } from '../../components/ui/Segmented'
import { MethodChip } from '../../components/ui/ShipmentVisuals'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useLoads, useProcessLoadArrival, useUpdateLoadStatus } from '../../hooks/queries/useLoads'
import { apiLoadStatusMap, mapApiStatus } from '../../lib/apiStatusMaps'
import { formatDate } from '../../lib/formatters'

type Tab = 'coming' | 'waiting' | 'done'

/**
 * Every load that matters to the Lebanon office, in the order the work happens:
 * On the way → Waiting to check in → Checked in.
 * "Mark Arrived" and "Check in" are the same job: it marks the load arrived, makes a delivery for
 * each shipment and adds the shipping charge to each customer.
 */

type ActionLoad = Pick<ApiLoadListItem, 'id' | 'loadNumber' | 'status'> & { _count?: { shipments?: number } }

export function ArrivalAction({ load, label }: { load: ActionLoad; label: string }) {
  const { showToast } = useApp()
  const { can } = useAuth()
  const processArrival = useProcessLoadArrival(load.id)
  const shipments = load._count?.shipments ?? 0
  if (!can('arrival:write')) return null
  if (shipments === 0) {
    return (
      <Link to={`/loads/${load.id}`} className="text-[12.5px] font-semibold text-[var(--color-brand-link)] hover:underline">
        Add shipments first
      </Link>
    )
  }
  return (
    <Button
      size="sm"
      loading={processArrival.isPending}
      onClick={() =>
        processArrival.mutate(undefined, {
          onSuccess: (result) => {
            const created = result.created?.length ?? 0
            showToast(
              created > 0
                ? `${load.loadNumber} arrived. ${created} ${created === 1 ? 'delivery was' : 'deliveries were'} created. Give them to drivers below.`
                : `${load.loadNumber} arrived.`,
              'success',
            )
          },
          onError: (error) => showToast(apiErrorMessage(error, 'Could not check in this load.'), 'error'),
        })
      }
    >
      {label}
    </Button>
  )
}

/** After check-in: Start Unloading, then Ready for Delivery. Drivers can only be assigned once it is Ready. */
export function StageAction({ load }: { load: ActionLoad }) {
  const { showToast } = useApp()
  const { can } = useAuth()
  const updateStatus = useUpdateLoadStatus(load.id)
  const next =
    load.status === 'ARRIVED'
      ? { to: 'UNLOADING' as const, label: 'Start Unloading', done: `${load.loadNumber} is being unloaded.` }
      : load.status === 'UNLOADING'
        ? { to: 'READY_FOR_DELIVERY' as const, label: 'Mark Ready for Delivery', done: `${load.loadNumber} is Ready for Delivery. Drivers can be assigned now.` }
        : null
  if (!next || !can('arrival:write')) {
    return (
      <Link to={`/loads/${load.id}`} className="text-[12.5px] font-semibold text-[var(--color-brand-link)] hover:underline">
        View load
      </Link>
    )
  }
  return (
    <Button
      size="sm"
      loading={updateStatus.isPending}
      onClick={() =>
        updateStatus.mutate(next.to, {
          onSuccess: () => showToast(next.done, 'success'),
          onError: (error) => showToast(apiErrorMessage(error, 'Could not update this load.'), 'error'),
        })
      }
    >
      {next.label}
    </Button>
  )
}

function LoadRow({ load, action, showStage }: { load: ApiLoadListItem; action?: React.ReactNode; showStage?: boolean }) {
  const shipments = load._count?.shipments ?? 0
  const deliveries = load._count?.deliveries ?? 0
  const date = load.arrivalProcessedAt
    ? `Arrived ${formatDate(load.actualArrivalDate ?? load.arrivalProcessedAt)}`
    : load.estimatedArrivalDate
      ? `Expected ${formatDate(load.estimatedArrivalDate)}`
      : 'No date yet'
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border-soft)] px-4 py-3 last:border-0">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/loads/${load.id}`} className="font-bold text-[var(--color-brand-link)] hover:underline">
            {load.loadNumber}
          </Link>
          <MethodChip method={load.method} />
          {showStage ? (
            <StatusBadge label={mapApiStatus(apiLoadStatusMap, load.status).label} variant={mapApiStatus(apiLoadStatusMap, load.status).variant} />
          ) : null}
          {load.airportPort?.name ? (
            <span className="text-[12px] text-[var(--color-text-muted)]">{load.airportPort.name}</span>
          ) : null}
        </div>
        <p className="mt-0.5 text-[12.5px] text-[var(--color-text-muted)]">
          {date} · {shipments} {shipments === 1 ? 'shipment' : 'shipments'}
          {load.arrivalProcessedAt ? ` · ${deliveries} ${deliveries === 1 ? 'delivery' : 'deliveries'}` : ''}
          {shipments === 0 ? ' · nothing to deliver, this load is empty' : ''}
        </p>
      </div>
      {action}
    </li>
  )
}

export function ArrivalLoads() {
  const coming = useLoads({ status: 'ON_THE_WAY', pageSize: 100 })
  const waiting = useLoads({ status: 'ARRIVED', arrivalProcessed: false, pageSize: 100 })
  const done = useLoads({ arrivalProcessed: true, pageSize: 100 })
  const comingRows = coming.data?.data ?? []
  const waitingRows = waiting.data?.data ?? []
  const doneRows = done.data?.data ?? []

  const firstWithWork: Tab = waitingRows.length > 0 ? 'waiting' : comingRows.length > 0 ? 'coming' : 'done'
  const [picked, setPicked] = useState<Tab | null>(null)
  const tab = picked ?? firstWithWork

  const rows = tab === 'coming' ? comingRows : tab === 'waiting' ? waitingRows : doneRows

  const emptyText: Record<Tab, { title: string; message: string }> = {
    coming: { title: 'No loads on the way', message: 'A load shows here after the Turkey office marks it On the Way.' },
    waiting: { title: 'Nothing waiting to check in', message: 'Loads that arrived but are not checked in yet show here.' },
    done: { title: 'No loads checked in yet', message: 'After you mark a load as arrived it stays here. Start Unloading, then mark it Ready for Delivery so drivers can be assigned.' },
  }

  return (
    <section className="ui-card overflow-hidden" aria-label="Loads">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
        <div>
          <SectionHeading label="Loads" accent="transport" />
          <p className="text-[12.5px] text-[var(--color-text-muted)]">
            Mark a load as arrived to make a delivery for each shipment and add the shipping charge to each customer.
          </p>
        </div>
        <div className="scrollbar-thin max-w-full overflow-x-auto">
        <Segmented<Tab>
          label="Load stage"
          value={tab}
          onChange={setPicked}
          options={[
            { value: 'coming', label: 'On the Way', count: comingRows.length },
            { value: 'waiting', label: 'Waiting to Check In', count: waitingRows.length },
            { value: 'done', label: 'Checked In', count: doneRows.length },
          ]}
        />
        </div>
      </div>
      {rows.length === 0 ? (
        <EmptyState
          accent="transport"
          icon={tab === 'done' ? CheckCircle2 : tab === 'coming' ? PlaneTakeoff : MapPinned}
          title={emptyText[tab].title}
          message={emptyText[tab].message}
          className="py-10"
        />
      ) : (
        <ul>
          {rows.map((load) => (
            <LoadRow
              key={load.id}
              load={load}
              showStage={tab === 'done'}
              action={
                tab === 'coming' ? (
                  <ArrivalAction load={load} label="Mark Arrived" />
                ) : tab === 'waiting' ? (
                  <ArrivalAction load={load} label="Check In" />
                ) : (
                  <StageAction load={load} />
                )
              }
            />
          ))}
        </ul>
      )}
    </section>
  )
}
