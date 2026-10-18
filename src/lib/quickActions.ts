import type { LucideIcon } from 'lucide-react'
import {
  Banknote,
  HandCoins,
  PackageOpen,
  PackagePlus,
  Receipt,
  Store,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react'
import type { Permission } from '../auth/permissions'

/** What a quick action needs the person to pick first. */
export type QuickPick = 'customer' | 'merchant'

export interface QuickAction {
  id: string
  label: string
  hint: string
  icon: LucideIcon
  /** The person must hold at least one of these. */
  anyOf: Permission[]
  to: string
  /** Opens the right form on the page, for pages that support it (see useQuickIntent). */
  intent?: string
  /** Ask who first, then go to that person's page with the intent set. */
  pick?: QuickPick
}

/**
 * Common jobs, one click from anywhere. The list is the same for everyone; each person only
 * sees the ones their permissions allow, and the server still enforces them.
 */
export const QUICK_ACTIONS: QuickAction[] = [
  { id: 'receive', label: 'Receive goods', hint: 'Record goods that arrived in Turkey', icon: PackageOpen, anyOf: ['receiving:write'], to: '/turkey-receiving', intent: 'new' },
  { id: 'shipment', label: 'New shipment', hint: 'Create a shipment', icon: PackagePlus, anyOf: ['shipments:write'], to: '/shipments/new' },
  { id: 'customer', label: 'New customer', hint: 'Add a customer', icon: UserPlus, anyOf: ['customers:write'], to: '/customers', intent: 'new' },
  { id: 'collect', label: 'Collect a delivery payment', hint: 'Take payment for a delivery', icon: Banknote, anyOf: ['collections:write'], to: '/deliveries' },
  { id: 'customer-pays', label: 'Customer pays us', hint: 'Record money a customer paid', icon: Users, anyOf: ['finance:write'], to: '/customers', intent: 'pay', pick: 'customer' },
  { id: 'pay-merchant', label: 'Pay a merchant', hint: 'Record money we paid a merchant', icon: Store, anyOf: ['finance:write'], to: '/merchants', intent: 'pay', pick: 'merchant' },
  { id: 'handover', label: 'Hand over money', hint: 'A driver gives cash to the office', icon: HandCoins, anyOf: ['handovers:write'], to: '/hand-over' },
  { id: 'expense', label: 'Record an expense', hint: 'Add a cost', icon: Receipt, anyOf: ['expenses:write'], to: '/expenses', intent: 'new' },
  { id: 'advance', label: 'Give an advance', hint: 'Pay a staff member in advance', icon: Wallet, anyOf: ['finance:write'], to: '/employees' },
]

export function quickActionsFor(can: (p: Permission) => boolean): QuickAction[] {
  return QUICK_ACTIONS.filter((a) => a.anyOf.some((p) => can(p)))
}
