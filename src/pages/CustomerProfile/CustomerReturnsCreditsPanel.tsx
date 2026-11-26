import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { creditNotesApi } from '../../api/creditNotes'
import { customersApi } from '../../api/customers'
import { goodsReturnsApi, type ApiGoodsReturn } from '../../api/goodsReturns'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'
import { Card, CardHeader } from '../../components/ui/Card'
import { EmptyState } from '../../components/ui/EmptyState'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { queryKeys } from '../../hooks/queries/keys'
import { formatDateTime, formatMoney } from '../../lib/formatters'
import { FileMinus2, PackageX } from 'lucide-react'

const REFUND_LABEL: Record<ApiGoodsReturn['refundStatus'], { label: string; variant: 'neutral' | 'info' | 'warning' | 'success' | 'danger' }> = {
  NOT_APPLICABLE: { label: 'No company money', variant: 'neutral' },
  PENDING_APPROVAL: { label: 'Waiting for approval', variant: 'warning' },
  REJECTED: { label: 'Refund rejected', variant: 'neutral' },
  APPROVED: { label: 'Approved — merchant to refund', variant: 'info' },
  PARTLY_SETTLED: { label: 'Partly refunded', variant: 'info' },
  SETTLED: { label: 'Refunded', variant: 'success' },
  CLOSED_COMPANY_ABSORBED: { label: 'Closed — company absorbed', variant: 'neutral' },
  CLOSED_CUSTOMER_BEARS: { label: 'Closed — customer bears', variant: 'neutral' },
}
const PHYSICAL: Record<ApiGoodsReturn['physicalStatus'], string> = {
  REQUESTED: 'Requested', SENT_BACK: 'Sent back', RECEIVED_BY_MERCHANT: 'At the merchant', REJECTED_BY_MERCHANT: 'Refused by merchant', CANCELLED: 'Cancelled',
}

/**
 * Customer 360 — every credit note and goods return of this customer in one place. Goods returns open the receiving
 * drawer in place (all return and refund actions live there); credit notes are issued on their shipment.
 */
export function CustomerReturnsCreditsPanel({ customerId, onOpenReceiving }: { customerId: string; onOpenReceiving: (receivingId: string) => void }) {
  const { can, canViewFinancialSensitive } = useAuth()
  const notes = useQuery({ queryKey: queryKeys.customers.creditNotes(customerId), queryFn: ({ signal }) => customersApi.creditNotes(customerId, signal) })
  const returns = useQuery({ queryKey: queryKeys.customers.goodsReturns(customerId), queryFn: () => goodsReturnsApi.listForCustomer(customerId) })

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
      <Card accent="finance" className="overflow-hidden">
        <CardHeader bordered title="Goods returns and refunds" subtitle="Goods sent back to the merchant and the money side" icon={PackageX} accent="finance" />
        <div className="p-3">
          {returns.isLoading ? <TableSkeleton rows={3} /> : returns.isError ? (
            <p role="alert" className="text-[13px] text-[var(--color-danger-text)]">Goods returns could not be loaded. Try again.</p>
          ) : (returns.data?.data.length ?? 0) === 0 ? (
            <EmptyState accent="finance" icon={PackageX} title="No goods returned" message="Returns are recorded from the receiving (Goods received tab)." />
          ) : (
            <ul className="flex flex-col gap-2">
              {returns.data!.data.map((g) => {
                const st = REFUND_LABEL[g.refundStatus]
                return (
                  <li key={g.id} className="rounded-[var(--radius-md)] border border-[var(--color-border)] p-2.5 text-[12.5px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{g.returnNumber} · {g.receivingNumber} · {g.merchant.name}</span>
                      <StatusBadge label={st.label} variant={st.variant} />
                    </div>
                    <p className="mt-1 text-[var(--color-text-secondary)]">
                      {PHYSICAL[g.physicalStatus]} · returned {formatMoney(g.returnedValue, g.currencyCode)} of {formatMoney(g.goodsValue, g.currencyCode)} · {g.reason}
                    </p>
                    {canViewFinancialSensitive && g.refundGoods ? (
                      <p className="tabular-nums">
                        Refund {formatMoney(g.refundGoods, g.currencyCode)} · refunded {formatMoney(g.settledGoods, g.currencyCode)}
                        {Number(g.outstandingGoods) > 0 ? ` · still owed by the merchant ${formatMoney(g.outstandingGoods, g.currencyCode)}` : ''}
                      </p>
                    ) : null}
                    {can('receiving:read') ? (
                      <div className="mt-2"><Button size="sm" variant="secondary" onClick={() => onOpenReceiving(g.receivingId)}>Open return</Button></div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </Card>

      <Card accent="finance" className="overflow-hidden">
        <CardHeader bordered title="Credit notes (shipping)" subtitle="Issued on the shipment; each is its own document" icon={FileMinus2} accent="finance" />
        <div className="p-3">
          {notes.isLoading ? <TableSkeleton rows={3} /> : notes.isError ? (
            <p role="alert" className="text-[13px] text-[var(--color-danger-text)]">Credit notes could not be loaded. Try again.</p>
          ) : (notes.data?.data.length ?? 0) === 0 ? (
            <EmptyState accent="finance" icon={FileMinus2} title="No credit notes" message="Credit notes are issued on a cancelled or returned shipment." />
          ) : (
            <ul className="flex flex-col gap-2">
              {notes.data!.data.map((n) => (
                <li key={n.id} className="rounded-[var(--radius-md)] border border-[var(--color-border)] p-2.5 text-[12.5px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{n.number} · {formatMoney(n.amount, n.currencyCode)}{n.reversed ? ' · reversed' : ''}</span>
                    <span className="flex gap-2">
                      <Button size="sm" variant="secondary" onClick={() => void creditNotesApi.downloadPdf(n.id, n.number)}>PDF</Button>
                    </span>
                  </div>
                  <p className="mt-1 text-[var(--color-text-secondary)]">
                    {n.shipmentNumber ? (
                      can('shipments:read') ? <Link to={`/shipments/${n.shipmentId}`} className="text-[var(--color-brand-link)] hover:underline">{n.shipmentNumber}</Link> : n.shipmentNumber
                    ) : null}
                    {' · '}{n.reason} · {n.invoiceNumber ? `invoice ${n.invoiceNumber}` : 'not invoiced yet'} · {formatDateTime(n.issuedAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </div>
  )
}
