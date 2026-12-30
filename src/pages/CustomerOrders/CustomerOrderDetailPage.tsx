import { CustomerText } from '../../components/shared/CustomerText'
import { customerLabel } from '../../lib/customerLabel'
import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  FileText,
  MessageCircle,
  Package,
  Plus,
  Store,
  Trash2,
  User,
  Wallet,
} from 'lucide-react'
import { Fragment, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { apiErrorMessage, newClientMutationId } from '../../api/client'
import { CashboxSelect } from '../../components/finance/CashboxSelect'
import { paymentStatusLabel, type ApiReceivingFinancial } from '../../api/customerOrders'
import { OrderDepositsList } from '../../components/orders/OrderDepositsList'
import { Button } from '../../components/ui/Button'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { DataTable } from '../../components/ui/DataTable'
import { PageSkeleton } from '../../components/ui/Skeleton'
import { useApp } from '../../app/providers/AppProvider'
import {
  useConfirmCustomerOrderWhatsapp,
  useConfirmMerchantOrderWhatsapp,
  useCustomerOrder,
  useDeleteCustomerOrder,
  useIssueOrderInvoice,
  useRecordOrderDeposit,
} from '../../hooks/queries/useCustomerOrders'
import { formatDate, formatDateTime } from '../../lib/formatters'
import { CustomerOrderStatusBadge, MerchantOrderStatusBadge } from './CustomerOrderStatusBadge'
import { NewMerchantOrderDrawer } from './NewMerchantOrderDrawer'
import { useAuth } from '../../app/providers/AuthProvider'

function fmt(val: string | null | undefined, decimals = 2): string {
  if (val == null) return '—'
  const n = Number(val)
  if (Number.isNaN(n)) return '—'
  return n.toFixed(decimals)
}

function ReceivingRow({ rx }: { rx: ApiReceivingFinancial }) {
  const isFunded = rx.goodsResponsibility === 'COMPANY_ADVANCES'
  const isPosted = rx.goodsPostedAt != null
  const commission = rx.goodsCommissionAmount ? Number(rx.goodsCommissionAmount) : 0
  const shipping = rx.shipment ? Number(rx.shipment.finalShippingCharge) : null
  const currency = rx.goodsCurrency?.code ?? ''
  const shipCurrency = rx.shipment?.shippingCurrency?.code ?? ''

  return (
    <tr className="bg-[var(--color-surface-muted)] text-[12px]">
      <td className="pl-8 py-2">
        <span className="font-mono text-[11px] text-[var(--color-text-muted)]">{rx.receivingNumber}</span>
      </td>
      <td className="py-2 text-[var(--color-text-muted)]">{formatDate(rx.createdAt)}</td>
      <td className="py-2">
        {rx.noGoodsValue ? (
          <span className="text-[var(--color-text-muted)]">No goods value</span>
        ) : (
          <span className="tabular-nums">
            {fmt(rx.goodsInvoiceValue)} {currency}
          </span>
        )}
      </td>
      <td className="py-2">
        {isFunded ? (
          <div className="flex flex-col gap-0.5">
            <span className="tabular-nums font-medium text-[var(--color-text)]">
              {fmt(rx.goodsFundedAmount)} {currency}
            </span>
            {commission > 0 && (
              <span className="text-[var(--color-text-muted)]">
                +{fmt(rx.goodsCommissionAmount)} {currency} commission
              </span>
            )}
            {Number(rx.goodsTransferFeeAmount ?? 0) > 0 && (
              <span className="text-[var(--color-text-muted)]">
                +{fmt(rx.goodsTransferFeeAmount)} {currency} transfer fee
              </span>
            )}
            {!isPosted && (
              <span className="text-[10px] text-[var(--color-warning,#d97706)]">Not yet posted</span>
            )}
          </div>
        ) : rx.goodsResponsibility === 'CUSTOMER_DIRECT' ? (
          <span className="text-[var(--color-text-muted)] italic">Customer paid merchant</span>
        ) : (
          <span className="text-[var(--color-text-muted)]">—</span>
        )}
      </td>
      <td className="py-2">
        {shipping != null ? (
          <span className="tabular-nums">{shipping.toFixed(2)} {shipCurrency}</span>
        ) : (
          <span className="text-[var(--color-text-muted)]">—</span>
        )}
      </td>
      <td className="py-2">
        <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${
          rx.goodsPaymentStatus === 'PAID'
            ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
            : rx.goodsPaymentStatus === 'PARTIAL'
            ? 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300'
            : rx.goodsPaymentStatus === 'UNPAID'
            ? 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300'
            : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
        }`}>
          {rx.goodsPaymentStatus}
        </span>
      </td>
      <td />
    </tr>
  )
}

export function CustomerOrderDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { can } = useAuth()
  const { showToast } = useApp()
  const canWrite = can('orders:write')
  const [addMerchantOpen, setAddMerchantOpen] = useState(false)
  const [depositAmount, setDepositAmount] = useState('')
  const [depositNotes, setDepositNotes] = useState('')
  const [depositCashbox, setDepositCashbox] = useState('')
  const [depositFee, setDepositFee] = useState('')
  const [depositFeeBy, setDepositFeeBy] = useState<'' | 'CUSTOMER' | 'COMPANY'>('')
  // One key per deposit being entered: a double click or a retry after a network error records it once.
  const [depositKey, setDepositKey] = useState(() => newClientMutationId())
  const [expandedMOs, setExpandedMOs] = useState<Set<string>>(new Set())
  const [deleteOpen, setDeleteOpen] = useState(false)
  const deleteOrder = useDeleteCustomerOrder()

  const confirmWhatsapp = useConfirmCustomerOrderWhatsapp(id ?? '')
  const confirmMerchantWhatsapp = useConfirmMerchantOrderWhatsapp(id ?? '')
  const recordDeposit = useRecordOrderDeposit(id ?? '')
  const issueInvoice = useIssueOrderInvoice(id ?? '')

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

  // Posted ledger amounts only: an estimate or a shipping charge not yet posted is not a charge.
  const moneyLines = order.payment?.byCurrency ?? []
  const deposit = Number(order.depositCollected)
  const hasFinancials = moneyLines.length > 0
  const amt = (v: string) => (Number(v) > 0 ? Number(v).toFixed(2) : '—')

  function toggleMO(moId: string) {
    setExpandedMOs(prev => {
      const next = new Set(prev)
      if (next.has(moId)) next.delete(moId)
      else next.add(moId)
      return next
    })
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
            <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
              order.paymentStatus === 'PAID'
                ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
                : order.paymentStatus === 'PARTIAL'
                ? 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300'
                : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
            }`}>
              {paymentStatusLabel[order.paymentStatus] ?? order.paymentStatus}
            </span>
          </div>
          <h1 className="mt-1 text-xl font-bold text-[var(--color-text)] leading-snug">{order.description || `Order for ${customerLabel(order.customer)}`}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-[var(--color-text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <User className="w-3.5 h-3.5" />
              <Link to={`/customers/${order.customerId}`} className="hover:underline"><CustomerText customer={order.customer} /></Link>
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
          <Link
            to={`/customer-orders/${order.id}/workspace`}
            className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-semibold text-[var(--color-brand-link)] hover:underline"
          >
            Open the new Order Workspace (preview) <ExternalLink className="w-3.5 h-3.5" />
          </Link>
        </div>
        {canWrite && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              icon={<Trash2 className="size-3.5" />}
              disabled={deleteOrder.isPending}
              onClick={() => setDeleteOpen(true)}
              data-testid="delete-order"
            >
              Delete order
            </Button>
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

      <ConfirmModal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={`Delete order ${order.orderNumber}?`}
        description="The order and its merchant orders are removed. This is only possible while nothing has been received, shipped or paid on it; otherwise cancel the order instead."
        confirmLabel="Delete order"
        confirmVariant="danger"
        onConfirm={async () => {
          try {
            await deleteOrder.mutateAsync(order.id)
            showToast(`Order ${order.orderNumber} deleted.`, 'success')
            navigate('/customer-orders')
          } catch (err) {
            showToast(apiErrorMessage(err, 'The order could not be deleted.'), 'error')
          }
        }}
      />

      {(order.receivings?.length ?? 0) > 0 && (
        <div className="ui-card overflow-hidden" data-testid="order-direct-goods">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-surface-header)] px-4 py-3">
            <h2 className="text-base font-semibold text-[var(--color-text)] flex items-center gap-2">
              <Package className="w-4 h-4 text-[var(--color-text-muted)]" />
              Goods received for this order
              <span className="text-xs font-normal text-[var(--color-text-muted)]">({order.receivings!.length}, no merchant order)</span>
            </h2>
          </div>
          <DataTable>
            <table className="ui-table w-full min-w-[640px] text-left text-[13px]">
              <thead>
                <tr><th>Receiving</th><th>Merchant</th><th>Parcels</th><th>Weight</th><th>Received</th><th>Shipment</th></tr>
              </thead>
              <tbody>
                {order.receivings!.map((r) => (
                  <tr key={r.id}>
                    <td className="font-mono font-semibold">{r.receivingNumber}</td>
                    <td>{r.merchant.name}</td>
                    <td className="tabular-nums">{r.parcels} {r.parcels > 1 ? `(#${r.customerParcelSeq}–#${r.customerParcelSeq + r.parcels - 1})` : `(#${r.customerParcelSeq})`}</td>
                    <td className="tabular-nums">{r.weightKg ? `${r.weightKg} kg` : '—'}</td>
                    <td>{formatDate(r.receivedAt)}</td>
                    <td>{r.shipment ? <Link className="font-mono text-[var(--color-brand-link)] hover:underline" to={`/shipments/${r.shipment.id}`}>{r.shipment.shipmentNumber}</Link> : <span className="text-[var(--color-text-muted)]">Not shipped</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTable>
        </div>
      )}

      {/* Notes */}
      {order.notes && (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3">
          <p className="text-sm text-[var(--color-text-muted)]">{order.notes}</p>
        </div>
      )}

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
            <p className="text-sm">No merchant orders. None are needed: goods can be received for this order directly in Receiving Goods.</p>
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
            <table className="ui-table w-full min-w-[800px] text-left text-[13px]">
              <thead>
                <tr>
                  <th>Order #</th>
                  <th>Merchant</th>
                  <th>Est. Goods</th>
                  <th>Confirmed</th>
                  <th>Receivings</th>
                  <th>Arrival</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {order.merchantOrders.map((mo) => {
                  const expanded = expandedMOs.has(mo.id)
                  const cur = mo.goodsCurrency?.code ?? ''
                  return (
                    <Fragment key={mo.id}>
                      <tr
                        className={`is-clickable ${mo.receivings.length > 0 ? 'cursor-pointer' : ''}`}
                        onClick={() => mo.receivings.length > 0 && toggleMO(mo.id)}
                      >
                        <td>
                          <div className="flex items-center gap-1.5">
                            {mo.receivings.length > 0 ? (
                              expanded
                                ? <ChevronDown className="w-3.5 h-3.5 text-[var(--color-text-muted)]" />
                                : <ChevronRight className="w-3.5 h-3.5 text-[var(--color-text-muted)]" />
                            ) : (
                              <span className="w-3.5" />
                            )}
                            <span className="font-mono text-xs font-semibold text-[var(--color-text-muted)]">
                              {mo.merchantOrderNumber}
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className="text-sm font-medium text-[var(--color-text)]">{mo.merchant.name}</span>
                        </td>
                        <td>
                          <span className="text-sm tabular-nums text-[var(--color-text-muted)]">
                            {mo.estimatedGoodsValue ? `${fmt(mo.estimatedGoodsValue)} ${cur}` : '—'}
                          </span>
                        </td>
                        <td>
                          <span className="text-sm tabular-nums font-medium text-[var(--color-text)]">
                            {mo.confirmedGoodsValue ? `${fmt(mo.confirmedGoodsValue)} ${cur}` : '—'}
                          </span>
                        </td>
                        <td>
                          <span className={`text-sm ${mo.receivings.length > 0 ? 'text-[var(--color-brand)]' : 'text-[var(--color-text-muted)]'}`}>
                            {mo.receivings.length === 0 ? '—' : `${mo.receivings.length} receiving${mo.receivings.length !== 1 ? 's' : ''}`}
                          </span>
                        </td>
                        <td>
                          <span className="text-sm text-[var(--color-text-muted)]">
                            {mo.actualArrivalDate
                              ? formatDate(mo.actualArrivalDate)
                              : mo.expectedArrivalDate
                              ? `Exp. ${formatDate(mo.expectedArrivalDate)}`
                              : '—'}
                          </span>
                        </td>
                        <td>
                          <MerchantOrderStatusBadge status={mo.status} />
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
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

                      {/* Receiving sub-rows */}
                      {expanded && mo.receivings.map((rx) => (
                        <ReceivingRow key={rx.id} rx={rx} />
                      ))}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </DataTable>
        )}
      </div>

      {/* Financial Summary */}
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
        <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-header)] px-4 py-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-[var(--color-text)] flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[var(--color-text-muted)]" />
            Financial Summary — This Order
          </h2>
          <div className="flex items-center gap-3">
            {/* P0-7: the API needs invoices:write, not orders:write (Turkey staff saw a button that was refused). */}
            {can('invoices:write') && (
              <Button
                size="sm"
                variant="ghost"
                icon={<FileText className="size-3.5" />}
                disabled={issueInvoice.isPending}
                onClick={async () => {
                  try {
                    const inv = await issueInvoice.mutateAsync()
                    showToast(`Invoice ${inv.invoiceNumber} created.`, 'success')
                  } catch (err) {
                    showToast(apiErrorMessage(err, 'Failed to create invoice.'), 'error')
                  }
                }}
              >
                {issueInvoice.isPending ? 'Creating…' : 'Create Invoice'}
              </Button>
            )}
            <Link
              to={`/customers/${order.customerId}`}
              className="inline-flex items-center gap-1 text-xs text-[var(--color-brand)] hover:underline"
            >
              Full account balance
              <ExternalLink className="w-3 h-3" />
            </Link>
          </div>
        </div>

        <div className="px-4 py-4 space-y-4">
          {!hasFinancials && (
            <p className="text-sm text-[var(--color-text-muted)]">Nothing charged or paid on this order yet. Estimates are not charges.</p>
          )}

          {hasFinancials && (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--color-border)]">
                    <th className="text-left pb-2 text-[11px] uppercase tracking-wide text-[var(--color-text-muted)] font-semibold">Currency</th>
                    <th className="text-right pb-2 text-[11px] uppercase tracking-wide text-[var(--color-text-muted)] font-semibold">Goods Financed</th>
                    <th className="text-right pb-2 text-[11px] uppercase tracking-wide text-[var(--color-text-muted)] font-semibold">Commission</th>
                    <th className="text-right pb-2 text-[11px] uppercase tracking-wide text-[var(--color-text-muted)] font-semibold">Transfer fee</th>
                    <th className="text-right pb-2 text-[11px] uppercase tracking-wide text-[var(--color-text-muted)] font-semibold">Shipping</th>
                    <th className="text-right pb-2 text-[11px] uppercase tracking-wide text-[var(--color-text-muted)] font-semibold">Total Charged</th>
                    <th className="text-right pb-2 text-[11px] uppercase tracking-wide text-[var(--color-text-muted)] font-semibold">Paid</th>
                    <th className="text-right pb-2 text-[11px] uppercase tracking-wide text-[var(--color-text-muted)] font-semibold">Remaining</th>
                  </tr>
                </thead>
                <tbody>
                  {moneyLines.map((line) => (
                    <tr key={line.currencyId} className="border-b border-[var(--color-border)] last:border-0">
                      <td className="py-2 font-mono font-semibold text-[var(--color-text)]">{line.code}</td>
                      <td className="py-2 text-right tabular-nums">{amt(line.goods)}</td>
                      <td className="py-2 text-right tabular-nums">{amt(line.commission)}</td>
                      <td className="py-2 text-right tabular-nums">{amt(line.transferFee ?? '0')}</td>
                      <td className="py-2 text-right tabular-nums">{amt(line.shipping)}</td>
                      <td className="py-2 text-right tabular-nums font-semibold text-[var(--color-text)]">{amt(line.charged)}</td>
                      <td className="py-2 text-right tabular-nums">{amt(line.paid)}</td>
                      <td className="py-2 text-right tabular-nums font-semibold text-[var(--color-text)]">{Number(line.remaining) > 0 ? Number(line.remaining).toFixed(2) : '0.00'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Deposit */}
          <div className="border-t border-[var(--color-border)] pt-3 flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs text-[var(--color-text-muted)] mb-1">Order Deposit Collected</p>
              <p className="text-2xl font-bold tabular-nums text-[var(--color-text)]">
                ${deposit.toFixed(2)}
              </p>
              <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                Deposits + advances recorded on this order
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-[var(--color-text-muted)] mb-1">Account Balance</p>
              <Link
                to={`/customers/${order.customerId}`}
                className="inline-flex items-center gap-1 text-sm font-medium text-[var(--color-brand)] hover:underline"
              >
                See on Customer Profile
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
              <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                Includes all orders, payments, collections
              </p>
            </div>
          </div>

          <OrderDepositsList orderId={order.id} />

          {/* Deposit form */}
          {canWrite && (
            <form
              className="flex flex-wrap items-end gap-2 pt-2 border-t border-[var(--color-border)]"
              onSubmit={async (e) => {
                e.preventDefault()
                if (!depositAmount || Number(depositAmount) <= 0) return
                if (!depositCashbox) {
                  showToast('Select the cashbox the deposit was paid into.', 'error')
                  return
                }
                try {
                  if (Number(depositFee) > 0 && !depositFeeBy) {
                    showToast('Choose who bore the transfer fee.', 'error')
                    return
                  }
                  await recordDeposit.mutateAsync({ amount: depositAmount, notes: depositNotes || undefined, cashboxAccountId: depositCashbox, clientMutationId: depositKey, ...(Number(depositFee) > 0 ? { transferFee: Number(depositFee).toFixed(2), feeBorneBy: depositFeeBy as 'CUSTOMER' | 'COMPANY' } : {}) })
                  showToast('Deposit recorded and added to the customer statement.', 'success')
                  setDepositAmount('')
                  setDepositNotes('')
                  setDepositFee('')
                  setDepositFeeBy('')
                  setDepositKey(newClientMutationId())
                } catch (err) {
                  showToast(apiErrorMessage(err, 'Failed to record deposit.'), 'error')
                }
              }}
            >
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[var(--color-text-muted)]">Add Deposit ($)</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="0.00"
                  className="h-8 w-28 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-input-bg)] px-2 text-[13px] text-[var(--color-text)] placeholder:text-[var(--color-text-muted)]"
                  value={depositAmount}
                  onChange={(e) => { setDepositAmount(e.target.value); setDepositKey(newClientMutationId()) }}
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
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[var(--color-text-muted)]">Transfer fee (if any)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  aria-label="Transfer fee"
                  className="h-8 w-24 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-input-bg)] px-2 text-[13px] text-[var(--color-text)]"
                  value={depositFee}
                  onChange={(e) => { setDepositFee(e.target.value); setDepositKey(newClientMutationId()) }}
                />
              </div>
              {Number(depositFee) > 0 ? (
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-[var(--color-text-muted)]">Fee borne by</label>
                  <select aria-label="Fee borne by" className="h-8 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-input-bg)] px-2 text-[13px]" value={depositFeeBy} onChange={(e) => setDepositFeeBy(e.target.value as '' | 'CUSTOMER' | 'COMPANY')}>
                    <option value="">Choose…</option>
                    <option value="CUSTOMER">Customer (charged)</option>
                    <option value="COMPANY">Company (expense)</option>
                  </select>
                </div>
              ) : null}
              <div className="min-w-[180px]">
                <CashboxSelect
                  label="Paid into"
                  purpose="CUSTOMER_PAYS"
                  currencyId={order.goodsCurrencyId ?? undefined}
                  value={depositCashbox}
                  onChange={setDepositCashbox}
                  required
                />
              </div>
              <Button type="submit" size="sm" disabled={recordDeposit.isPending || !depositAmount || !depositCashbox}>
                {recordDeposit.isPending ? 'Saving…' : 'Add Deposit'}
              </Button>
            </form>
          )}
        </div>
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
