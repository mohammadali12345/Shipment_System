/** Plain-words helpers for the audit log screen. */

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  CREATE: 'Created',
  UPDATE: 'Changed',
  STATUS_CHANGE: 'Status changed',
  ASSIGNMENT: 'Assigned',
  PAYMENT: 'Payment or charge',
  COLLECTION: 'Collection',
  EXPENSE: 'Expense',
  SETTLEMENT: 'Balance check',
  MANUAL_OVERRIDE: 'Manual price',
  TRANSFER: 'Transfer',
  DEACTIVATE: 'Archived',
  DELETE: 'Deleted',
  IMPORT: 'Import',
  HANDOVER: 'Hand over',
  EXCEPTION_GRANTED: 'Exception approved',
  LOGIN: 'Signed in',
  LOGIN_FAILED: 'Sign-in failed',
  LOGOUT: 'Signed out',
  PASSWORD_CHANGE: 'Password changed',
  PASSWORD_RESET: 'Password reset by Admin',
  ACCOUNT_LOCKED: 'Account locked',
  ACCOUNT_UNLOCKED: 'Account unlocked',
  SESSION_REVOKED: 'Signed out everywhere',
  PERMISSION_CHANGE: 'Rights changed',
  REVERSAL: 'Reversal',
  APPROVAL: 'Approval',
  CASH_MOVEMENT: 'Cash put in or taken out',
  CASH_COUNT: 'Cash count',
  SETTING_CHANGE: 'Setting changed',
}

export const auditActionLabel = (action: string) => AUDIT_ACTION_LABEL[action] ?? action.replace(/_/g, ' ').toLowerCase()

const HIDDEN_KEYS = new Set(['id', 'createdAt', 'updatedAt', 'version', 'clientMutationId'])

function readable(value: unknown): string {
  if (value == null) return '—'
  if (typeof value === 'object') return JSON.stringify(value).slice(0, 120)
  const text = String(value)
  return text.length > 120 ? `${text.slice(0, 120)}…` : text
}

/** "creditLimit" -> "Credit limit" */
export function humanKey(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export interface AuditLine {
  field: string
  before?: string
  after?: string
}

/**
 * What changed. For a change with a before and an after, only the fields that differ; for anything else, the main
 * fields of what was recorded (ids and timestamps left out). At most 14 lines.
 */
export function summarizeAudit(before: unknown, after: unknown): AuditLine[] {
  const b = before && typeof before === 'object' && !Array.isArray(before) ? (before as Record<string, unknown>) : null
  const a = after && typeof after === 'object' && !Array.isArray(after) ? (after as Record<string, unknown>) : null
  if (b && a) {
    const lines: AuditLine[] = []
    for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
      if (HIDDEN_KEYS.has(key)) continue
      if (JSON.stringify(b[key]) === JSON.stringify(a[key])) continue
      lines.push({ field: humanKey(key), before: readable(b[key]), after: readable(a[key]) })
    }
    return lines.slice(0, 14)
  }
  const only = a ?? b
  if (!only) return []
  return Object.entries(only)
    .filter(([key, value]) => !HIDDEN_KEYS.has(key) && value != null && typeof value !== 'object')
    .slice(0, 14)
    .map(([key, value]) => ({ field: humanKey(key), after: readable(value) }))
}
