import { formatMoney } from './formatters'

export function MultiCurrencyValue({
  items,
  highlightPositive,
}: {
  items: Array<{ code: string; amount: string }>
  highlightPositive?: boolean
}) {
  if (items.length === 0) return <>—</>
  return (
    <span className="flex flex-col gap-0.5">
      {items.map((item) => (
        <span
          key={item.code}
          className={highlightPositive && Number(item.amount) > 0 ? 'text-[var(--color-warning)]' : undefined}
        >
          {formatMoney(item.amount, item.code)}
        </span>
      ))}
    </span>
  )
}

export function formatMultiCurrency(items: Array<{ code: string; amount: string }>): string {
  if (items.length === 0) return '—'
  return items.map((item) => formatMoney(item.amount, item.code)).join(' · ')
}
