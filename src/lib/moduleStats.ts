import type { InsightSegment } from '../components/ui/ModuleInsight'
import { apiDeliveryStatusMap, apiLoadStatusMap, apiReceivingStatusMap, apiShipmentStatusMap } from './apiStatusMaps'

type Row = { status: string; count: number }

/** Order and colour of each status along the Turkey → Lebanon journey. */
const SHIPMENT_ORDER: Array<[string, string]> = [
  ['DRAFT', 'var(--chart-axis)'],
  ['RECEIVED', 'var(--chart-1)'],
  ['WAITING_FOR_LOAD', 'var(--chart-5)'],
  ['LOADING', 'var(--accent-ops-fg)'],
  ['ON_THE_WAY', 'var(--chart-2)'],
  ['ARRIVED', 'var(--accent-transport-fg)'],
  ['READY_FOR_DELIVERY', 'var(--chart-3)'],
  ['ASSIGNED', 'var(--accent-delivery-fg)'],
  ['OUT_FOR_DELIVERY', 'var(--chart-6)'],
  ['DELIVERED', 'var(--chart-4)'],
]
const LOAD_ORDER: Array<[string, string]> = [
  ['PREPARING', 'var(--chart-5)'],
  ['LOADING', 'var(--chart-1)'],
  ['ON_THE_WAY', 'var(--chart-2)'],
  ['ARRIVED', 'var(--accent-transport-fg)'],
  ['UNLOADING', 'var(--chart-3)'],
  ['READY_FOR_DELIVERY', 'var(--accent-delivery-fg)'],
  ['CLOSED', 'var(--chart-4)'],
]
const RECEIVING_ORDER: Array<[string, string]> = [
  ['INCOMPLETE', 'var(--chart-6)'],
  ['RECEIVED', 'var(--chart-1)'],
  ['WAITING_FOR_SHIPMENT', 'var(--chart-5)'],
  ['SHIPMENT_CREATED', 'var(--chart-2)'],
  ['ASSIGNED_TO_LOAD', 'var(--chart-4)'],
]
const DELIVERY_ORDER: Array<[string, string]> = [
  ['READY', 'var(--chart-1)'],
  ['ASSIGNED', 'var(--chart-3)'],
  ['OUT_FOR_DELIVERY', 'var(--chart-2)'],
  ['DELIVERED', 'var(--chart-4)'],
  ['FAILED', 'var(--chart-6)'],
  ['DELAYED', 'var(--chart-5)'],
  ['RESCHEDULED', 'var(--accent-ops-fg)'],
  ['CANCELLED', 'var(--chart-axis)'],
  ['RETURNED', 'var(--color-text-faint)'],
]

function build(
  order: Array<[string, string]>,
  labels: Record<string, { label: string }>,
  rows: Row[] | undefined,
  opts?: { active?: string; onPick?: (status: string) => void; hideEmpty?: boolean },
): InsightSegment[] {
  const m = new Map((rows ?? []).map((r) => [r.status, r.count]))
  // Any status the server returns that the order does not know yet is still shown, never dropped.
  const extra = [...m.keys()].filter((k) => !order.some(([s]) => s === k)).map((k) => [k, 'var(--chart-axis)'] as [string, string])
  return [...order, ...extra]
    .map(([status, color]) => ({
      key: status,
      label: labels[status]?.label ?? status,
      value: m.get(status) ?? 0,
      color,
      active: opts?.active === status,
      onClick: opts?.onPick ? () => opts.onPick!(opts.active === status ? 'all' : status) : undefined,
    }))
    .filter((s) => !opts?.hideEmpty || s.value > 0 || s.active)
}

export const shipmentSegments = (rows?: Row[], o?: Parameters<typeof build>[3]) => build(SHIPMENT_ORDER, apiShipmentStatusMap, rows, o)
export const loadSegments = (rows?: Row[], o?: Parameters<typeof build>[3]) => build(LOAD_ORDER, apiLoadStatusMap, rows, o)
export const receivingSegments = (rows?: Row[], o?: Parameters<typeof build>[3]) => build(RECEIVING_ORDER, apiReceivingStatusMap, rows, o)
export const deliverySegments = (rows?: Row[], o?: Parameters<typeof build>[3]) => build(DELIVERY_ORDER, apiDeliveryStatusMap, rows, o)

export const sumRows = (rows?: Row[], ...keys: string[]) =>
  (rows ?? []).filter((r) => keys.length === 0 || keys.includes(r.status)).reduce((s, r) => s + r.count, 0)

/** Page filters use lowercase-hyphen values ('on-the-way'); the API uses ON_THE_WAY. */
export const uiStatus = (api: string) => (api === 'all' ? 'all' : api.toLowerCase().replace(/_/g, '-'))
export const apiStatus = (ui: string) => (ui === 'all' ? 'all' : ui.toUpperCase().replace(/-/g, '_'))
export const countFor = (rows: Array<{ status: string; count: number }> | undefined, ui: string) =>
  rows ? (ui === 'all' ? sumRows(rows) : sumRows(rows, apiStatus(ui))) : undefined
