/** How a customer is written everywhere: the name and the code, e.g. "Ahmad Store (C-042)". */
export function customerLabel(customer: { name: string; code?: string | null } | null | undefined, fallback = '—'): string {
  if (!customer) return fallback
  return customer.code ? `${customer.name} (${customer.code})` : customer.name
}
