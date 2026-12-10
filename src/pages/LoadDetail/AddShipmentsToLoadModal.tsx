import { CustomerText } from '../../components/shared/CustomerText'
import { useEffect, useState } from 'react'
import { SearchInput } from '../../components/ui/SearchInput'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { Link } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useAssignShipmentsToLoad, useShipments } from '../../hooks/queries/useShipments'
import { mapMethodLabel } from '../../lib/apiStatusMaps'
import { cn } from '../../lib/cn'
import { formatWeightKg } from '../../lib/formatters'
import { sumWeightsKg } from '../../lib/decimalMath'

interface Props {
  open: boolean
  onClose: () => void
  loadId: string
  loadNumber: string
  method: 'AIR' | 'SEA' | 'LAND'
}

/** Pick shipments that are waiting for a load (same method) and put them on this load. */
export function AddShipmentsToLoadModal({ open, onClose, loadId, loadNumber, method }: Props) {
  const { showToast } = useApp()
  const { can } = useAuth()
  const assign = useAssignShipmentsToLoad()
  // Keep the whole record of what was ticked, so the total weight stays right when a search changes the list.
  const [picked, setPicked] = useState<Map<string, { weightKg: string }>>(new Map())
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 300)

  useEffect(() => {
    if (open) {
      setPicked(new Map())
      setSearch('')
    }
  }, [open])

  const query = useShipments({ loadAssignment: 'unassigned', method, page: 1, pageSize: 100, search: debouncedSearch || undefined })
  const rows = query.data?.data ?? []
  const totalMatches = query.data?.pagination.total ?? rows.length
  const totalWeight = sumWeightsKg([...picked.values()].map((s) => s.weightKg))

  const toggle = (shipment: { id: string; weightKg: string }) =>
    setPicked((prev) => {
      const next = new Map(prev)
      if (next.has(shipment.id)) next.delete(shipment.id)
      else next.set(shipment.id, { weightKg: shipment.weightKg })
      return next
    })

  const submit = async () => {
    try {
      await assign.mutateAsync({ shipmentIds: [...picked.keys()], loadId })
      showToast(`${picked.size} shipment(s) added to ${loadNumber}.`, 'success')
      onClose()
    } catch (error) {
      showToast(apiErrorMessage(error, 'Could not add the shipments.'), 'error')
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Add shipments to ${loadNumber}`}
      description={`Shipments that are waiting for a ${mapMethodLabel(method)} load.`}
      className="max-w-lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={assign.isPending}>Cancel</Button>
          <Button onClick={submit} disabled={picked.size === 0} loading={assign.isPending}>
            Add {picked.size > 0 ? picked.size : ''} {picked.size === 1 ? 'shipment' : 'shipments'}
          </Button>
        </>
      }
    >
      <div className="mb-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search shipment number or customer…" />
      </div>
      {query.isLoading ? (
        <p className="py-6 text-center text-[13px] text-[var(--color-text-muted)]">Loading…</p>
      ) : rows.length === 0 ? (
        <div className="py-6 text-center text-[13px] text-[var(--color-text-muted)]">
          <p>No {mapMethodLabel(method)} shipments are waiting for a load.</p>
          <p className="mt-1">
            Shipments are made from goods received in Turkey.{' '}
            {can('receiving:read') ? (
              <Link to="/turkey-receiving" className="font-semibold text-[var(--color-brand-link)] hover:underline" onClick={onClose}>
                Go to Receiving
              </Link>
            ) : null}
          </p>
        </div>
      ) : (
        <>
          <ul className="flex max-h-[50vh] flex-col overflow-y-auto rounded-[var(--radius-md)] border border-[var(--color-border)]">
            {rows.map((s) => (
              <li key={s.id} className="border-b border-[var(--color-border-soft)] last:border-0">
                <label
                  className={cn(
                    'flex cursor-pointer items-center gap-3 px-3 py-2.5 text-[13px] transition-colors hover:bg-[var(--color-surface-muted)]',
                    picked.has(s.id) && 'bg-[var(--color-info-bg)]/40',
                  )}
                >
                  <input type="checkbox" checked={picked.has(s.id)} onChange={() => toggle(s)} />
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold text-[var(--color-text-primary)]">{s.shipmentNumber}</span>
                    <span className="text-[var(--color-text-muted)]"> · <CustomerText customer={s.customer} fallback="Customer" /></span>
                  </span>
                  <span className="shrink-0 tabular-nums text-[var(--color-text-secondary)]">
                    {s.parcels} {s.parcels === 1 ? 'parcel' : 'parcels'} · {formatWeightKg(s.weightKg)} KG
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {totalMatches > rows.length ? (
            <p className="mt-2 text-[12px] text-[var(--color-text-muted)]">Showing the first {rows.length} of {totalMatches}. Type in the search box to find the rest.</p>
          ) : null}
          {picked.size > 0 ? (
            <p className="mt-2 text-[12.5px] text-[var(--color-info-text)]">
              {picked.size} selected · {formatWeightKg(totalWeight)} KG
            </p>
          ) : null}
        </>
      )}
    </Modal>
  )
}
