import { CustomerText } from '../../components/shared/CustomerText'
import { customerLabel } from '../../lib/customerLabel'
import { EntityLink } from '../../components/shared/EntityLink'
import { Download, Package, PackageCheck, Truck, Wallet } from 'lucide-react'
import { useMemo, useState, type ComponentProps } from 'react'
import { useUrlState } from '../../hooks/useUrlState'
import { Link } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { documentsApi } from '../../api/documents'
import { exportsApi } from '../../api/exports'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import type { ApiDeliveryListItem } from '../../api/types'
import { useApp } from '../../app/providers/AppProvider'
import { DeliveryDetailsDrawer } from '../../components/shared/DeliveryDetailsDrawer'
import { useAuth } from '../../app/providers/AuthProvider'
import { AssignDriverModal } from '../../components/shared/AssignDriverModal'
import { RecordCollectionModal } from '../../components/shared/RecordCollectionModal'
import { ReverseModal, type ReverseTarget } from '../../components/finance/ReverseModal'
import { Button } from '../../components/ui/Button'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { EmptyState } from '../../components/ui/EmptyState'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { CollectionInstructionModal } from '../../components/shared/CollectionInstructionModal'
import { BulkActionBar } from '../../components/ui/BulkActionBar'
import { DataTable } from '../../components/ui/DataTable'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar, useActiveFilterCount } from '../../components/ui/FilterToolbar'
import { Modal } from '../../components/ui/Modal'
import { Pagination } from '../../components/ui/Pagination'
import { SectionHeading } from '../../components/ui/Card'
import { StatCard } from '../../components/ui/StatCard'
import { ModuleInsight } from '../../components/ui/ModuleInsight'
import { WorkflowStrip } from '../../components/ui/WorkflowStrip'
import { useDashboardAnalytics } from '../../hooks/queries/useDashboard'
import { useQuery } from '@tanstack/react-query'
import { todayApi } from '../../api/today'
import { useCanOpen } from '../../config/useCanOpen'
import { apiStatus, countFor, deliverySegments, sumRows, uiStatus } from '../../lib/moduleStats'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { DriverJobsSkeleton, TableSkeleton } from '../../components/ui/Skeleton'
import { TabPanel, Tabs } from '../../components/ui/Tabs'
import { useCollections, useRecordCollection } from '../../hooks/queries/useCollections'
import { useDeliveries, useDriverJobs, useSetDriverEarning, useUpdateDeliveryStatus } from '../../hooks/queries/useDeliveries'
import { MyMoneyStrip } from '../../components/drivers/MyMoneyStrip'
import { isRuleCancelled, useCustomerRuleGuard } from '../../components/customers/useCustomerRuleGuard'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { useAreas } from '../../hooks/queries/useMasterData'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import {
  apiDeliveryStatusMap,
  apiPaymentStatusMap,
  mapApiStatus,
  mapDeliveryStatusToApi,
  mapPaymentStatusToApi,
} from '../../lib/apiStatusMaps'
import { collectionAmounts, shownPaymentStatus } from '../../lib/collectionAmounts'
import { formatDateTime, formatMoney, formatDate } from '../../lib/formatters'
import { cn } from '../../lib/cn'
import { DriverDeliveryCards } from './DriverDeliveryCards'
import { useAllDrivers } from '../../hooks/queries/usePickerOptions'
import { DeliveryExceptionModal, type DeliveryExceptionStatus } from './DeliveryExceptionModal'

type DeliveryTab = 'all' | 'ready' | 'assigned' | 'out-for-delivery' | 'delivered' | 'failed' | 'delayed' | 'rescheduled' | 'cancelled' | 'returned'

const TABS: { value: DeliveryTab; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'ready', label: 'Ready' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'out-for-delivery', label: 'Out for Delivery' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'failed', label: 'Failed' },
  { value: 'delayed', label: 'Delayed' },
  { value: 'rescheduled', label: 'Rescheduled' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'returned', label: 'Returned' },
]

const PAGE_SIZE = 25 // large volumes: fewer page turns

/** Loads that have arrived but are not Ready for Delivery yet: drivers can be planned, not given or started. */
const LOAD_NOT_READY_STATUSES = new Set(['ARRIVED', 'UNLOADING', 'arrived', 'unloading'])
function isLoadNotReady(d: { load?: { status: string } | null }): boolean {
  return Boolean(d.load && LOAD_NOT_READY_STATUSES.has(d.load.status))
}
const COLLECTIONS_PAGE_SIZE = 10 // large volumes: fewer page turns

type ExtendedDeliverySummary = {
  deliveredToday?: number
  remainingByCurrency?: Array<{ code: string; amount: string }>
}

/** The driver's own work, complete: every job still to do, and the finished ones 100 at a time. */
function DriverJobs(actions: Omit<ComponentProps<typeof DriverDeliveryCards>, 'todo' | 'done'>) {
  const [donePages, setDonePages] = useState(1)
  const todo = useDriverJobs('todo')
  const done = useDriverJobs('done', donePages)
  if (todo.first.isLoading) return <DriverJobsSkeleton />
  const problem = (q: typeof todo) => (!q.first.data ? apiErrorMessage(q.first.error, 'Your jobs could not be loaded. They appear here when the connection is back.')
    : q.incomplete ? 'Some jobs are still loading.'
      : q.first.isError ? `No connection. This list is from ${formatDateTime(new Date(q.first.dataUpdatedAt))}.` : null)
  return (
    <DriverDeliveryCards
      {...actions}
      todo={{ jobs: todo.jobs, total: todo.total, problem: problem(todo) }}
      done={{ jobs: done.jobs, total: done.total, problem: problem(done), hasMore: done.hasMore, onMore: () => setDonePages((n) => n + 1) }}
    />
  )
}

export function DeliveriesCollectionsPage() {
  const { showToast } = useApp()
  const { can, role } = useAuth()
  const isDriver = role === 'DRIVER'
  const canWriteDeliveries = can('deliveries:write')
  // P0-7: giving / planning / taking back a driver, re-opening, rescheduling, cancelling and returning are dispatch
  // decisions; the API checks deliveries:assign for them (deliveries:write alone is refused).
  const canAssign = can('deliveries:assign') && !isDriver
  const canWriteCollections = can('collections:write')
  const canReadCollections = can('collections:read')
  const canReverse = can('finance:reverse')
  const [reverseTarget, setReverseTarget] = useState<ReverseTarget | null>(null)

  // Tab, search and filters live in the URL: dashboard alerts, workspaces and record links open this board already
  // filtered (e.g. /deliveries?tab=failed, ?q=SHP-00012, ?loadId=…, ?customerId=…, ?assignment=unassigned).
  const [url, setUrl] = useUrlState({ tab: 'all', q: '', area: 'all', driver: 'all', dstatus: 'all', pay: 'all', page: '1', loadId: '', customerId: '', assignment: '' })
  const tab = (TABS.some((t) => t.value === url.tab) ? url.tab : 'all') as DeliveryTab
  const setTab = (v: DeliveryTab) => setUrl({ tab: v })
  const search = url.q
  const setSearch = (v: string) => setUrl({ q: v })
  const areaFilter = url.area
  const setAreaFilter = (v: string) => setUrl({ area: v })
  const driverFilter = url.driver
  const setDriverFilter = (v: string) => setUrl({ driver: v })
  const deliveryStatusFilter = url.dstatus
  const setDeliveryStatusFilter = (v: string) => setUrl({ dstatus: v })
  const paymentFilter = url.pay
  const setPaymentFilter = (v: string) => setUrl({ pay: v })
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const page = Math.max(1, Number(url.page) || 1)
  const setPage = (p: number) => setUrl({ page: String(p) })
  const [collectionsPage, setCollectionsPage] = useState(1)
  const [assignOpen, setAssignOpen] = useState(false)
  const [planOpen, setPlanOpen] = useState(false)
  const [collectionOpen, setCollectionOpen] = useState(false)
  const [collectionTarget, setCollectionTarget] = useState<ApiDeliveryListItem | null>(null)
  const [menuId, setMenuId] = useState<string | null>(null)
  const [confirmDeliveredId, setConfirmDeliveredId] = useState<string | null>(null)
  const [earningTarget, setEarningTarget] = useState<ApiDeliveryListItem | null>(null)
  const [detailsId, setDetailsId] = useState<string | null>(null)
  const [instructionTarget, setInstructionTarget] = useState<ApiDeliveryListItem | null>(null)
  const [earningAmount, setEarningAmount] = useState('')
  const { run: runDoc, loading: docLoading } = useAsyncAction()

  const printDriverSheet = () => {
    if (driverFilter === 'all') {
      showToast('Select a driver filter to print a delivery sheet.', 'info')
      return
    }
    void runDoc(() => documentsApi.driverDeliverySheetPdf(driverFilter, {}, true), 'Delivery sheet opened for print.')
  }
  const [failedTargetId, setFailedTargetId] = useState<string | null>(null)
  const [exceptionTarget, setExceptionTarget] = useState<{ delivery: ApiDeliveryListItem; status: DeliveryExceptionStatus } | null>(null)
  const [exceptionError, setExceptionError] = useState<string | null>(null)
  const [failureReason, setFailureReason] = useState('')

  const debouncedSearch = useDebouncedValue(search, 300)
  // A driver only sees their own jobs, so the office lists (areas, drivers) are not requested for them.
  const { data: areas = [] } = useAreas({ enabled: !isDriver })
  const { data: allDrivers = [] } = useAllDrivers({}, { enabled: !isDriver })

  const listStatus =
    deliveryStatusFilter !== 'all'
      ? mapDeliveryStatusToApi(deliveryStatusFilter)
      : tab !== 'all'
        ? mapDeliveryStatusToApi(tab)
        : undefined

  const canOpen = useCanOpen()
  const todayQuery = useQuery({ queryKey: ['dashboard', 'today'], queryFn: ({ signal }) => todayApi.get(signal), refetchInterval: 60_000 })
  const deliveredTodayReal = todayQuery.data?.lebanon?.doneToday.deliveriesDelivered
  const statsQuery = useDashboardAnalytics(30)
  const delRows = statsQuery.data?.deliveries?.byStatus

  const deliveriesQuery = useDeliveries({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    status: listStatus,
    paymentStatus: mapPaymentStatusToApi(paymentFilter),
    areaId: areaFilter === 'all' ? undefined : areaFilter,
    driverId: driverFilter === 'all' ? undefined : driverFilter,
    loadId: url.loadId || undefined,
    customerId: url.customerId || undefined,
    assignment: (url.assignment || undefined) as never,
  }, { enabled: !isDriver })

  const kpiSummaryQuery = useDeliveries({ page: 1, pageSize: 1 })
  const unpaidSummaryQuery = useDeliveries({ page: 1, pageSize: 1, paymentStatus: 'UNPAID' })
  const partialSummaryQuery = useDeliveries({ page: 1, pageSize: 1, paymentStatus: 'PARTIAL' })
  const deliveredSummaryQuery = useDeliveries({ page: 1, pageSize: 1, status: 'DELIVERED' })

  const collectionsQuery = useCollections({
    page: collectionsPage,
    pageSize: COLLECTIONS_PAGE_SIZE,
  })

  const updateStatus = useUpdateDeliveryStatus()
  const { run: runGuarded, dialog: ruleDialog } = useCustomerRuleGuard()
  const setDriverEarning = useSetDriverEarning()
  const recordCollection = useRecordCollection()

  const deliveriesData = deliveriesQuery.data?.data
  const deliveries = useMemo(() => deliveriesData ?? [], [deliveriesData])
  const pagination = deliveriesQuery.data?.pagination
  const totalPages = pagination?.totalPages ?? 1
  const drivers = allDrivers

  const tableKey = `${tab}-${debouncedSearch}-${areaFilter}-${driverFilter}-${deliveryStatusFilter}-${paymentFilter}-${page}`
  const activeFilterCount =
    useActiveFilterCount({
      area: areaFilter,
      driver: driverFilter,
      deliveryStatus: deliveryStatusFilter,
      payment: paymentFilter,
    }) + (search ? 1 : 0)

  const suggestedAreaId = useMemo(() => {
    const selected = deliveries.filter((d) => selectedIds.has(d.id))
    const areaIds = [...new Set(selected.map((d) => d.areaId).filter(Boolean))]
    return areaIds.length === 1 ? areaIds[0]! : undefined
  }, [deliveries, selectedIds])
  // Scenario 8: when every selected delivery has the same planned driver, that driver is preselected.
  const plannedDriverId = useMemo(() => {
    const planned = [...new Set(deliveries.filter((d) => selectedIds.has(d.id)).map((d) => d.plannedDriverId ?? ''))]
    return planned.length === 1 && planned[0] ? planned[0] : undefined
  }, [deliveries, selectedIds])

  const kpis = useMemo(() => {
    const summary = kpiSummaryQuery.data?.summary
    const extended = summary as ExtendedDeliverySummary | undefined
    const unpaidCount = unpaidSummaryQuery.data?.pagination?.total ?? 0
    const partialCount = partialSummaryQuery.data?.pagination?.total ?? 0
    const remainingByCurrency = extended?.remainingByCurrency ?? []
    const collectionOutstanding =
      remainingByCurrency.length > 0
        ? remainingByCurrency.map((entry) => formatMoney(entry.amount, entry.code)).join(' · ')
        : String(unpaidCount + partialCount)

    return {
      ready: summary?.ready ?? 0,
      outForDelivery: summary?.outForDelivery ?? 0,
      // "Today" only when the server really gives today's figure; otherwise the honest all-time count.
      deliveredIsToday: extended?.deliveredToday !== undefined || deliveredTodayReal !== undefined,
      delivered:
        extended?.deliveredToday ??
        deliveredTodayReal ??
        deliveredSummaryQuery.data?.pagination?.total ??
        0,
      collectionOutstanding,
    }
  }, [
    kpiSummaryQuery.data?.summary,
    unpaidSummaryQuery.data?.pagination?.total,
    partialSummaryQuery.data?.pagination?.total,
    deliveredSummaryQuery.data?.pagination?.total,
    deliveredTodayReal,
  ])

  const collections = collectionsQuery.data?.data ?? []
  const collectionsPagination = collectionsQuery.data?.pagination
  const collectionsTotalPages = collectionsPagination?.totalPages ?? 1

  const clearFilters = () => {
    setSearch('')
    setAreaFilter('all')
    setDriverFilter('all')
    setDeliveryStatusFilter('all')
    setPaymentFilter('all')
    setPage(1)
  }

  const filterControls = (
    <>
      <FilterSelect
        label="Area"
        value={areaFilter}
        onChange={(v) => {
          setAreaFilter(v)
          setPage(1)
        }}
        options={[
          { value: 'all', label: 'All' },
          ...areas.filter((a) => a.active).map((a) => ({ value: a.id, label: a.name })),
        ]}
      />
      <FilterSelect
        label="Driver"
        value={driverFilter}
        onChange={(v) => {
          setDriverFilter(v)
          setPage(1)
        }}
        options={[
          { value: 'all', label: 'All' },
          ...drivers.map((d) => ({ value: d.id, label: d.name })),
        ]}
      />
      <FilterSelect
        label="Payment Status"
        value={paymentFilter}
        onChange={(v) => {
          setPaymentFilter(v)
          setPage(1)
        }}
        options={[
          { value: 'all', label: 'All' },
          ...Object.entries(apiPaymentStatusMap).map(([value, { label }]) => ({
            value: value.toLowerCase(),
            label,
          })),
        ]}
      />
    </>
  )

  const handleStatusUpdate = async (
    deliveryId: string,
    status: 'READY' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED' | DeliveryExceptionStatus,
    reason?: string,
    extra?: { rescheduledFor?: string },
  ) => {
    try {
      await runGuarded((overrideReason) =>
        updateStatus.mutateAsync({
          deliveryId,
          input: {
            status,
            ...(status === 'FAILED' ? { failureReason: reason } : {}),
            ...(status === 'DELAYED' || status === 'RESCHEDULED' || status === 'CANCELLED' || status === 'RETURNED'
              ? { reason, rescheduledFor: extra?.rescheduledFor }
              : {}),
            overrideReason,
          },
        }),
      )
      const messages: Record<string, string> = {
        OUT_FOR_DELIVERY: 'Marked out for delivery.',
        DELIVERED: 'Delivery marked as delivered.',
        FAILED: 'Delivery marked as failed.',
        READY: 'Delivery reset to ready.',
        DELAYED: 'Delivery marked as delayed.',
        RESCHEDULED: 'Delivery moved to the new day.',
        CANCELLED: 'Delivery cancelled. No money was changed.',
        RETURNED: 'Delivery marked as returned. No money was changed.',
      }
      showToast(messages[status] ?? 'Delivery updated.', 'success')
    } catch (error) {
      if (isRuleCancelled(error)) return
      showToast(apiErrorMessage(error, 'Failed to update delivery status.'), 'error')
      throw error
    }
  }

  const handleRecordCollection = async (
    amount: string,
    paymentMethod?: string,
    notes?: string,
    cashboxAccountId?: string,
    confirmAdvance?: boolean,
  ) => {
    if (!collectionTarget) return
    try {
      await recordCollection.mutateAsync({
        deliveryId: collectionTarget.id,
        amount,
        paymentMethod: paymentMethod ?? 'Cash',
        notes: notes || undefined,
        cashboxAccountId,
        confirmAdvance,
      })
      showToast(
        `${formatMoney(amount, collectionTarget.currency.code)} from ${collectionTarget.customer?.name ?? 'the customer'} recorded.`,
        'success',
      )
      setCollectionOpen(false)
      setCollectionTarget(null)
    } catch (error) {
      showToast(apiErrorMessage(error, 'Could not save the payment.'), 'error')
      throw error
    }
  }

  const buildActionItems = (d: ApiDeliveryListItem) => {
    const items: Array<{ label: string; onClick: () => void; disabled?: boolean }> = [{ label: 'All details', onClick: () => setDetailsId(d.id) }]
    // A driver may only be given the job (or start it) once the load is Ready for Delivery; planning is always allowed.
    const loadNotReady = isLoadNotReady(d)
    if (!canWriteDeliveries) {
      if (canWriteCollections) {
        items.push({
          label: 'Collect Payment',
          onClick: () => {
            setCollectionTarget(d)
            setCollectionOpen(true)
          },
        })
      }
      return items
    }

    if (d.deliveryStatus === 'READY' && canAssign) {
      items.push({
        label: loadNotReady ? 'Assign Driver (load not ready yet)' : 'Assign Driver',
        disabled: loadNotReady,
        onClick: () => {
          if (loadNotReady) return
          setSelectedIds(new Set([d.id]))
          setAssignOpen(true)
        },
      })
      items.push({
        label: d.plannedDriverId ? 'Change Planned Driver' : 'Plan Driver (Pre-assign)',
        onClick: () => {
          setSelectedIds(new Set([d.id]))
          setPlanOpen(true)
        },
      })
    }
    if (d.deliveryStatus === 'ASSIGNED' || d.deliveryStatus === 'DELAYED' || d.deliveryStatus === 'RESCHEDULED') {
      items.push({
        label: loadNotReady
          ? 'Out for Delivery (load not ready yet)'
          : d.deliveryStatus === 'ASSIGNED' ? 'Mark Out for Delivery' : 'Resume: Out for Delivery',
        disabled: loadNotReady,
        onClick: () => {
          if (loadNotReady) return
          handleStatusUpdate(d.id, 'OUT_FOR_DELIVERY')
        },
      })
    }
    if (d.deliveryStatus === 'OUT_FOR_DELIVERY') {
      items.push(
        {
          label: 'Mark Delivered',
          onClick: () => setConfirmDeliveredId(d.id),
        },
        {
          label: 'Mark Failed',
          onClick: () => {
            setFailedTargetId(d.id)
            setFailureReason('')
          },
        },
      )
    }
    if (canAssign && (d.deliveryStatus === 'FAILED' || d.deliveryStatus === 'RETURNED' || d.deliveryStatus === 'CANCELLED')) {
      items.push({
        label: d.deliveryStatus === 'FAILED' ? 'Mark Ready' : 'Re-open (Ready)',
        onClick: () => handleStatusUpdate(d.id, 'READY'),
      })
    }
    if (canAssign && (d.deliveryStatus === 'DELAYED' || d.deliveryStatus === 'RESCHEDULED')) {
      items.push({ label: 'Take back (Ready)', onClick: () => handleStatusUpdate(d.id, 'READY') })
    }
    // Delayed, Rescheduled, Cancelled and Returned: a reason is always asked for, and no money is changed.
    const openException = (status: DeliveryExceptionStatus) => {
      setExceptionError(null)
      setExceptionTarget({ delivery: d, status })
    }
    if (['ASSIGNED', 'OUT_FOR_DELIVERY', 'RESCHEDULED'].includes(d.deliveryStatus)) items.push({ label: 'Delay…', onClick: () => openException('DELAYED') })
    if (canAssign && ['ASSIGNED', 'OUT_FOR_DELIVERY', 'DELAYED', 'FAILED'].includes(d.deliveryStatus)) items.push({ label: 'Reschedule…', onClick: () => openException('RESCHEDULED') })
    if (canAssign && ['OUT_FOR_DELIVERY', 'DELAYED', 'FAILED'].includes(d.deliveryStatus)) items.push({ label: 'Mark Returned…', onClick: () => openException('RETURNED') })
    if (canAssign && ['READY', 'ASSIGNED', 'DELAYED', 'RESCHEDULED', 'FAILED', 'RETURNED'].includes(d.deliveryStatus)) items.push({ label: 'Cancel delivery…', onClick: () => openException('CANCELLED') })
    if (canWriteCollections && d.deliveryStatus !== 'CANCELLED' && d.deliveryStatus !== 'RETURNED') {
      items.push({
        label: 'Collect Payment',
        onClick: () => {
          setCollectionTarget(d)
          setCollectionOpen(true)
        },
      })
    }
    if (!isDriver) {
      // P0-7: the server reassigns only Assigned, Failed, Delayed or Rescheduled deliveries (not Out for Delivery,
      // Delivered, Cancelled or Returned).
      if (canAssign && ['ASSIGNED', 'FAILED', 'DELAYED', 'RESCHEDULED'].includes(d.deliveryStatus)) {
        items.push({
          label: loadNotReady ? 'Reassign Driver (load not ready yet)' : 'Reassign Driver',
          disabled: loadNotReady,
          onClick: () => {
            if (loadNotReady) return
            setSelectedIds(new Set([d.id]))
            setAssignOpen(true)
          },
        })
      }
      if ((canAssign || can('finance:write')) && !['DELIVERED', 'CANCELLED', 'RETURNED'].includes(d.deliveryStatus)) {
        items.push({ label: 'What the driver collects…', onClick: () => setInstructionTarget(d) })
      }
      if (d.deliveryStatus !== 'DELIVERED') {
        items.push({
          label: 'Set driver earning',
          onClick: () => {
            setEarningTarget(d)
            setEarningAmount(d.driverEarningAmount ?? '')
          },
        })
      }
    }
    return items
  }

  if (!isDriver && deliveriesQuery.isLoading && !deliveriesQuery.data) {
    return (
      <div className="page-container">
        <TableSkeleton rows={8} cols={13} />
      </div>
    )
  }

  // With a saved list (no connection for a moment), keep showing it rather than an error.
  if (!isDriver && deliveriesQuery.isError && !deliveriesQuery.data) {
    return (
      <div className="page-container">
        <p className="text-sm text-[var(--color-danger-text)]">
          {apiErrorMessage(deliveriesQuery.error, 'Failed to load deliveries.')}
        </p>
      </div>
    )
  }

  return (
    <div className="page-container flex flex-col gap-5">
      {ruleDialog}
      {!isDriver ? (
        <h1 className="sr-only">Deliveries</h1>
      ) : null}
      {isDriver ? <MyMoneyStrip /> : null}
      {!isDriver ? (
      <>
        <WorkflowStrip
          steps={[
            { key: 'arrive', label: 'Loads arrive', hint: 'Check in and unload', to: canOpen('/lebanon-arrival') ? '/lebanon-arrival' : null },
            { key: 'dist', label: 'Hand to drivers', hint: 'At the depot', to: canOpen('/warehouse-distribution') ? '/warehouse-distribution' : null },
            { key: 'deliver', label: 'Deliver and collect', hint: 'Driver takes the payment', count: delRows ? sumRows(delRows, 'READY', 'ASSIGNED', 'OUT_FOR_DELIVERY') : null, current: true },
            { key: 'handover', label: 'Hand over cash', hint: 'Driver brings the money', to: canOpen('/hand-over') ? '/hand-over' : null },
          ]}
        />
      {delRows ? (
        <ModuleInsight
          title="Delivery board"
          subtitle="Every delivery by state · click to filter"
          icon={Truck}
          accent="delivery"
          total={sumRows(delRows)}
          totalLabel="deliveries on record"
          segments={deliverySegments(delRows, {
            active: apiStatus(tab),
            hideEmpty: true,
            onPick: (st) => {
              setTab(uiStatus(st) as DeliveryTab)
              setPage(1)
            },
          })}
          metrics={[
            { label: 'Need attention (failed or delayed)', value: sumRows(delRows, 'FAILED', 'DELAYED'), tone: sumRows(delRows, 'FAILED', 'DELAYED') > 0 ? 'danger' : 'default' },
            { label: 'Delivered (all time)', value: sumRows(delRows, 'DELIVERED'), tone: 'success' },
          ]}
        />
      ) : null}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Ready for Delivery" value={kpis.ready} icon={Package} accent="ops" />
        <StatCard label="Out for Delivery" value={kpis.outForDelivery} icon={Truck} accent="delivery" />
        <StatCard label={kpis.deliveredIsToday ? 'Delivered Today' : 'Delivered'} value={kpis.delivered} icon={PackageCheck} accent="success" />
        <StatCard label="Still To Collect" value={kpis.collectionOutstanding} icon={Wallet} accent="finance" />
      </div>
      </>
      ) : null}

      {!isDriver ? (
      <Tabs
        items={TABS.map((t) => ({ ...t, count: countFor(delRows, t.value) }))}
        value={tab}
        onChange={(v) => {
          setTab(v)
          setPage(1)
        }}
      />
      ) : null}

      {isDriver ? (
        <DriverJobs
          busy={updateStatus.isPending || recordCollection.isPending}
          onStatus={(id, status) => void handleStatusUpdate(id, status)}
          onCollect={(d) => {
            setCollectionTarget(d)
            setCollectionOpen(true)
          }}
          onFailed={(id) => setFailedTargetId(id)}
          onDelay={(d) => {
            setExceptionError(null)
            setExceptionTarget({ delivery: d, status: 'DELAYED' })
          }}
        />
      ) : null}

      {!isDriver ? (
      <>
      {url.loadId || url.customerId || url.assignment ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-info-bg)] px-3 py-2 text-[12.5px] text-[var(--color-info-text)]">
          <span>
            Showing only {[url.loadId ? 'one load' : null, url.customerId ? 'one customer' : null, url.assignment === 'unassigned' ? 'deliveries without a driver' : url.assignment === 'assigned' ? 'deliveries with a driver' : null].filter(Boolean).join(' · ')}.
          </span>
          <button type="button" className="font-semibold underline" onClick={() => setUrl({ loadId: '', customerId: '', assignment: '' })}>Show all</button>
        </div>
      ) : null}
      <TabPanel tabKey={tab}>
        <div className="ui-card overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-[var(--color-border)] p-4">
            {canAssign && (
              <BulkActionBar
                count={selectedIds.size}
                label="deliveries selected"
                onClear={() => setSelectedIds(new Set())}
              >
                <Button
                  size="sm"
                  onClick={() => setAssignOpen(true)}
                  disabled={selectedIds.size === 0 || deliveries.some((d) => selectedIds.has(d.id) && isLoadNotReady(d))}
                  title={deliveries.some((d) => selectedIds.has(d.id) && isLoadNotReady(d)) ? 'Some selected deliveries are on a load that is not Ready for Delivery yet. You can plan a driver for them instead.' : undefined}
                >
                  Assign Driver
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setPlanOpen(true)} disabled={selectedIds.size === 0}>
                  Plan Driver
                </Button>
                <Button variant="secondary" size="sm" disabled={docLoading} onClick={printDriverSheet}>
                  Print Delivery Sheet
                </Button>
              </BulkActionBar>
            )}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <FilterToolbar
                embedded
                search={search}
                onSearchChange={(v) => {
                  setSearch(v)
                  setPage(1)
                }}
                searchPlaceholder="Customer name, code, phone, shipment or driver…"
                filters={filterControls}
                activeFilterCount={activeFilterCount}
                onClear={clearFilters}
                className="min-w-0 flex-1"
              />
              <Button
                variant="secondary"
                size="sm"
                icon={<Download className="size-4" />}
                disabled={docLoading}
                onClick={() =>
                  runDoc(
                    () =>
                      exportsApi.deliveries({
                        search: debouncedSearch || undefined,
                        status: listStatus,
                        paymentStatus: mapPaymentStatusToApi(paymentFilter),
                        areaId: areaFilter === 'all' ? undefined : areaFilter,
                        driverId: driverFilter === 'all' ? undefined : driverFilter,
                      }),
                    'Deliveries export downloaded.',
                  )
                }
              >
                Export Deliveries
              </Button>
            </div>
          </div>

          <DataTable animateKey={tableKey}>
            <div className="overflow-x-auto">
              <table className="ui-table w-full min-w-[1100px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-muted)]">
                    {canWriteDeliveries && (
                      <th className="w-10 px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label="Select all deliveries on this page"
                          checked={
                            deliveries.length > 0 && deliveries.every((d) => selectedIds.has(d.id))
                          }
                          onChange={() => {
                            const ids = deliveries.map((d) => d.id)
                            setSelectedIds(
                              new Set(
                                ids.every((id) => selectedIds.has(id)) ? [] : ids,
                              ),
                            )
                          }}
                        />
                      </th>
                    )}
                    {[
                      'Shipment #',
                      'Customer',
                      'Area',
                      'Driver',
                      'Parcels',
                      'Created',
                      'Total',
                      'Paid',
                      'To Collect',
                      'Delivery Status',
                      'Payment Status',
                      '',
                    ].map((h) => (
                      <th key={h} className="px-3 py-3 font-semibold text-[var(--color-text-muted)]">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {deliveries.length === 0 ? (
                    <tr>
                      <td colSpan={canWriteDeliveries ? 13 : 12}>
                        <EmptyState
                          title="No deliveries found"
                          message="Deliveries appear after load arrival processing in Lebanon."
                        />
                      </td>
                    </tr>
                  ) : (
                    deliveries.map((d) => {
                      const currencyCode = d.currency.code
                      const ds = mapApiStatus(apiDeliveryStatusMap, d.deliveryStatus)
                      const ps = mapApiStatus(apiPaymentStatusMap, shownPaymentStatus(d))
                      const actionItems = buildActionItems(d)
                      const amounts = collectionAmounts(d)
                      return (
                        <tr
                          key={d.id}
                          className={cn(
                            'border-b border-[var(--color-border)]',
                            selectedIds.has(d.id) && 'bg-[var(--color-info-bg)]/30',
                          )}
                        >
                          {canWriteDeliveries && (
                            <td className="px-4 py-3">
                              <input
                                type="checkbox"
                                aria-label="Select this delivery"
                                checked={selectedIds.has(d.id)}
                                onChange={() =>
                                  setSelectedIds((prev) => {
                                    const next = new Set(prev)
                                    if (next.has(d.id)) next.delete(d.id)
                                    else next.add(d.id)
                                    return next
                                  })
                                }
                              />
                            </td>
                          )}
                          <td className="px-3 py-3 font-medium">
                            {d.shipmentId ? (
                              <Link to={`/shipments/${d.shipmentId}`} className="text-[var(--color-brand-link)] hover:underline">
                                {d.shipment?.shipmentNumber ?? '—'}
                              </Link>
                            ) : (
                              d.shipment?.shipmentNumber ?? '—'
                            )}
                          </td>
                          <td className="px-3 py-3"><EntityLink kind="customer" id={d.customer?.id}><CustomerText customer={d.customer} /></EntityLink></td>
                          <td className="px-3 py-3">{d.area?.name ?? '—'}</td>
                          <td className="px-3 py-3">
                            {d.driver?.name ?? (
                              d.plannedDriver ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-warning-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-warning-text)]">
                                  Planned: {d.plannedDriver.name}
                                </span>
                              ) : '—'
                            )}
                          </td>
                          <td className="px-3 py-3">{d.shipment?.parcels ?? '—'}</td>
                          <td className="px-3 py-3 text-[var(--color-text-secondary)]">{formatDate(d.createdAt)}</td>
                          <td className="px-3 py-3">{formatMoney(amounts.total, currencyCode)}</td>
                          <td className="px-3 py-3">{formatMoney(amounts.paid, currencyCode)}</td>
                          <td className="px-3 py-3">
                            {formatMoney(amounts.toCollect, currencyCode)}
                            {d.officeCredit && Number(d.officeCredit) > 0 ? (
                              <span className="block text-[11px] text-[var(--color-text-muted)]">{formatMoney(d.officeCredit, currencyCode)} paid at office</span>
                            ) : null}
                            {d.depositCredit && Number(d.depositCredit) > 0 ? (
                              <span className="block text-[11px] text-[var(--color-text-muted)]">{formatMoney(d.depositCredit, currencyCode)} from deposit</span>
                            ) : null}
                          </td>
                          <td className="px-3 py-3">
                            <StatusBadge label={ds.label} variant={ds.variant} />
                            {d.exceptionReason && ['DELAYED', 'RESCHEDULED', 'CANCELLED', 'RETURNED'].includes(d.deliveryStatus) ? (
                              <p className="mt-1 max-w-[180px] text-[11px] text-[var(--color-text-muted)]">
                                {d.deliveryStatus === 'RESCHEDULED' && d.rescheduledFor ? `For ${formatDate(d.rescheduledFor)} · ` : ''}
                                {d.exceptionReason}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-3 py-3">
                            <StatusBadge label={ps.label} variant={ps.variant} />
                          </td>
                          <td className="px-3 py-3">
                            {actionItems.length > 0 && (
                              <ActionMenu
                                open={menuId === d.id}
                                onClose={() => setMenuId(null)}
                                trigger={
                                  <button
                                    type="button"
                                    aria-label="Delivery actions"
                                    onClick={() => setMenuId(menuId === d.id ? null : d.id)}
                                    className="rounded-[var(--radius-md)] p-1.5 hover:bg-[var(--color-surface-muted)]"
                                  >
                                    ⋯
                                  </button>
                                }
                                items={actionItems}
                              />
                            )}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </DataTable>
          <Pagination
            page={page}
            totalPages={totalPages}
            onPageChange={setPage}
            totalItems={pagination?.total ?? deliveries.length}
            pageSize={PAGE_SIZE}
          />
        </div>
      </TabPanel>
      </>
      ) : null}

      {canReadCollections && !isDriver && (
        <section className="ui-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-3">
            <SectionHeading label="Recent Payments Received" accent="finance" />
            <Button variant="secondary" size="sm" disabled={docLoading} onClick={() => runDoc(() => exportsApi.collections(), 'Payments export downloaded.')}>
              Export Payments
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="ui-table w-full min-w-[800px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-muted)]">
                  {['Payment #', 'Shipment', 'Customer', 'Amount', 'Method', 'Paid On', 'Receipt', ...(canReverse ? [''] : [])].map((h, i) => (
                    <th key={`${h}-${i}`} className="px-3 py-3 font-semibold text-[var(--color-text-muted)]">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {collectionsQuery.isLoading && !collectionsQuery.data ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-6 text-center text-[var(--color-text-muted)]">
                      Loading collections…
                    </td>
                  </tr>
                ) : collections.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <EmptyState title="No payments yet" message="Payments appear here when customers pay." />
                    </td>
                  </tr>
                ) : (
                  collections.map((c) => (
                    <tr key={c.id} className={`border-b border-[var(--color-border)]${c.reversedAt ? ' opacity-60' : ''}`}>
                      <td className="px-3 py-3 font-medium">{c.collectionNumber}{c.reversedAt ? <span className="ml-2 rounded-[var(--radius-xs)] bg-[var(--color-surface-muted)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--color-text-secondary)]">Reversed</span> : null}</td>
                      <td className="px-3 py-3">{c.shipment?.shipmentNumber ?? '—'}</td>
                      <td className="px-3 py-3"><CustomerText customer={c.customer} /></td>
                      <td className="px-3 py-3">{formatMoney(c.amount, c.currency.code)}</td>
                      <td className="px-3 py-3">{c.paymentMethod}</td>
                      <td className="px-3 py-3">{formatDateTime(c.collectedAt)}</td>
                      <td className="px-3 py-3">
                        <Button variant="secondary" size="sm" disabled={docLoading} onClick={() => runDoc(() => documentsApi.collectionReceiptPdf(c.id, true), 'Receipt opened for print.')}>
                          Print
                        </Button>
                      </td>
                      {canReverse ? (
                        <td className="px-3 py-3">
                          {c.reversedAt ? null : (
                            <Button variant="secondary" size="sm" onClick={() => setReverseTarget({ kind: 'COLLECTION', id: c.id, label: `Payment ${c.collectionNumber} · ${formatMoney(c.amount, c.currency.code)} from ${customerLabel(c.customer, 'customer')}` })}>
                              Reverse
                            </Button>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pagination
            page={collectionsPage}
            totalPages={collectionsTotalPages}
            onPageChange={setCollectionsPage}
            totalItems={collectionsPagination?.total ?? collections.length}
            pageSize={COLLECTIONS_PAGE_SIZE}
          />
        </section>
      )}

      <DeliveryDetailsDrawer deliveryId={detailsId} onClose={() => setDetailsId(null)} />
      <ReverseModal target={reverseTarget} onClose={() => setReverseTarget(null)} />
      {instructionTarget ? <CollectionInstructionModal delivery={instructionTarget} onClose={() => setInstructionTarget(null)} /> : null}

      {canWriteDeliveries && !isDriver && (
        <AssignDriverModal
          open={assignOpen}
          onClose={() => setAssignOpen(false)}
          deliveryIds={[...selectedIds]}
          suggestedAreaId={suggestedAreaId}
          plannedDriverId={plannedDriverId}
          onAssigned={() => {
            showToast('Driver assigned.', 'success')
            setSelectedIds(new Set())
          }}
        />
      )}

      {canWriteDeliveries && !isDriver && (
        <AssignDriverModal
          mode="plan"
          open={planOpen}
          onClose={() => setPlanOpen(false)}
          deliveryIds={[...selectedIds]}
          suggestedAreaId={suggestedAreaId}
          onAssigned={() => {
            showToast('Driver planned.', 'success')
            setSelectedIds(new Set())
          }}
        />
      )}

      {canWriteCollections && (
        <RecordCollectionModal
          open={collectionOpen}
          onClose={() => {
            setCollectionOpen(false)
            setCollectionTarget(null)
          }}
          delivery={collectionTarget}
          customerName={customerLabel(collectionTarget?.customer, '')}
          shipmentNumber={collectionTarget?.shipment?.shipmentNumber}
          submitting={recordCollection.isPending}
          driverMode={isDriver}
          onSubmit={handleRecordCollection}
        />
      )}

      <ConfirmModal
        open={confirmDeliveredId !== null}
        onClose={() => setConfirmDeliveredId(null)}
        title="Mark Delivery Delivered"
        description="This marks the delivery as completed. It does not record a payment or mark the shipment as paid."
        confirmLabel="Mark Delivered"
        onConfirm={() => {
          if (confirmDeliveredId) {
            handleStatusUpdate(confirmDeliveredId, 'DELIVERED')
          }
        }}
      />

      <DeliveryExceptionModal
        status={exceptionTarget?.status ?? null}
        subject={exceptionTarget ? `${customerLabel(exceptionTarget.delivery.customer, 'Customer')} · ${exceptionTarget.delivery.shipment?.shipmentNumber ?? ''}` : undefined}
        busy={updateStatus.isPending}
        error={exceptionError}
        onClose={() => setExceptionTarget(null)}
        onSubmit={async ({ reason, rescheduledFor }) => {
          if (!exceptionTarget) return
          try {
            await handleStatusUpdate(exceptionTarget.delivery.id, exceptionTarget.status, reason, { rescheduledFor })
            setExceptionTarget(null)
          } catch (error) {
            setExceptionError(apiErrorMessage(error, 'Could not save.'))
          }
        }}
      />

      <Modal
        open={failedTargetId !== null}
        onClose={() => {
          setFailedTargetId(null)
          setFailureReason('')
        }}
        title="Mark Delivery Failed"
        description="Confirm this delivery could not be completed."
        className="max-w-md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setFailedTargetId(null)
                setFailureReason('')
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!failureReason.trim() || updateStatus.isPending}
              onClick={async () => {
                if (!failedTargetId || !failureReason.trim()) return
                try {
                  await handleStatusUpdate(failedTargetId, 'FAILED', failureReason.trim())
                  setFailedTargetId(null)
                  setFailureReason('')
                } catch {
                  // Error toast shown in handleStatusUpdate; keep modal open.
                }
              }}
            >
              {updateStatus.isPending ? 'Saving…' : 'Mark Failed'}
            </Button>
          </>
        }
      >
        <label className="flex flex-col gap-1.5 text-[13px]">
          <span className="text-[12px] font-semibold text-[var(--color-text-secondary)]">
            Failure reason <span className="text-[var(--color-danger)]">*</span>
          </span>
          <textarea
            value={failureReason}
            onChange={(e) => setFailureReason(e.target.value)}
            className={textareaClassName}
            rows={3}
            placeholder="Describe why the delivery failed"
            required
          />
        </label>
      </Modal>

      <Modal
        open={earningTarget !== null}
        onClose={() => {
          setEarningTarget(null)
          setEarningAmount('')
        }}
        title="Set driver earning"
        description="Company cost owed to the driver for this delivery. Separate from cash collected from the customer. Locked after the delivery is marked delivered."
        className="max-w-md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setEarningTarget(null)
                setEarningAmount('')
              }}
            >
              Cancel
            </Button>
            <Button
              loading={setDriverEarning.isPending}
              onClick={async () => {
                if (!earningTarget) return
                try {
                  await setDriverEarning.mutateAsync({
                    deliveryId: earningTarget.id,
                    amount: earningAmount.trim() || '0',
                  })
                  showToast('Driver earning saved.', 'success')
                  setEarningTarget(null)
                  setEarningAmount('')
                } catch (error) {
                  showToast(apiErrorMessage(error, 'Could not save driver earning.'), 'error')
                }
              }}
            >
              Save
            </Button>
          </>
        }
      >
        <FormField label="Earning amount" hint={earningTarget ? earningTarget.currency.code : undefined}>
          <input
            className={inputClassName}
            type="number"
            min="0"
            step="0.01"
            value={earningAmount}
            onChange={(e) => setEarningAmount(e.target.value)}
          />
        </FormField>
      </Modal>
    </div>
  )
}
