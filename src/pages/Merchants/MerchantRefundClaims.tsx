import { CustomerText } from '../../components/shared/CustomerText'
import { useQuery } from '@tanstack/react-query'
import { goodsReturnsApi } from '../../api/goodsReturns'
import { useAuth } from '../../app/providers/AuthProvider'
import { SectionHeading } from '../../components/ui/Card'
import { DetailCard } from '../../components/forms/SelectedEntityPreview'
import { EntityLink } from '../../components/shared/EntityLink'
import { formatDate, formatMoney } from '../../lib/formatters'

const OLD_DAYS = 30

/**
 * Open goods-refund claims on this merchant (owner decision M1): a memo next to what we owe the merchant — not a ledger
 * balance. Nothing is credited to the customer until the merchant actually refunds. Claims older than 30 days are
 * highlighted for follow-up (M2).
 */
export function MerchantRefundClaims({ merchantId }: { merchantId: string }) {
  const { can } = useAuth()
  const q = useQuery({ queryKey: ['goods-returns', 'merchant', merchantId], queryFn: () => goodsReturnsApi.listForMerchant(merchantId), enabled: can('customers:read') })
  const rows = q.data?.data ?? []
  if (rows.length === 0) return null
  const byCurrency = new Map<string, number>()
  for (const r of rows) byCurrency.set(r.currencyCode, (byCurrency.get(r.currencyCode) ?? 0) + Number(r.outstandingGoods))
  return (
    <DetailCard>
      <SectionHeading label="Open refund claims (memo, not yet settled)" accent="finance" />
      <p className="mt-2 text-[13px] text-[var(--color-text-secondary)]">
        The merchant still has to refund {[...byCurrency].map(([c, v]) => formatMoney(v.toFixed(2), c)).join(' · ')} for returned goods. This is not part of what we owe the merchant until a refund is recorded.
      </p>
      <ul className="mt-3 flex flex-col gap-1.5 text-[12.5px]">
        {rows.map((r) => {
          const old = Date.now() - new Date(r.createdAt).getTime() > OLD_DAYS * 86400000
          return (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2">
              <span>
                {r.returnNumber} · <EntityLink kind="receiving" id={r.receivingId}>{r.receivingNumber}</EntityLink> · <EntityLink kind="customer" id={r.customer.id}><CustomerText customer={r.customer} /></EntityLink> · since {formatDate(r.createdAt)}
                {old ? <span className="ml-2 rounded-full bg-[var(--color-warning-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-warning-text)]">Over {OLD_DAYS} days</span> : null}
              </span>
              <span className="tabular-nums font-semibold">{formatMoney(r.outstandingGoods, r.currencyCode)}</span>
            </li>
          )
        })}
      </ul>
    </DetailCard>
  )
}
