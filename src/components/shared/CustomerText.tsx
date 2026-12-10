/** A customer's name and code on screen. The code never breaks over two lines, and an Arabic name keeps its own direction. */
export function CustomerText({ customer, fallback = '—' }: { customer: { name: string; code?: string | null } | null | undefined; fallback?: string }) {
  if (!customer) return <>{fallback}</>
  return <><bdi>{customer.name}</bdi>{customer.code ? <> <span className="whitespace-nowrap">({customer.code})</span></> : null}</>
}
