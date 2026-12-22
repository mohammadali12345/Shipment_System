import type { QueueOperation } from './types'

/** J0 classification — queueable offline (B) vs online-only (C). */
export const ONLINE_ONLY_OPERATIONS = new Set([
  'COLLECTION_CREATE',
  'EXPENSE_CREATE',
  'TRANSFER_CREATE',
  'SETTLEMENT_CREATE',
  'PAYMENT_CREATE',
  'IMPORT_UPLOAD',
  'EXPORT_DOWNLOAD',
  'PDF_GENERATE',
  'LEDGER_ADJUSTMENT',
  'OPENING_BALANCE',
])

export const QUEUEABLE_OPERATIONS: QueueOperation[] = ['CUSTOMER_CREATE', 'RECEIVING_CREATE', 'DEPOT_COUNT']

export function isQueueableOperation(op: QueueOperation): boolean {
  return QUEUEABLE_OPERATIONS.includes(op)
}

export function operationLabel(op: QueueOperation): string {
  switch (op) {
    case 'CUSTOMER_CREATE':
      return 'Create customer'
    case 'RECEIVING_CREATE':
      return 'Create receiving'
    case 'DEPOT_COUNT':
      return 'Carton count'
    default:
      return op
  }
}
