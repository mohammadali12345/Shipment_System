import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { checkApiHealth } from '../../api/client'
import { opsApi, type DepotCheckStatus, type DepotCustomerRow, type DepotLoadDetail } from '../../api/operationsFlow'
import { useAuth } from '../../app/providers/AuthProvider'
import { enqueueDepotCount } from '../../offline/offlineMutations'
import { getOfflineEnabled } from '../../offline/preferences'

export interface DepotCountInput {
  shipmentId: string
  /** Cartons expected (for showing the result before the server answers). */
  parcels: number
  receivedParcels: number
  damagedParcels: number
  /** The ticked carton numbers. Left out when only the number was typed. */
  cartons?: number[]
  note?: string
}

const statusOf = (i: DepotCountInput): DepotCheckStatus =>
  i.receivedParcels === 0 ? 'MISSING' : i.damagedParcels > 0 ? 'DAMAGED' : i.receivedParcels < i.parcels ? 'PARTIAL' : 'RECEIVED'

/** Shows counts saved on this device in the lists already open, marked as not sent yet. */
function showUnsent(qc: QueryClient, input: DepotCountInput) {
  const check = {
    status: statusOf(input), expectedParcels: input.parcels, receivedParcels: input.receivedParcels, damagedParcels: input.damagedParcels,
    receivedCartons: input.cartons ?? [], note: input.note ?? null, checkedAt: new Date().toISOString(), checkedBy: null, unsent: true,
  }
  qc.setQueriesData<{ data: DepotCustomerRow[]; truncated: boolean }>({ queryKey: ['depot', 'customers'] }, (old) => old && {
    ...old, data: old.data.map((r) => ({ ...r, shipments: r.shipments.map((s) => (s.id === input.shipmentId ? { ...s, depotCheck: check } : s)) })),
  })
  qc.setQueriesData<DepotLoadDetail>({ queryKey: ['depot', 'load'] }, (old) => old && {
    ...old, shipments: old.shipments.map((s) => (s.id === input.shipmentId ? { ...s, depotCheck: check } : s)),
  })
}

/** Saves carton counts. With no connection they are kept on this device with the time they were made, and sent later. */
export function useDepotCount() {
  const qc = useQueryClient()
  const { user } = useAuth()
  return useMutation({
    mutationFn: async (counts: DepotCountInput[]): Promise<{ queued: boolean }> => {
      const online = navigator.onLine && (await checkApiHealth().catch(() => false))
      if (!online) {
        if (!getOfflineEnabled()) throw new Error('No connection. Saving on this device is switched off in Settings.')
        if (!user) throw new Error('Sign in required to save counts on this device.')
        for (const c of counts) {
          await enqueueDepotCount(c, { id: user.id, email: user.email })
          showUnsent(qc, c)
        }
        return { queued: true }
      }
      for (const { shipmentId, receivedParcels, damagedParcels, cartons, note } of counts) {
        await opsApi.checkShipment(shipmentId, { receivedParcels, damagedParcels, cartons, note })
      }
      return { queued: false }
    },
    // Also after an error: of several shipments, the first ones may already be saved.
    onSettled: (result) => {
      if (result?.queued) return
      for (const key of ['depot', 'deliveries', 'warehouse-distribution', 'alerts']) void qc.invalidateQueries({ queryKey: [key] })
    },
  })
}
