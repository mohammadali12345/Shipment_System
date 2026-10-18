import type { AccountSummary, AccountType, LedgerEntry } from '../types/entities'

export function computeLedgerTotals(entries: LedgerEntry[]) {
  const totalDebit = entries.reduce((sum, e) => sum + e.debit, 0)
  const totalCredit = entries.reduce((sum, e) => sum + e.credit, 0)
  return { totalDebit, totalCredit, balance: totalDebit - totalCredit }
}

export function getEntriesForAccount(
  entries: LedgerEntry[],
  accountType: AccountType,
  accountId: string,
): LedgerEntry[] {
  return entries
    .filter((e) => e.accountType === accountType && e.accountId === accountId)
    .sort((a, b) => b.date.localeCompare(a.date))
}

export function balanceLabel(
  accountType: AccountType,
  balance: number,
): string {
  if (balance === 0) return '$0'
  const amount = `$${Math.abs(balance).toLocaleString()}`
  switch (accountType) {
    case 'customer':
      return balance > 0 ? `${amount} Due` : `${amount} Credit`
    case 'merchant':
      return balance > 0 ? `${amount} Payable` : `${amount} Credit`
    case 'driver':
      return balance > 0 ? `${amount} With Driver` : `${amount} Settled`
    case 'employee':
      return balance > 0 ? `${amount} Advance` : '$0'
    default:
      return amount
  }
}

export function accountStatus(
  accountType: AccountType,
  balance: number,
): AccountSummary['status'] {
  if (balance === 0) return 'settled'
  if (accountType === 'customer' && balance > 0) return 'outstanding'
  return 'open'
}

export function lastActivityDate(entries: LedgerEntry[]): string {
  if (entries.length === 0) return '—'
  const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date))
  return sorted[0].date
}
