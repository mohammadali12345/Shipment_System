import { CustomerText } from '../../components/shared/CustomerText'
import { MerchantRefundClaims } from './MerchantRefundClaims'
import { ArrowLeft, MoreHorizontal, Store } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useOpenEditFromNavigation } from '../../lib/useOpenEditFromNavigation'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { exportsApi } from '../../api/exports'
import { useAuth } from '../../app/providers/AuthProvider'
import { useApp } from '../../app/providers/AppProvider'
import { gateRecordItems } from '../../lib/recordMenu'
import { RecordPaymentModal } from '../Accounts/RecordPaymentModal'
import { AddChargeModal } from '../Accounts/AddChargeModal'
import { useRecordCharge, useRecordPayment } from '../../hooks/queries/useAccounts'
import type { ApiAccountListItem } from '../../api/types'
import { ApiError, apiErrorMessage } from '../../api/client'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { Button } from '../../components/ui/Button'
import { DocumentCode } from '../../components/ui/DocumentCode'
import { DetailCard } from '../../components/forms/SelectedEntityPreview'
import { EmptyState } from '../../components/ui/EmptyState'
import { IconChip } from '../../components/ui/IconChip'
import { Modal } from '../../components/ui/Modal'
import { SectionHeading } from '../../components/ui/Card'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { DetailsSkeleton } from '../../components/ui/Skeleton'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import {
  useDeleteMerchant,
  useMerchant,
  useMerchantDeleteEligibility,
  useUpdateMerchant,
} from '../../hooks/queries/useMerchants'
import { merchantTypeLabel } from '../../lib/merchantType'
import { formatDate, formatMoney } from '../../lib/formatters'
import { EditMerchantDrawer } from './EditMerchantDrawer'
import { useQuickIntent } from '../../lib/useQuickIntent'

export function MerchantProfilePage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { can } = useAuth()
  const { showToast } = useApp()
  const canWrite = can('merchants:write')
  const canFinanceWrite = can('finance:write')

  const merchantQuery = useMerchant(id)
  const updateMerchant = useUpdateMerchant(id ?? '')
  const deleteMerchant = useDeleteMerchant()
  const { run: runExport, loading: exportLoading } = useAsyncAction()

  const [menuOpen, setMenuOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [chargeOpen, setChargeOpen] = useState(false)
  useOpenEditFromNavigation(useCallback(() => setEditOpen(true), []))
  const recordPayment = useRecordPayment()
  const recordCharge = useRecordCharge()

  const deleteEligibility = useMerchantDeleteEligibility(id, deleteOpen)
  // "Pay a merchant" from the quick actions opens the payment form straight away.
  useQuickIntent('pay', () => setPaymentOpen(true), Boolean(merchantQuery.data))

  if (merchantQuery.isLoading && !merchantQuery.data) return <DetailsSkeleton />

  if (merchantQuery.isError || !merchantQuery.data) {
    const message =
      merchantQuery.error instanceof ApiError && merchantQuery.error.status === 404
        ? 'Merchant not found.'
        : apiErrorMessage(merchantQuery.error, 'Failed to load merchant.')
    return (
      <div className="page-container">
        <DetailCard>
          <EmptyState title={message} message="" />
          <Link to="/merchants" className="mt-4 inline-flex text-[13px] font-semibold text-[var(--color-brand-link)]">
            Back to merchants
          </Link>
        </DetailCard>
      </div>
    )
  }

  const { merchant, balance, shipments, receivings, ledgerEntries, accountId } = merchantQuery.data
  const currencyCode = merchant.currency?.code ?? 'USD'
  const archived = merchant.status === 'INACTIVE'
  const deleteBlockers = deleteEligibility.data?.blockers ?? []
  const merchantAccount: ApiAccountListItem | null =
    accountId && merchant.currency
      ? {
          id: accountId,
          type: 'MERCHANT',
          status: 'ACTIVE',
          partyId: merchant.id,
          partyType: 'MERCHANT',
          code: merchant.code,
          name: merchant.name,
          phone: merchant.phone ?? '',
          debit: balance?.debit ?? '0',
          credit: balance?.credit ?? '0',
          balance: balance?.balance ?? '0',
          balanceStatus: 'open',
          lastActivityAt: null,
          currency: merchant.currency,
        }
      : null

  return (
    <div className="page-container flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/merchants')}
          className="group flex items-center gap-1 text-[13px] font-medium text-[var(--color-brand-link)] hover:underline"
        >
          <ArrowLeft className="size-4 transition-transform duration-200 group-hover:-translate-x-0.5" />
          Back to merchants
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
            items={gateRecordItems(
              [
                { label: 'Edit', onClick: () => setEditOpen(true) },
                archived
                  ? { label: 'Restore', onClick: () => setRestoreOpen(true) }
                  : { label: 'Archive', onClick: () => setArchiveOpen(true) },
                { label: 'Delete', onClick: () => setDeleteOpen(true), destructive: true, separatorBefore: true },
              ],
              { archive: can('records:archive'), delete: can('records:delete') },
            )}
          />
        ) : null}
      </div>

      <DetailCard interactive>
        <div className="flex flex-wrap items-start gap-3">
          <IconChip icon={Store} family="ops" size="lg" motion="lift" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <DocumentCode code={merchant.code} size="lg" />
              <StatusBadge label={archived ? 'Archived' : 'Active'} variant={archived ? 'danger' : 'success'} />
            </div>
            <p className="mt-1 text-[12px] text-[var(--color-text-muted)]">Created {formatDate(merchant.createdAt)}</p>
            <h1 className="mt-2 text-[20px] font-bold text-[var(--color-text-primary)]">{merchant.name}</h1>
            <p className="mt-1 text-[13px] text-[var(--color-text-secondary)]">
              {merchantTypeLabel(merchant.merchantType)}
              {merchant.phone ? ` · ${merchant.phone}` : ''}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[12px] text-[var(--color-text-muted)]">Balance</p>
            <p className="text-[20px] font-bold tabular-nums">{formatMoney(balance?.balance ?? '0', currencyCode)}</p>
          </div>
        </div>
        {merchant.address || merchant.notes ? (
          <p className="mt-4 text-[13px] text-[var(--color-text-secondary)]">
            {[merchant.address, merchant.notes].filter(Boolean).join(' · ')}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {canFinanceWrite && merchantAccount ? (
            <>
              <Button variant="secondary" size="sm" onClick={() => setChargeOpen(true)}>
                Add Charge
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setPaymentOpen(true)}>
                Pay Merchant
              </Button>
            </>
          ) : null}
          {accountId ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={exportLoading}
              onClick={() => runExport(() => exportsApi.accountLedger(accountId), 'Statement downloaded.')}
            >
              Export statement
            </Button>
          ) : null}
        </div>
      </DetailCard>

      {id ? <MerchantRefundClaims merchantId={id} /> : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <DetailCard>
          <SectionHeading label="Recent shipments" accent="transport" />
          {shipments.length === 0 ? (
            <p className="mt-3 text-[13px] text-[var(--color-text-muted)]">No shipments linked yet.</p>
          ) : (
            <ul className="mt-3 flex flex-col gap-2">
              {shipments.map((s) => (
                <li key={s.id}>
                  <Link to={`/shipments/${s.id}`} className="text-[13px] font-semibold text-[var(--color-brand-link)] hover:underline">
                    {s.shipmentNumber}
                  </Link>
                  <span className="text-[13px] text-[var(--color-text-muted)]"> · <CustomerText customer={s.customer} /></span>
                </li>
              ))}
            </ul>
          )}
        </DetailCard>
        <DetailCard>
          <SectionHeading label="Recent receivings" accent="ops" />
          {receivings.length === 0 ? (
            <p className="mt-3 text-[13px] text-[var(--color-text-muted)]">No receivings linked yet.</p>
          ) : (
            <ul className="mt-3 flex flex-col gap-2">
              {receivings.map((r) => (
                <li key={r.id} className="text-[13px]">
                  <Link to={`/turkey-receiving?receiving=${r.id}`} className="font-semibold text-[var(--color-brand-link)] hover:underline">
                    {r.receivingNumber}
                  </Link>
                  <span className="text-[var(--color-text-muted)]"> · <CustomerText customer={r.customer} /></span>
                </li>
              ))}
            </ul>
          )}
        </DetailCard>
      </div>

      <DetailCard>
        <SectionHeading label="Payment history" accent="finance" />
        {ledgerEntries.length === 0 ? (
          <p className="mt-3 text-[13px] text-[var(--color-text-muted)]">No payments or charges yet.</p>
        ) : (
          <ul className="mt-3 flex max-h-64 flex-col gap-2 overflow-y-auto">
            {ledgerEntries.map((entry) => (
              <li key={entry.id} className="flex justify-between rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2 text-[12px]">
                <span>{entry.description}</span>
                <span className="tabular-nums">{formatDate(entry.occurredAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </DetailCard>

      <RecordPaymentModal
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        account={merchantAccount}
        submitting={recordPayment.isPending}
        onSubmit={async (data) => {
          if (!merchantAccount) return
          try {
            await recordPayment.mutateAsync({
              accountId: merchantAccount.id,
              amount: data.amount,
              paymentMethod: data.method,
              notes: data.notes || undefined,
              cashboxAccountId: data.cashboxAccountId,
            })
            showToast('Payment to merchant saved.', 'success')
            setPaymentOpen(false)
          } catch (error) {
            showToast(apiErrorMessage(error, 'Could not save the payment.'), 'error')
            throw error
          }
        }}
      />
      <AddChargeModal
        open={chargeOpen}
        onClose={() => setChargeOpen(false)}
        account={merchantAccount}
        submitting={recordCharge.isPending}
        onSubmit={async (data) => {
          if (!merchantAccount) return
          try {
            await recordCharge.mutateAsync({
              accountId: merchantAccount.id,
              amount: data.amount,
              description: data.description,
              notes: data.notes || undefined,
            })
            showToast('Charge added.', 'success')
            setChargeOpen(false)
          } catch (error) {
            showToast(apiErrorMessage(error, 'Could not add the charge.'), 'error')
            throw error
          }
        }}
      />

      <EditMerchantDrawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        merchant={merchant}
        submitting={updateMerchant.isPending}
        onSubmit={async (payload) => {
          try {
            await updateMerchant.mutateAsync(payload)
            showToast('Merchant updated.', 'success')
            setEditOpen(false)
          } catch (error) {
            showToast(apiErrorMessage(error, 'Update failed.'), 'error')
          }
        }}
      />

      <Modal
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title="Archive merchant?"
        description="Archived merchants are hidden from normal selectors. Financial history is preserved."
        footer={
          <>
            <Button variant="secondary" onClick={() => setArchiveOpen(false)}>Cancel</Button>
            <Button
              loading={updateMerchant.isPending}
              onClick={async () => {
                try {
                  await updateMerchant.mutateAsync({ status: 'INACTIVE' })
                  showToast('Merchant archived.', 'success')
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
        <span className="sr-only">Confirm</span>
      </Modal>

      <Modal
        open={restoreOpen}
        onClose={() => setRestoreOpen(false)}
        title="Restore merchant?"
        description={`${merchant.name} will appear in active selectors again.`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRestoreOpen(false)}>Cancel</Button>
            <Button
              loading={updateMerchant.isPending}
              onClick={async () => {
                try {
                  await updateMerchant.mutateAsync({ status: 'ACTIVE' })
                  showToast('Merchant restored.', 'success')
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
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={deleteBlockers.length ? 'Cannot delete merchant' : 'Delete merchant?'}
        description={
          deleteBlockers.length
            ? `This merchant has ${deleteBlockers.join(', ')}. Archive instead.`
            : 'Permanent delete only when there is no shipment or payment history.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>Cancel</Button>
            {deleteBlockers.length ? (
              <Button onClick={() => { setDeleteOpen(false); setArchiveOpen(true) }}>Archive instead</Button>
            ) : (
              <Button
                loading={deleteMerchant.isPending}
                onClick={async () => {
                  try {
                    await deleteMerchant.mutateAsync(id!)
                    showToast('Merchant deleted.', 'success')
                    navigate('/merchants')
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
        <span className="sr-only">Confirm</span>
      </Modal>
    </div>
  )
}
