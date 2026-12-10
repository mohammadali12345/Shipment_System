import { CustomerText } from '../../components/shared/CustomerText'
import { LoadTransportCard } from './LoadTransportCard'
import { EntityLink } from '../../components/shared/EntityLink'
import {
  Anchor,
  ArrowLeft,
  Boxes,
  CalendarClock,
  Hash,
  Layers,
  Package,
  Pencil,
  PlaneTakeoff,
  Plus,
  Printer,
  Receipt,
  Ship,
  TrendingUp,
  Users,
  Wallet,
  Weight,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useGoBack } from '../../hooks/useGoBack'
import { apiErrorMessage } from '../../api/client'
import { documentsApi } from '../../api/documents'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { AddShipmentsToLoadModal } from './AddShipmentsToLoadModal'
import { loadsApi } from '../../api/loads'
import { useQueryClient } from '@tanstack/react-query'
import { RecordExpenseModal } from '../../components/shared/RecordExpenseModal'
import { AssignDriverModal } from '../../components/shared/AssignDriverModal'
import { Button } from '../../components/ui/Button'
import { Card, CardHeader, SectionHeading } from '../../components/ui/Card'
import { DeliveryWorkTable } from '../../components/workspace/DeliveryWorkTable'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { IconChip } from '../../components/ui/IconChip'
import { Money } from '../../components/ui/Money'
import { LifecycleRail, LOAD_LIFECYCLE, MethodChip } from '../../components/ui/ShipmentVisuals'
import { DetailsSkeleton } from '../../components/ui/Skeleton'
import { StatCard } from '../../components/ui/StatCard'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { StatusStepper } from '../../components/ui/StatusStepper'
import type { LoadStatus } from '../../data/types/entities'
import { useCreateExpense } from '../../hooks/queries/useFinance'
import { useLoad, useProcessLoadArrival, useUpdateLoad, useUpdateLoadStatus } from '../../hooks/queries/useLoads'
import { useUnassignShipmentsFromLoad } from '../../hooks/queries/useShipments'
import { EditLoadDrawer } from '../Loads/EditLoadDrawer'
import type { UpdateLoadInput } from '../../api/loads'
import { useCurrencies } from '../../hooks/queries/useMasterData'
import { cardAccentVars } from '../../lib/accents'
import {
  apiLoadStatusMap,
  apiShipmentStatusMap,
  mapLoadStatusFromApi,
} from '../../lib/apiStatusMaps'
import { compareDecimalStrings, formatDate, formatMoney, formatWeightKg } from '../../lib/formatters'

const LOAD_STEPS = [
  { key: 'preparing', label: 'Preparing' },
  { key: 'loading', label: 'Loading' },
  { key: 'on-the-way', label: 'On the Way' },
  { key: 'arrived', label: 'Arrived' },
  { key: 'unloading', label: 'Unloading' },
  { key: 'ready-for-delivery', label: 'Ready for Delivery' },
  { key: 'closed', label: 'Closed' },
]

const STATUS_ACTIONS: Array<{ key: LoadStatus; api: 'PREPARING' | 'LOADING' | 'ON_THE_WAY' | 'ARRIVED' }> = [
  { key: 'preparing', api: 'PREPARING' },
  { key: 'loading', api: 'LOADING' },
  { key: 'on-the-way', api: 'ON_THE_WAY' },
  { key: 'arrived', api: 'ARRIVED' },
]

/** P0-7: the same moves the server allows (server/src/services/workflow/statusTransitions.ts). */
const ALLOWED_NEXT: Partial<Record<LoadStatus, Array<'PREPARING' | 'LOADING' | 'ON_THE_WAY' | 'ARRIVED'>>> = {
  preparing: ['LOADING', 'ON_THE_WAY'],
  loading: ['ON_THE_WAY', 'PREPARING'],
  'on-the-way': ['ARRIVED'],
}

function loadStepIndex(status: LoadStatus): number {
  const map: Record<LoadStatus, number> = {
    preparing: 0,
    loading: 1,
    'on-the-way': 2,
    arrived: 3,
    unloading: 4,
    'ready-for-delivery': 5,
    closed: 6,
  }
  return map[status] ?? 0
}

function profitMargin(revenue: string, profit: string): string {
  if (compareDecimalStrings(revenue, '0') <= 0) return '0'
  const rev = Number(revenue)
  const net = Number(profit)
  if (!Number.isFinite(rev) || rev === 0) return '0'
  return ((net / rev) * 100).toFixed(1)
}

/**
 * `formatMoney` bakes the currency code into its output. Presentation-only
 * split so the code can render as its own chip next to the figure.
 */
function amountOnly(amount: string | number | null | undefined, code: string): string {
  const formatted = formatMoney(amount, code)
  const negative = formatted.startsWith('-')
  const body = negative ? formatted.slice(1) : formatted
  const stripped = body.startsWith(`${code} `) ? body.slice(code.length + 1) : body
  return `${negative ? '-' : ''}${stripped}`
}

/** Recessed fact tile used for the voyage / routing details strip. */
function VoyageFact({
  label,
  value,
  icon,
  emphasis,
}: {
  label: string
  value: string
  icon: LucideIcon
  emphasis?: boolean
}) {
  return (
    <div className="group ui-inset flex items-center gap-3 px-3 py-2.5 transition-[border-color,box-shadow,transform] duration-[var(--motion-fast)] ease-[var(--ease-hover)] hover:-translate-y-px hover:border-[var(--accent-transport-border)] hover:shadow-[var(--shadow-sm)] motion-reduce:hover:transform-none">
      <IconChip icon={icon} family="transport" size="sm" motion="lift" />
      <div className="min-w-0">
        <p className="metric-label truncate">{label}</p>
        <p
          className={
            emphasis
              ? 'mt-0.5 truncate text-[14px] font-semibold text-[var(--color-brand-link)]'
              : 'mt-0.5 truncate text-[14px] font-semibold text-[var(--color-text-primary)]'
          }
        >
          {value}
        </p>
      </div>
    </div>
  )
}

export function LoadDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const back = useGoBack('/loads', 'Back to Loads')
  const location = useLocation()
  const { showToast } = useApp()

  const loadQuery = useLoad(id)
  const updateStatus = useUpdateLoadStatus(id ?? '')
  const updateLoad = useUpdateLoad(id ?? '')
  const processArrival = useProcessLoadArrival(id ?? '')
  const unassignShipments = useUnassignShipmentsFromLoad()
  const createExpense = useCreateExpense()
  const { data: currencies = [] } = useCurrencies()

  const [expenseOpen, setExpenseOpen] = useState(false)
  const [closeConfirm, setCloseConfirm] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [removeShipment, setRemoveShipment] = useState<{ id: string; shipmentNumber: string } | null>(null)
  const { run: runDoc, loading: docLoading } = useAsyncAction()

  useEffect(() => {
    const state = location.state as { editLoad?: boolean } | null
    if (state?.editLoad) {
      setEditOpen(true)
      navigate(location.pathname, { replace: true, state: {} })
    }
  }, [location.pathname, location.state, navigate])

  const load = loadQuery.data
  const uiStatus = load ? (mapLoadStatusFromApi(load.status) as LoadStatus) : 'preparing'
  const derived = load?.derived
  const shipments = load?.shipments ?? []
  const { can } = useAuth()
  // Depot staff work with goods, not with what the load costs or earns (the server does not send it to them).
  const seesLoadMoney = can('finance:sensitive') || can('receiving:read')
  const [addShipmentsOpen, setAddShipmentsOpen] = useState(false)
  const queryClient = useQueryClient()
  const [deleteState, setDeleteState] = useState<null | { blockers: string[] }>(null)
  const canDeleteLoad = can('loads:write') && can('records:delete')
  // A driver can be planned before arrival (requirement 12). It is only a plan: the delivery is created at arrival
  // and can be given to the driver once the load is Ready for Delivery.
  const canPlanDriver = can('deliveries:assign') && Boolean(load) && !load?.arrivalProcessedAt
  const [planShipmentIds, setPlanShipmentIds] = useState<string[]>([])
  const canAddShipments = can('shipments:write') && Boolean(load) && !load?.arrivalProcessedAt && (uiStatus === 'preparing' || uiStatus === 'loading')
  const isEmptyLoad = shipments.length === 0
  const expenses = load?.expenses ?? []
  const profitByCurrency = derived?.profitByCurrency ?? []

  const defaultCurrencyId = useMemo(
    () => currencies.find((c) => c.code === 'USD')?.id ?? currencies[0]?.id ?? '',
    [currencies],
  )

  const totalPieces = useMemo(
    () => shipments.reduce((sum, shipment) => sum + shipment.pieces, 0),
    [shipments],
  )

  const totalChargeByCurrency = useMemo(() => {
    const totals = new Map<string, { code: string; amount: string }>()
    for (const shipment of shipments) {
      const code = shipment.shippingCurrency?.code ?? 'USD'
      const current = totals.get(code)
      const nextAmount = current
        ? (Number(current.amount) + Number(shipment.finalShippingCharge)).toFixed(2)
        : Number(shipment.finalShippingCharge).toFixed(2)
      totals.set(code, { code, amount: nextAmount })
    }
    return [...totals.values()]
  }, [shipments])

  if (loadQuery.isLoading && !load) {
    return <DetailsSkeleton />
  }

  if (!load) {
    return (
      <div className="page-container">
        <Card accent="transport" accentEdge className="overflow-hidden">
          <EmptyState
            accent="transport"
            icon={PlaneTakeoff}
            title="Load not found."
            message="Pick a load from the list to open its manifest."
            action={
              <Link
                to="/loads"
                className="group inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-1.5 py-1 text-[13px] font-semibold text-[var(--color-brand-link)] hover:bg-[var(--color-info-bg)]"
              >
                <ArrowLeft className="size-4 transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:-translate-x-1 motion-reduce:transform-none" />
                Back to Loads
              </Link>
            }
          />
        </Card>
      </div>
    )
  }

  const status = apiLoadStatusMap[load.status] ?? {
    label: load.status.replace(/_/g, ' '),
    variant: 'partial' as const,
  }

  const MethodIcon: LucideIcon =
    load.method === 'AIR' ? PlaneTakeoff : load.method === 'SEA' ? Ship : Anchor

  const handleExpense = (data: {
    categoryId: string
    currencyId: string
    amount: string
    expenseDate: string
    description: string
    reference?: string
    notes?: string
  }) => {
    createExpense.mutate(
      {
        categoryId: data.categoryId,
        amount: data.amount,
        currencyId: data.currencyId,
        expenseDate: new Date(data.expenseDate).toISOString(),
        description: data.description,
        reference: data.reference,
        notes: data.notes,
        loadId: load.id,
      },
      {
        onSuccess: () => {
          showToast('Expense recorded.', 'success')
          setExpenseOpen(false)
        },
        onError: (error) => {
          showToast(apiErrorMessage(error, 'Failed to record expense.'), 'error')
        },
      },
    )
  }

  const runCheckIn = () => {
    processArrival.mutate(undefined, {
      onSuccess: (result) => {
        const created = result.created?.length ?? 0
        showToast(
          created > 0
            ? `Load checked in. ${created} delivery record(s) created.`
            : result.idempotent
              ? 'Arrival was already processed. No duplicate deliveries or charges were created.'
              : 'Load checked in.',
          'success',
        )
      },
      onError: (error) => {
        showToast(apiErrorMessage(error, 'Failed to process load arrival.'), 'error')
      },
    })
  }

  const handleStatusChange = (apiStatus: 'PREPARING' | 'LOADING' | 'ON_THE_WAY' | 'ARRIVED' | 'UNLOADING' | 'READY_FOR_DELIVERY') => {
    // B2-11 / P0-7: arriving and checking in is ONE server call (it moves the load to Arrived and creates the
    // deliveries together), so the load can never be left Arrived but not checked in.
    if (apiStatus === 'ARRIVED' && can('arrival:write')) {
      runCheckIn()
      return
    }
    updateStatus.mutate(apiStatus, {
      onSuccess: () => {
        const label = apiLoadStatusMap[apiStatus]?.label ?? apiStatus
        showToast(
          apiStatus === 'ARRIVED'
            ? 'Load marked as Arrived. The Lebanon office checks it in on the Arrival page.'
            : `Load status → ${label}`,
          'success',
        )
      },
      onError: (error) => {
        showToast(apiErrorMessage(error, 'Failed to update load status.'), 'error')
      },
    })
  }

  const handleCloseLoad = () => {
    updateStatus.mutate('CLOSED', {
      onSuccess: () => {
        showToast(`${load.loadNumber} closed.`, 'success')
        setCloseConfirm(false)
      },
      onError: (error) => {
        showToast(apiErrorMessage(error, 'Failed to close load.'), 'error')
      },
    })
  }

  return (
    <div className="page-container flex flex-col gap-5">
      <button
        type="button"
        onClick={back.go}
        className="group flex w-fit items-center gap-1 text-[13px] font-medium text-[var(--color-brand-link)] hover:underline"
      >
        <ArrowLeft className="size-4 transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:-translate-x-1 motion-reduce:transform-none" />
        Back to Loads
      </button>

      {/* Identity ------------------------------------------------------- */}
      <Card accent="transport" accentEdge className="group p-4 sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex min-w-0 items-start gap-3.5 sm:gap-4">
            <IconChip icon={MethodIcon} family="transport" size="xl" motion="lift" strokeWidth={1.9} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-[20px] leading-[var(--leading-tight)] font-bold tracking-[var(--type-tracking-tight)] text-[var(--color-text-primary)] sm:text-[22px]">
                  {load.loadNumber}
                </h2>
                <StatusBadge label={status.label} variant={status.variant} animateChange />
              </div>
              <p className="mt-1 text-[12px] text-[var(--color-text-muted)]">Created {formatDate(load.createdAt)}</p>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-[var(--color-text-secondary)]">
                <MethodChip method={load.method} />
                <span className="hidden h-3 w-px bg-[var(--color-border)] sm:block" aria-hidden />
                <span className="flex items-center gap-1.5">
                  <CalendarClock className="size-3.5 shrink-0 text-[var(--color-text-faint)]" />
                  {formatDate(load.departureDate)}
                </span>
                <LifecycleRail
                  steps={LOAD_LIFECYCLE}
                  current={uiStatus}
                  accent="transport"
                  label={`Load stage: ${status.label}`}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap xl:shrink-0 xl:justify-end">
            <Button
              className="w-full sm:w-auto"
              variant="secondary"
              icon={<Pencil className="size-4" />}
              onClick={() => setEditOpen(true)}
            >
              Edit Load
            </Button>
            <Button
              className="w-full sm:w-auto"
              variant="secondary"
              icon={<Printer className="size-4" />}
              loading={docLoading}
              disabled={!id}
              onClick={() =>
                runDoc(() => documentsApi.loadManifestPdf(id!, true), 'Load manifest opened for print.')
              }
            >
              Print Manifest
            </Button>
            <Button
              className="w-full sm:w-auto"
              variant="secondary"
              icon={<Receipt className="size-4" />}
              onClick={() => setExpenseOpen(true)}
            >
              Record Expense
            </Button>
            {canAddShipments ? (
              <Button
                className="w-full sm:w-auto"
                icon={<Plus className="size-4" />}
                onClick={() => setAddShipmentsOpen(true)}
              >
                Add Shipments
              </Button>
            ) : null}
            {canDeleteLoad ? (
              <Button
                className="w-full sm:w-auto"
                variant="secondary"
                onClick={async () => {
                  try {
                    const elig = await loadsApi.deleteEligibility(load.id)
                    setDeleteState({ blockers: elig.canHardDelete ? [] : elig.blockers })
                  } catch (error) {
                    showToast(apiErrorMessage(error, 'Could not check this load.'), 'error')
                  }
                }}
              >
                Delete
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      {/* Status progression -------------------------------------------- */}
      <section>
        <SectionHeading label="Load Status" accent="transport" />
        <StatusStepper steps={LOAD_STEPS} currentIndex={loadStepIndex(uiStatus)} />
      </section>

      {/* Voyage details ------------------------------------------------ */}
      <section>
        <SectionHeading label="Trip Details" accent="transport" />
        <Card
          accent="transport"
          accentEdge
          className="stagger-in grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-2 sm:p-3.5 xl:grid-cols-4"
        >
          <VoyageFact
            label="Departure"
            value={formatDate(load.departureDate)}
            icon={CalendarClock}
          />
          <VoyageFact
            label="Est. Arrival"
            value={formatDate(load.estimatedArrivalDate)}
            icon={CalendarClock}
          />
          <VoyageFact
            label="Reference #"
            value={load.origin ?? load.notes ?? '—'}
            icon={Hash}
            emphasis
          />
          <VoyageFact
            label={load.method === 'AIR' ? 'Aviation Port' : 'Port'}
            value={load.airportPort?.name ?? '—'}
            icon={load.method === 'AIR' ? PlaneTakeoff : Anchor}
          />
        </Card>
      </section>

      <section>
        <SectionHeading label="Transport and arrival" accent="transport" />
        <LoadTransportCard load={load} />
      </section>

      {/* Key metrics ---------------------------------------------------- */}
      <section>
        <SectionHeading label="Load Metrics" accent="transport" />
        <div className="stagger-in grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3 2xl:grid-cols-6">
          <StatCard label="Customers" value={derived?.customerCount ?? 0} icon={Users} accent="ops" />
          <StatCard
            label="Shipments"
            value={derived?.shipmentCount ?? 0}
            icon={Package}
            accent="ops"
          />
          <StatCard label="Parcels" value={derived?.totalParcels ?? 0} icon={Boxes} accent="transport" />
          <StatCard
            label="Weight"
            value={`${formatWeightKg(derived?.totalWeightKg)} KG`}
            icon={Weight}
            accent="transport"
          />
          {seesLoadMoney ? <>
          <StatCard
            label="Shipping Income"
            value={
              profitByCurrency.length === 1
                ? formatMoney(profitByCurrency[0].revenue, profitByCurrency[0].code)
                : profitByCurrency.length > 1
                  ? `${profitByCurrency.length} currencies`
                  : '—'
            }
            icon={TrendingUp}
            accent="finance"
          />
          <StatCard
            label="Profit"
            value={
              profitByCurrency.length === 1
                ? formatMoney(profitByCurrency[0].profit, profitByCurrency[0].code)
                : profitByCurrency.length > 1
                  ? `${profitByCurrency.length} currencies`
                  : '—'
            }
            icon={Wallet}
            accent="finance"
          />
          </> : null}
        </div>
      </section>

      {/* Load Workspace: once checked in, this load's deliveries are worked here (assign drivers, collect). ------- */}
      {load.arrivalProcessedAt && can('deliveries:read') ? (
        <section>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <SectionHeading label="Deliveries on this load" accent="delivery" />
            <Link to={`/deliveries?loadId=${load.id}`} className="text-[12.5px] font-semibold text-[var(--color-brand-link)] hover:underline">Open on the deliveries board</Link>
          </div>
          <Card accent="delivery" className="overflow-hidden">
            {uiStatus !== 'ready-for-delivery' && uiStatus !== 'closed' ? (
              <p className="border-b border-[var(--color-border)] bg-[var(--color-warning-bg)] px-4 py-2 text-[12.5px] text-[var(--color-warning-text)]">
                Drivers can be given these deliveries once the load is Ready for Delivery. Planned drivers are kept and preselected.
              </p>
            ) : null}
            <DeliveryWorkTable loadId={load.id} emptyText="No deliveries on this load." />
          </Card>
        </section>
      ) : null}

      {/* Manifest + financials ----------------------------------------- */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card accent="transport" className="overflow-hidden xl:col-span-2">
          <CardHeader
            bordered
            title="Shipments List"
            subtitle={`${shipments.length} shipment${shipments.length !== 1 ? 's' : ''} on this manifest`}
            icon={Package}
            accent="transport"
          />
          {shipments.length === 0 ? (
            <EmptyState
              accent="transport"
              icon={Package}
              title="No shipments on this load yet"
              message={
                canAddShipments
                  ? 'Add shipments that are waiting for a load. A load needs at least one shipment before it can leave or arrive.'
                  : 'This load has no shipments.'
              }
              action={
                canAddShipments ? (
                  <Button icon={<Plus className="size-4" />} onClick={() => setAddShipmentsOpen(true)}>
                    Add Shipments
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <DataTable>
              <table className="ui-table min-w-[940px]" style={cardAccentVars('transport')}>
                <thead>
                  <tr>
                    <th className="text-left">Shipment #</th>
                    <th className="text-left">Customer</th>
                    <th className="text-left">Goods</th>
                    <th className="text-left">Merchant</th>
                    <th className="col-numeric">Parcels</th>
                    <th className="col-numeric">Pieces</th>
                    <th className="col-numeric">Weight</th>
                    <th className="col-numeric">Charge</th>
                    <th className="text-left">Status</th>
                    <th className="text-left">Planned driver</th>
                    {(uiStatus === 'preparing' || uiStatus === 'loading') ? <th /> : null}
                  </tr>
                </thead>
                <tbody>
                  {shipments.map((s) => {
                    const st = apiShipmentStatusMap[s.status] ?? {
                      label: s.status.replace(/_/g, ' '),
                      variant: 'partial' as const,
                    }
                    return (
                      <tr key={s.id}>
                        <td>
                          <Link
                            to={`/shipments/${s.id}`}
                            className="cell-primary text-[var(--color-brand-link)] hover:underline"
                          >
                            {s.shipmentNumber}
                          </Link>
                        </td>
                        <td>
                          <EntityLink kind="customer" id={s.customer?.id} className="cell-primary"><CustomerText customer={s.customer} /></EntityLink>
                        </td>
                        <td className="text-[var(--color-text-secondary)]">{s.goodsType?.name}</td>
                        <td className="text-[var(--color-text-secondary)]"><EntityLink kind="merchant" id={s.merchant?.id}>{s.merchant?.name}</EntityLink></td>
                        <td className="col-numeric text-[var(--color-text-secondary)]">
                          {s.parcels}
                        </td>
                        <td className="col-numeric text-[var(--color-text-secondary)]">
                          {s.pieces}
                        </td>
                        <td className="col-numeric text-[var(--color-text-secondary)]">
                          {formatWeightKg(s.weightKg)} KG
                        </td>
                        <td className="col-numeric">
                          <Money
                            value={amountOnly(
                              s.finalShippingCharge,
                              s.shippingCurrency?.code ?? 'USD',
                            )}
                            currency={s.shippingCurrency?.code ?? 'USD'}
                            size="md"
                          />
                        </td>
                        <td>
                          <StatusBadge label={st.label} variant={st.variant} />
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <span className={s.plannedDriver ? 'cell-primary' : 'text-[var(--color-text-muted)]'}>
                              {s.plannedDriver ? `${s.plannedDriver.name} (planned)` : '—'}
                            </span>
                            {canPlanDriver ? (
                              <button
                                type="button"
                                className="text-[12px] font-semibold text-[var(--color-brand-link)] hover:underline"
                                onClick={() => setPlanShipmentIds([s.id])}
                              >
                                {s.plannedDriver ? 'Change' : 'Plan driver'}
                              </button>
                            ) : null}
                          </div>
                        </td>
                        {(uiStatus === 'preparing' || uiStatus === 'loading') ? (
                          <td>
                            <button
                              type="button"
                              className="text-[12px] font-semibold text-[var(--color-danger-text)] hover:underline"
                              onClick={() => setRemoveShipment({ id: s.id, shipmentNumber: s.shipmentNumber })}
                            >
                              Remove
                            </button>
                          </td>
                        ) : null}
                      </tr>
                    )
                  })}
                  {shipments.length > 0 && (
                    <tr className="bg-[var(--color-surface-sunken)] font-semibold [&>td]:border-t-2 [&>td]:border-t-[var(--color-border)]">
                      <td className="cell-primary" colSpan={2}>
                        Total Summary
                      </td>
                      <td className="cell-primary">{shipments.length} Shipments</td>
                      <td />
                      <td className="col-numeric cell-primary">{derived?.totalParcels ?? 0}</td>
                      <td className="col-numeric cell-primary">{totalPieces}</td>
                      <td className="col-numeric cell-primary">
                        {formatWeightKg(derived?.totalWeightKg)} KG
                      </td>
                      <td className="col-numeric">
                        {totalChargeByCurrency.length === 0 ? (
                          '—'
                        ) : (
                          <span className="flex flex-col items-end gap-1">
                            {totalChargeByCurrency.map((entry) => (
                              <Money
                                key={entry.code}
                                value={amountOnly(entry.amount, entry.code)}
                                currency={entry.code}
                                size="md"
                              />
                            ))}
                          </span>
                        )}
                      </td>
                      <td />
                      {(uiStatus === 'preparing' || uiStatus === 'loading') ? <td /> : null}
                    </tr>
                  )}
                </tbody>
              </table>
            </DataTable>
          )}
        </Card>

        <div className="flex flex-col gap-5">
          <Card accent="finance" className="overflow-hidden">
            <CardHeader
              bordered
              title="Load Expenses"
              icon={Receipt}
              accent="finance"
              action={
                <button
                  type="button"
                  onClick={() => setExpenseOpen(true)}
                  className="group/add inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-1 text-[12px] font-bold text-[var(--color-brand-link)] transition-colors duration-[var(--motion-fast)] hover:bg-[var(--color-info-bg)]"
                >
                  + Add
                </button>
              }
            />
            {expenses.length === 0 ? (
              <EmptyState
                accent="finance"
                icon={Receipt}
                title={seesLoadMoney ? 'No expenses recorded' : 'Recorded expenses are not shown here'}
                message={seesLoadMoney ? 'Add load expenses to track profitability.' : 'You can add an expense; Finance sees the list.'}
              />
            ) : (
              <div className="flex flex-col gap-2 p-3.5">
                {expenses.map((e) => (
                  <div
                    key={e.id}
                    className="group ui-inset flex items-start justify-between gap-3 px-3 py-2.5 transition-[border-color,box-shadow,transform] duration-[var(--motion-fast)] ease-[var(--ease-hover)] hover:-translate-y-px hover:border-[var(--accent-finance-border)] hover:shadow-[var(--shadow-sm)] motion-reduce:hover:transform-none"
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <IconChip icon={Receipt} family="finance" size="sm" motion="lift" />
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-[var(--color-text-primary)] capitalize">
                          {e.category.replace(/_/g, ' ')}
                        </p>
                        <p className="cell-secondary mt-0.5 leading-[var(--leading-snug)]">
                          {e.description}
                        </p>
                      </div>
                    </div>
                    <Money
                      value={amountOnly(e.amount, e.currency.code)}
                      currency={e.currency.code}
                      size="md"
                      className="shrink-0"
                    />
                  </div>
                ))}
                {derived?.expensesByCurrency && derived.expensesByCurrency.length > 0 && (
                  <div className="ui-well mt-1 flex flex-col gap-1.5 px-3 py-2.5">
                    {derived.expensesByCurrency.map((entry) => (
                      <div key={entry.currencyId} className="flex items-center justify-between gap-3">
                        <span className="metric-label">Total Expenses ({entry.code})</span>
                        <Money
                          value={amountOnly(entry.amount, entry.code)}
                          currency={entry.code}
                          size="md"
                          polarity="negative"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* Single navy feature surface on the page ------------------- */}
          {seesLoadMoney ? (
          <div className="group ui-card-dark p-4 sm:p-5" style={cardAccentVars('finance')}>
            <div className="flex items-center gap-2.5">
              <span
                className="inline-flex size-[26px] shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-white/10 text-[var(--color-brand-accent)] ring-1 ring-white/15 ring-inset transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] group-hover:scale-110 motion-reduce:transform-none"
                aria-hidden
              >
                <TrendingUp className="size-3.5" strokeWidth={2.25} />
              </span>
              <h3 className="text-[15px] font-bold text-[var(--color-brand-accent)]">
                Profitability Projection
              </h3>
            </div>
            {profitByCurrency.length === 0 ? (
              <p className="mt-4 text-[13px] text-[var(--color-text-sidebar)]">
                No financial activity yet.
              </p>
            ) : (
              <div className="mt-4 flex flex-col gap-4">
                {profitByCurrency.map((entry) => (
                  <dl
                    key={entry.currencyId}
                    className="flex flex-col gap-2 border-t border-[var(--color-sidebar-divider)] pt-3 text-[13px] first:border-0 first:pt-0"
                  >
                    <p className="inline-flex w-fit items-center rounded-[var(--radius-xs)] bg-white/10 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[var(--color-brand-accent)] uppercase">
                      {entry.code}
                    </p>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-[var(--color-text-sidebar)]">Gross Revenue</dt>
                      <dd className="font-semibold tabular-nums text-[var(--color-text-inverse)]">
                        {formatMoney(entry.revenue, entry.code)}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-[var(--color-text-sidebar)]">Expenses</dt>
                      <dd className="font-semibold tabular-nums text-[var(--color-danger-bg)]">
                        -{formatMoney(entry.expenses, entry.code)}
                      </dd>
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-[var(--color-sidebar-divider)] pt-2.5">
                      <dt className="text-[12px] font-bold tracking-[var(--type-tracking-label)] text-[var(--color-text-sidebar)] uppercase">
                        Net Profit
                      </dt>
                      <dd className="text-[1.25rem] leading-none font-bold tabular-nums tracking-[-0.03em] text-[var(--color-success-bg)]">
                        {formatMoney(entry.profit, entry.code)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-[var(--color-text-sidebar)]">Profit Margin</dt>
                      <dd>
                        <span className="rounded-[var(--radius-sm)] bg-[var(--color-success-bg)] px-2 py-0.5 text-[12px] font-bold tabular-nums text-[var(--color-success-text)]">
                          {profitMargin(entry.revenue, entry.profit)}%
                        </span>
                      </dd>
                    </div>
                  </dl>
                ))}
              </div>
            )}
          </div>
          ) : null}
        </div>
      </div>

      {/* Status actions ------------------------------------------------ */}
      {uiStatus !== 'closed' && (
        <Card
          accent="transport"
          variant="inset"
          className="flex flex-col gap-3 p-3 sm:flex-row sm:flex-wrap sm:items-center"
        >
          <span className="section-eyebrow sm:mr-1" style={cardAccentVars('transport')}>
            <Layers className="size-3.5" aria-hidden />
            Update Status
          </span>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            {(uiStatus === 'preparing' || uiStatus === 'loading' || uiStatus === 'on-the-way') &&
              STATUS_ACTIONS.filter(({ api }) =>
                (ALLOWED_NEXT[uiStatus] ?? []).includes(api) &&
                (api === 'ARRIVED' ? can('loads:write') || can('arrival:write') : can('loads:write')),
              ).map(({ key, api }) => (
                <Button
                  key={key}
                  className="w-full sm:w-auto"
                  variant="secondary"
                  size="sm"
                  disabled={
                    updateStatus.isPending ||
                    processArrival.isPending ||
                    (isEmptyLoad && (api === 'ON_THE_WAY' || api === 'ARRIVED'))
                  }
                  title={isEmptyLoad && (api === 'ON_THE_WAY' || api === 'ARRIVED') ? 'Add shipments to this load first.' : undefined}
                  onClick={() => handleStatusChange(api)}
                >
                  Mark {apiLoadStatusMap[api]?.label ?? key}
                </Button>
              ))}
            {uiStatus === 'arrived' && (
              <>
                {!load.arrivalProcessedAt && can('arrival:write') ? (
                  <Button
                    className="w-full sm:w-auto"
                    size="sm"
                    disabled={processArrival.isPending}
                    onClick={runCheckIn}
                  >
                    Process Arrival
                  </Button>
                ) : null}
                {load.arrivalProcessedAt && can('arrival:write') ? (
                  <Button
                    className="w-full sm:w-auto"
                    size="sm"
                    disabled={updateStatus.isPending}
                    onClick={() => handleStatusChange('UNLOADING')}
                  >
                    Start Unloading
                  </Button>
                ) : null}
                {/* P0-1: closing before check-in stranded the shipments; the server now refuses it too. */}
                {load.arrivalProcessedAt && can('loads:write') ? (
                  <Button
                    className="w-full sm:w-auto"
                    variant="secondary"
                    size="sm"
                    disabled={updateStatus.isPending}
                    onClick={() => setCloseConfirm(true)}
                  >
                    Close Load
                  </Button>
                ) : null}
              </>
            )}
            {uiStatus === 'unloading' && can('arrival:write') ? (
              <Button
                className="w-full sm:w-auto"
                size="sm"
                disabled={updateStatus.isPending}
                onClick={() => handleStatusChange('READY_FOR_DELIVERY')}
              >
                Mark Ready for Delivery
              </Button>
            ) : null}
            {uiStatus === 'ready-for-delivery' && can('loads:write') && (
              <Button
                className="w-full sm:w-auto"
                size="sm"
                disabled={updateStatus.isPending}
                onClick={() => setCloseConfirm(true)}
              >
                Close Load
              </Button>
            )}
          </div>
          <p className="w-full text-[12.5px] text-[var(--color-text-muted)]">
            {isEmptyLoad
              ? 'Add shipments to this load first. A load can leave or arrive only when it has shipments.'
              : uiStatus === 'ready-for-delivery'
                ? 'This load is Ready for Delivery. Give its deliveries to drivers on the Arrival page.'
                : uiStatus === 'unloading'
                  ? 'The load is being unloaded. Mark it Ready for Delivery when the parcels are ready, then drivers can be assigned.'
                  : load.arrivalProcessedAt
                ? 'This load is checked in. Start Unloading, then mark it Ready for Delivery before drivers are assigned.'
                : 'Marking a load as Arrived also checks it in: a delivery is made for each shipment and the shipping charge is added to each customer.'}
            {load.arrivalProcessedAt && can('arrival:read') ? (
              <>
                {' '}
                <Link to="/work/lebanon" className="font-semibold text-[var(--color-brand-link)] hover:underline">
                  Lebanon workspace
                </Link>
              </>
            ) : null}
          </p>
        </Card>
      )}

      <ConfirmModal
        open={deleteState !== null}
        onClose={() => setDeleteState(null)}
        title={deleteState && deleteState.blockers.length ? 'This load cannot be deleted' : 'Delete this load?'}
        description={
          deleteState && deleteState.blockers.length
            ? `${load.loadNumber} has ${deleteState.blockers.join(', ')}. Loads with shipments, deliveries, expenses or a completed arrival are kept so the history stays correct.`
            : `${load.loadNumber} is empty and will be deleted for good. This cannot be undone.`
        }
        confirmLabel={deleteState && deleteState.blockers.length ? 'OK' : 'Delete'}
        confirmVariant={deleteState && deleteState.blockers.length ? 'primary' : 'danger'}
        onConfirm={async () => {
          if (!deleteState || deleteState.blockers.length) {
            setDeleteState(null)
            return
          }
          try {
            await loadsApi.remove(load.id)
            await queryClient.invalidateQueries({ queryKey: ['loads'] })
            showToast(`${load.loadNumber} deleted.`, 'success')
            navigate('/loads')
          } catch (error) {
            showToast(apiErrorMessage(error, 'Could not delete this load.'), 'error')
          }
        }}
      />

      <AddShipmentsToLoadModal
        open={addShipmentsOpen}
        onClose={() => setAddShipmentsOpen(false)}
        loadId={load.id}
        loadNumber={load.loadNumber}
        method={load.method}
      />

      <ConfirmModal
        open={closeConfirm}
        onClose={() => setCloseConfirm(false)}
        title="Close Load"
        description={`Close ${load.loadNumber}? This marks the load as completed. Shipments already ready for delivery will not be moved backward.`}
        confirmLabel="Close Load"
        onConfirm={handleCloseLoad}
      />

      <ConfirmModal
        open={Boolean(removeShipment)}
        onClose={() => setRemoveShipment(null)}
        title="Remove shipment from load?"
        description={
          removeShipment
            ? `${removeShipment.shipmentNumber} will return to Waiting for Load. This is only allowed while the load is Preparing or Loading.`
            : ''
        }
        confirmLabel="Remove"
        confirmVariant="danger"
        onConfirm={() => {
          if (!removeShipment || !id) return
          unassignShipments.mutate(
            { shipmentIds: [removeShipment.id], loadId: id },
            {
              onSuccess: () => {
                showToast(`${removeShipment.shipmentNumber} removed from this load.`, 'success')
                setRemoveShipment(null)
              },
              onError: (error) => {
                showToast(apiErrorMessage(error, 'Could not remove shipment from load.'), 'error')
              },
            },
          )
        }}
      />

      {canPlanDriver ? (
        <AssignDriverModal
          mode="plan"
          open={planShipmentIds.length > 0}
          onClose={() => setPlanShipmentIds([])}
          deliveryIds={[]}
          shipmentIds={planShipmentIds}
          onAssigned={() => showToast('Driver planned. Nothing is assigned until the load is Ready for Delivery.', 'success')}
        />
      ) : null}
      <RecordExpenseModal
        open={expenseOpen}
        onClose={() => setExpenseOpen(false)}
        currencies={currencies}
        defaultCurrencyId={defaultCurrencyId}
        submitting={createExpense.isPending}
        onSubmit={handleExpense}
      />

      <EditLoadDrawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        load={load}
        submitting={updateLoad.isPending}
        onSubmit={(input: UpdateLoadInput) => {
          updateLoad.mutate(input, {
            onSuccess: () => {
              showToast('Load updated.', 'success')
              setEditOpen(false)
            },
            onError: (error) => showToast(apiErrorMessage(error, 'Failed to update load.'), 'error'),
          })
        }}
      />
    </div>
  )
}
