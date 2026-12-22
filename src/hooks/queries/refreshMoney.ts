import type { QueryClient } from '@tanstack/react-query'

/** Every screen that shows a figure changed by a payment, a finished delivery or a hand over. */
const MONEY_ROOTS = [
  'collections', 'deliveries', 'delivery', 'drivers', 'driver', 'driver-money', 'handovers', 'customers', 'customer', 'customer-money', 'customer-orders',
  'cashboxes', 'accounts', 'account-ledger', 'depot', 'work', 'dashboard', 'reports',
]

export function refreshMoney(queryClient: QueryClient) {
  for (const root of MONEY_ROOTS) void queryClient.invalidateQueries({ queryKey: [root] })
}
