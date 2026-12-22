import { CustomerMoneyStrip } from '../../components/customers/CustomerMoneyStrip'
import { EntityLink } from '../../components/shared/EntityLink'
import { ArrowLeft, MoreHorizontal } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useOpenEditFromNavigation } from '../../lib/useOpenEditFromNavigation'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useGoBack } from '../../hooks/useGoBack'
import { useAuth } from '../../app/providers/AuthProvider'
import { gateRecordItems } from '../../lib/recordMenu'
import { useApp } from '../../app/providers/AppProvider'
import { ApiError, apiErrorMessage } from '../../api/client'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { Button } from '../../components/ui/Button'
import { SectionHeading } from '../../components/ui/Card'
import { DocumentCode } from '../../components/ui/DocumentCode'
import { EmptyState } from '../../components/ui/EmptyState'
import { Modal } from '../../components/ui/Modal'
import { Money } from '../../components/ui/Money'
import { MethodChip } from '../../components/ui/ShipmentVisuals'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { DetailsSkeleton } from '../../components/ui/Skeleton'
import { DetailCard } from '../../components/forms/SelectedEntityPreview'
import { ShipmentJourneyTimeline } from '../../components/shipments/ShipmentJourneyTimeline'
import { NextStepCard } from '../../components/shipments/NextStepCard'
import {
  useArchiveShipment,
  useDeleteShipment,
  useRestoreShipment,
  useShipment,
  useShipmentDeleteEligibility,
  useShipmentEditPolicy,
  useUpdateShipment,
} from '../../hooks/queries/useShipments'
import { apiShipmentStatusMap, mapApiStatus, mapMethodLabel } from '../../lib/apiStatusMaps'
import { formatDate, formatDateTime, formatWeightKg } from '../../lib/formatters'
import { EditShipmentDrawer } from './EditShipmentDrawer'
import { CorrectWeightModal } from './CorrectWeightModal'
import { CreditNotesPanel } from './CreditNotesPanel'

function InfoBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">{title}</p>
      <div className="text-[13px] text-[var(--color-text-primary)]">{children}</div>
    </div>
  )
}

export function ShipmentDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const back = useGoBack('/shipments', 'Back to shipments')
  const { can } = useAuth()
  const { showToast } = useApp()
  const canWrite = can('shipments:write')

  const shipmentQuery = useShipment(id)
  const policyQuery = useShipmentEditPolicy(canWrite ? id : undefined)
  const shipment = shipmentQuery.data

  const [menuOpen, setMenuOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [weightOpen, setWeightOpen] = useState(false)
  useOpenEditFromNavigation(useCallback(() => setEditOpen(true), []))
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [restoreOpen, setRestoreOpen] = useState(false)

  const updateShipment = useUpdateShipment(id ?? '')
  const archiveShipment = useArchiveShipment(id ?? '')
  const restoreShipment = useRestoreShipment(id ?? '')
  const deleteShipment = useDeleteShipment()
  const deleteEligibility = useShipmentDeleteEligibility(id, deleteOpen || menuOpen)

  if (shipmentQuery.isLoading && !shipment) return <DetailsSkeleton />

  if (shipmentQuery.isError) {
    const err = shipmentQuery.error
    const message =
      err instanceof ApiError && err.status === 404
        ? 'Shipment not found.'
        : apiErrorMessage(err, 'Failed to load shipment.')
    return (
      <div className="page-container">
        <DetailCard>
          <EmptyState title={message} message="Return to the shipments list." />
          <Link to="/shipments" className="mt-4 inline-flex text-[13px] font-semibold text-[var(--color-brand-link)]">
            Back to shipments
          </Link>
        </DetailCard>
      </div>
    )
  }

  if (!shipment || !id) return null

  const archived = Boolean(shipment.archivedAt)
  const status = mapApiStatus(apiShipmentStatusMap, shipment.status)
  const currencyCode = shipment.shippingCurrency?.code ?? 'USD'
  const customer = shipment.customer
  const receiving = shipment.receiving
  const load = shipment.load
  const delivery = shipment.delivery
  const rateSource =
    shipment.shippingRateSource === 'CUSTOMER'
      ? 'Customer rate'
      : shipment.shippingRateSource === 'MANUAL'
        ? 'Manual'
        : 'Default'

  const deleteBlockers = deleteEligibility.data?.blockers ?? []

  return (
    <div className="page-container flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={back.go}
          className="group flex w-fit items-center gap-1 text-[13px] font-medium text-[var(--color-brand-link)] hover:underline"
        >
          <ArrowLeft className="size-4 transition-transform duration-200 group-hover:-translate-x-0.5" />
          {back.label}
        </button>
        {canWrite ? (
          <ActionMenu
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            trigger={
              <Button variant="secondary" size="sm" icon={<MoreHorizontal className="size-4" />} onClick={() => setMenuOpen((v) => !v)}>
                Actions
              </Button>
            }
            items={gateRecordItems([
              ...(!archived ? [{ label: 'Edit', onClick: () => setEditOpen(true) }] : []),
              ...(!archived && can('shipments:write') && !delivery ? [{ label: 'Correct weight…', onClick: () => setWeightOpen(true) }] : []),
              ...(archived
                ? [{ label: 'Restore', onClick: () => setRestoreOpen(true) }]
                : [{ label: 'Archive', onClick: () => setArchiveOpen(true) }]),
              {
                label: 'Delete',
                destructive: true,
                separatorBefore: true,
                disabled: deleteBlockers.length > 0,
                onClick: () => setDeleteOpen(true),
              },
            ], { archive: can('records:archive'), delete: can('records:delete') })}
          />
        ) : null}
      </div>

      {archived ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-4 py-2 text-[13px] text-[var(--color-warning-text)]">
          This shipment is archived and hidden from normal operational lists.
        </div>
      ) : null}

      <DetailCard interactive>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <DocumentCode code={shipment.shipmentNumber} size="lg" />
            <StatusBadge label={status.label} variant={status.variant} animateChange />
            {archived ? <StatusBadge label="Archived" variant="danger" /> : null}
            <MethodChip method={mapMethodLabel(shipment.method)} />
          </div>
        </div>

        {customer ? <div className="mt-5"><CustomerMoneyStrip customerId={customer.id} title="Money of this customer" /></div> : null}
        <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          <InfoBlock title="Customer">
            {customer ? (
              <Link to={`/customers/${customer.id}`} className="font-semibold text-[var(--color-brand-link)] hover:underline">
                {customer.code} · {customer.name}
              </Link>
            ) : (
              '—'
            )}
          </InfoBlock>
          <InfoBlock title="Shipment">
            <p className="font-semibold">{mapMethodLabel(shipment.method)}</p>
            <p className="text-[var(--color-text-secondary)]">
              {shipment.parcels} parcel{shipment.parcels !== 1 ? 's' : ''} · {shipment.pieces} piece
              {shipment.pieces !== 1 ? 's' : ''} · {formatWeightKg(shipment.weightKg)} KG
            </p>
          </InfoBlock>
          <InfoBlock title="Pricing">
            <p className="font-semibold">
              {shipment.shippingRatePerKg} {currencyCode}/KG
            </p>
            <Money value={shipment.finalShippingCharge} currency={currencyCode} size="md" />
            <p className="text-[12px] text-[var(--color-text-muted)]">{rateSource}</p>
          </InfoBlock>
          <InfoBlock title="Business date">
            <p className="font-semibold">{formatDate(shipment.receivedAt)}</p>
            <p className="text-[12px] text-[var(--color-text-muted)]">Created {formatDateTime(shipment.createdAt)}</p>
          </InfoBlock>
        </div>
      </DetailCard>

      <NextStepCard shipment={shipment} />

      <DetailCard>
        <SectionHeading label="Journey" accent="transport" />
        <div className="mt-4 overflow-x-auto pb-2">
          <ShipmentJourneyTimeline
            status={shipment.status}
            hasReceiving={Boolean(receiving)}
            hasLoad={Boolean(load)}
            hasDelivery={Boolean(delivery)}
          />
        </div>
      </DetailCard>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <DetailCard>
          <SectionHeading label="Links" accent="ops" />
          <dl className="mt-3 grid gap-3 text-[13px]">
            <div>
              <dt className="text-[var(--color-text-muted)]">Merchant</dt>
              <dd className="mt-0.5 font-semibold">
                {shipment.merchant ? (
                  <Link to={`/merchants/${shipment.merchantId}`} className="text-[var(--color-brand-link)] hover:underline">
                    {(shipment.merchant as { code?: string }).code ?? ''} · {shipment.merchant.name}
                  </Link>
                ) : (
                  '—'
                )}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--color-text-muted)]">Related receiving</dt>
              <dd className="mt-0.5 font-semibold"><EntityLink kind="receiving" id={receiving?.id}>{receiving?.receivingNumber ?? '—'}</EntityLink></dd>
            </div>
            <div>
              <dt className="text-[var(--color-text-muted)]">Load</dt>
              <dd className="mt-0.5 font-semibold">
                {load ? (
                  <Link to={`/loads/${load.id}`} className="text-[var(--color-brand-link)] hover:underline">
                    {load.loadNumber}
                  </Link>
                ) : (
                  'Not assigned'
                )}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--color-text-muted)]">Description</dt>
              <dd className="mt-0.5 font-semibold">{shipment.description}</dd>
            </div>
          </dl>
        </DetailCard>

        <DetailCard>
          <SectionHeading label="Customer contact" accent="delivery" />
          {customer ? (
            <div className="mt-3 flex flex-col gap-1 text-[13px]">
              <p className="font-semibold">{customer.phone}</p>
              <p className="text-[var(--color-text-secondary)]">
                {[customer.area?.name, customer.address].filter(Boolean).join(' · ') || '—'}
              </p>
              <Button variant="secondary" size="sm" className="mt-3 w-fit" onClick={() => navigate(`/customers/${customer.id}`)}>
                Open customer
              </Button>
            </div>
          ) : (
            <p className="mt-3 text-[13px] text-[var(--color-text-muted)]">No customer linked.</p>
          )}
        </DetailCard>
      </div>

      {delivery ? (
        <DetailCard>
          <SectionHeading label="Delivery" accent="delivery" />
          <p className="mt-2 text-[13px] text-[var(--color-text-secondary)]">
            {delivery.deliveryNumber ?? delivery.id} · Driver: {delivery.driver ? <EntityLink kind="driver" id={delivery.driver.id}>{delivery.driver.name}</EntityLink> : 'Unassigned'}
          </p>
        </DetailCard>
      ) : null}

      <CreditNotesPanel
        shipmentId={shipment.id}
        delivery={delivery ? { id: delivery.id, deliveryStatus: delivery.deliveryStatus, amountDue: delivery.amountDue, driverId: delivery.driver?.id ?? null } : null}
      />

      {weightOpen && shipment ? <CorrectWeightModal shipment={shipment} onClose={() => setWeightOpen(false)} /> : null}
      <EditShipmentDrawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        shipment={shipment}
        policy={policyQuery.data}
        submitting={updateShipment.isPending}
        onSubmit={async (payload) => {
          try {
            await updateShipment.mutateAsync(payload)
            showToast('Shipment updated.', 'success')
            setEditOpen(false)
          } catch (error) {
            showToast(apiErrorMessage(error, 'Update failed.'), 'error')
          }
        }}
      />

      <Modal
        open={restoreOpen}
        onClose={() => setRestoreOpen(false)}
        title="Restore shipment?"
        description="This shipment will appear in active operational lists again."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRestoreOpen(false)}>Cancel</Button>
            <Button
              loading={restoreShipment.isPending}
              onClick={async () => {
                try {
                  await restoreShipment.mutateAsync()
                  showToast('Shipment restored.', 'success')
                  setRestoreOpen(false)
                } catch (error) {
                  showToast(apiErrorMessage(error, 'Restore failed.'), 'error')
                }
              }}
            >
              Restore
            </Button>
          </>
        }
      >
        <span className="sr-only">Confirm restore</span>
      </Modal>

      <Modal
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title="Archive shipment?"
        description="Archived shipments are hidden from load assignment and default lists. History is preserved."
        footer={
          <>
            <Button variant="secondary" onClick={() => setArchiveOpen(false)}>Cancel</Button>
            <Button
              loading={archiveShipment.isPending}
              onClick={async () => {
                try {
                  await archiveShipment.mutateAsync()
                  showToast('Shipment archived.', 'success')
                  setArchiveOpen(false)
                } catch (error) {
                  showToast(apiErrorMessage(error, 'Archive failed.'), 'error')
                }
              }}
            >
              Archive
            </Button>
          </>
        }
      >
        <span className="sr-only">Confirm archive</span>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={deleteBlockers.length ? 'Cannot delete shipment' : 'Delete shipment?'}
        description={
          deleteBlockers.length
            ? `This shipment has ${deleteBlockers.join(', ')}. Archive instead to hide it while keeping history.`
            : 'Permanent delete is only allowed when there is no load, delivery, payment or money history.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>Cancel</Button>
            {deleteBlockers.length ? (
              <Button onClick={() => { setDeleteOpen(false); setArchiveOpen(true) }}>Archive instead</Button>
            ) : (
              <Button
                loading={deleteShipment.isPending}
                onClick={async () => {
                  try {
                    await deleteShipment.mutateAsync(id)
                    showToast('Shipment deleted.', 'success')
                    navigate('/shipments')
                  } catch (error) {
                    showToast(apiErrorMessage(error, 'Delete failed.'), 'error')
                  }
                }}
              >
                Delete permanently
              </Button>
            )}
          </>
        }
      >
        <span className="sr-only">Confirm delete</span>
      </Modal>
    </div>
  )
}
