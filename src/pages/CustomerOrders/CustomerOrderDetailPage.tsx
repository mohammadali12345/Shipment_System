import {
  ArrowLeft,
  CalendarDays,
  ClipboardList,
  MessageCircle,
  Package,
  Plus,
  Store,
  User,
  Wallet,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { Button } from '../../components/ui/Button'
import { DataTable } from '../../components/ui/DataTable'
import { PageSkeleton } from '../../components/ui/Skeleton'
import { useApp } from '../../app/providers/AppProvider'
import {
  useConfirmCustomerOrderWhatsapp,
  useConfirmMerchantOrderWhatsapp,
  useCustomerOrder,
  useRecordOrderDeposit,
} from '../../hooks/queries/useCustomerOrders'
import { formatDate, formatDateTime } from '../../lib/formatters'
import { CustomerOrderStatusBadge, MerchantOrderStatusBadge } from './CustomerOrderStatusBadge'
import { NewMerchantOrderDrawer } from './NewMerchantOrderDrawer'
import { useAuth } from '../../app/providers/AuthProvider'

export function CustomerOrderDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { can } = useAuth()
  const { showToast } = useApp()
  const canWrite = can('orders:write')
  const [addMerchantOpen, setAddMerchantOpen] = useState(false)
  const [depositAmount, setDepositAmount] = useState('')
  const [depositNotes, setDepositNotes] = useState('')

  const confirmWhatsapp = useConfirmCustomerOrderWhatsapp(id ?? '')
  const confirmMerchantWhatsapp = useConfirmMerchantOrderWhatsapp(id ?? '')
  const recordDeposit = useRecordOrderDeposit(id ?? '')

  const orderQuery = useCustomerOrder(id)
  const order = orderQuery.data

  if (orderQuery.isLoading) return <PageSkeleton />

  if (!order) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-[var(--color-text-muted)]">
        <ClipboardList className="w-10 h-10 opacity-30" />
        <p>Order not found.</p>
        <Button variant="ghost" size="sm" onClick={() => navigate('/customer-orders')}>
          Back to orders
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Back link */}
      <div>
        <Link
          to="/customer-orders"
          className="inline-flex items-center gap-1.5 text-sm text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Customer Orders
        </Link>
      </div>

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <span className="font-mono text-sm font-semibold text-[var(--color-text-muted)]">{order.orderNumber}</span>
            <CustomerOrderStatusBadge status={order.status} />
          </div>
          <h1 className="mt-1 text-xl font-bold text-[var(--color-text)] leading-snug">{order.description}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-[var(--color-text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <User className="w-3.5 h-3.5" />
              <Link to={`/customers/${order.customerId}`} className="hover:underline">{order.customer.name}</Link>
            </span>
            {order.expectedCompletionDate && (
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="w-3.5 h-3.5" />
                Deadline: {formatDate(order.expectedCompletionDate)}
              </span>
            )}
            {order.estimatedGoodsValue && (
              <span className="inline-flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5" />
                Est. value: {order.estimatedGoodsValue} {order.goodsCurrency?.code ?? ''}
              </span>
            )}
          </div>
        </div>
        {canWrite && (
          <div className="shrink-0">
            <Button
              size="sm"
              variant="ghost"
              icon={<MessageCircle className="size-3.5" />}
              disabled={confirmWhatsapp.isPending}
              onClick={async () => {
                try {
                  await confirmWhatsapp.mutateAsync()
                  showToast('WhatsApp confirmation recorded.', 'success')
                } catch (err) {
                  showToast(apiErrorMessage(err, 'Failed to record WhatsApp confirmation.'), 'error')
                }
              }}
            >
              {order.whatsappNotifiedAt
                ? `WhatsApp ✓ ${formatDateTime(order.whatsappNotifiedAt)}`
                : 'Mark WhatsApp Sent'}
            </Button>
          </div>
        )}
      </div>

      {/* Notes */}
      {order.notes && (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3">
          <p className="text-sm text-[var(--color-text-muted)]">{order.notes}</p>
        </div>
      )}

      {/* Deposit panel */}
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-4">
        <h2 className="mb-3 text-base font-semibold text-[var(--color-text)] flex items-center gap-2">
          <Wallet className="w-4 h-4 text-[var(--color-text-muted)]" />
          Deposit Collected
        </h2>
        <p className="text-2xl font-bold text-[var(--color-text)] tabular-nums">
          ${Number(order.depositCollected).toFixed(2)}
        </p>
        {canWrite && (
          <form
            className="mt-3 flex flex-wrap items-end gap-2"
            onSubmit={async (e) => {
              e.preventDefault()
              if (!depositAmount || Number(depositAmount) <= 0) return
              try {
                await recordDeposit.mutateAsync({ amount: depositAmount, notes: depositNotes || undefined })
                showToast('Deposit recorded.', 'success')
                setDepositAmount('')
                setDepositNotes('')
              } catch (err) {
                showToast(apiErrorMessage(err, 'Failed to record deposit.'), 'error')
              }
            }}
          >
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-[var(--color-text-muted)]">Amount ($)</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                placeholder="0.00"
                className="h-8 w-28 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-input-bg)] px-2 text-[13px] text-[var(--color-text)] placeholder:text-[var(--color-text-muted)]"
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1 flex-1 min-w-[120px]">
              <label className="text-xs font-medium text-[var(--color-text-muted)]">Notes (optional)</label>
              <input
                type="text"
                placeholder="e.g. Cash payment"
                className="h-8 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-input-bg)] px-2 text-[13px] text-[var(--color-text)] placeholder:text-[var(--color-text-muted)]"
                value={depositNotes}
                onChange={(e) => setDepositNotes(e.target.value)}
              />
            </div>
            <Button type="submit" size="sm" disabled={recordDeposit.isPending || !depositAmount}>
              {recordDeposit.isPending ? 'Saving…' : 'Add Deposit'}
            </Button>
          </form>
        )}
      </div>

      {/* Merchant Orders section */}
      <div className="ui-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-surface-header)] px-4 py-3">
          <h2 className="text-base font-semibold text-[var(--color-text)] flex items-center gap-2">
            <Store className="w-4 h-4 text-[var(--color-text-muted)]" />
            Merchant Orders
            <span className="text-xs font-normal text-[var(--color-text-muted)]">
              ({order.merchantOrders.length})
            </span>
          </h2>
          {canWrite && (
            <Button
              size="sm"
              variant="ghost"
              icon={<Plus className="size-3.5" />}
              onClick={() => setAddMerchantOpen(true)}
            >
              Add Merchant
            </Button>
          )}
        </div>

        {order.merchantOrders.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-8 text-[var(--color-text-muted)]">
            <Store className="w-7 h-7 opacity-30" />
            <p className="text-sm">No merchant orders yet.</p>
            {canWrite && (
              <Button
                size="sm"
                variant="ghost"
                icon={<Plus className="size-3.5" />}
                onClick={() => setAddMerchantOpen(true)}
              >
                Add first merchant
              </Button>
            )}
          </div>
        ) : (
          <DataTable>
            <table className="ui-table w-full min-w-[700px] text-left text-[13px]">
              <thead>
                <tr>
                  <th>Order #</th>
                  <th>Merchant</th>
                  <th>Expected Arrival</th>
                  <th>Actual Arrival</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {order.merchantOrders.map((mo) => (
                  <tr key={mo.id}>
                    <td>
                      <span className="font-mono text-xs font-semibold text-[var(--color-text-muted)]">
                        {mo.merchantOrderNumber}
                      </span>
                    </td>
                    <td>
                      <span className="text-sm font-medium text-[var(--color-text)]">{mo.merchant.name}</span>
                    </td>
                    <td>
                      <span className="text-sm text-[var(--color-text-muted)]">
                        {mo.expectedArrivalDate ? formatDate(mo.expectedArrivalDate) : '—'}
                      </span>
                    </td>
                    <td>
                      <span className="text-sm text-[var(--color-text-muted)]">
                        {mo.actualArrivalDate ? formatDate(mo.actualArrivalDate) : '—'}
                      </span>
                    </td>
                    <td>
                      <MerchantOrderStatusBadge status={mo.status} />
                    </td>
                    <td>
                      {canWrite ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors disabled:opacity-50"
                          disabled={confirmMerchantWhatsapp.isPending}
                          onClick={async () => {
                            try {
                              await confirmMerchantWhatsapp.mutateAsync(mo.id)
                              showToast('Merchant WhatsApp confirmation recorded.', 'success')
                            } catch (err) {
                              showToast(apiErrorMessage(err, 'Failed.'), 'error')
                            }
                          }}
                        >
                          <MessageCircle className="w-3 h-3" />
                          {mo.whatsappNotifiedAt
                            ? `Notified ${formatDate(mo.whatsappNotifiedAt)}`
                            : 'Mark WhatsApp'}
                        </button>
                      ) : mo.whatsappNotifiedAt ? (
                        <span className="text-[11px] text-[var(--color-text-muted)]">
                          Notified {formatDate(mo.whatsappNotifiedAt)}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTable>
        )}
      </div>

      <NewMerchantOrderDrawer
        open={addMerchantOpen}
        onClose={() => setAddMerchantOpen(false)}
        customerOrderId={order.id}
        onSuccess={() => setAddMerchantOpen(false)}
      />
    </div>
  )
}
