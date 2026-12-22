/** Rows of the same customer together, in the order the customers first appear. */
export function byCustomer<T extends { customer: { id: string } }>(rows: T[]): Array<{ customer: T['customer']; rows: T[] }> {
  const out = new Map<string, { customer: T['customer']; rows: T[] }>()
  for (const r of rows) {
    const group = out.get(r.customer.id)
    if (group) group.rows.push(r)
    else out.set(r.customer.id, { customer: r.customer, rows: [r] })
  }
  return [...out.values()]
}

/** Total weight in kg, added in grams so it is exact. */
export function totalWeight(weights: Array<string | null | undefined>): string {
  return (weights.reduce((t, w) => t + Math.round(Number(w ?? 0) * 1000), 0) / 1000).toFixed(3)
}

/** Total per currency, added in cents so it is exact. Currencies are never mixed; zero totals are left out. */
export function totalMoney(rows: Array<{ amount: string; currency: string }>): Array<{ currency: string; amount: string }> {
  const cents = new Map<string, number>()
  for (const r of rows) cents.set(r.currency, (cents.get(r.currency) ?? 0) + Math.round(Number(r.amount) * 100))
  return [...cents].filter(([, c]) => c !== 0).map(([currency, c]) => ({ currency, amount: (c / 100).toFixed(2) }))
}
