import type { ReversalKind } from '../api/cashControl'

/** The parts of a ledger line needed to decide whether and how it can be reversed. */
export interface ReversibleLine {
  id: string
  type: string
  referenceType: string
  referenceId?: string | null
  reversalId?: string | null
  reversesEntryId?: string | null
  /** Set by the server on both legs of an order deposit (P0-6). */
  depositOrderId?: string | null
  /** Idempotency key; `gca:<id>:…` marks a leg of an additional goods cost. */
  clientMutationId?: string | null
}

const MANUAL_TYPES = new Set(['PAYMENT', 'ADVANCE', 'REPAYMENT', 'DRIVER_EARNING'])

export const REVERSAL_KIND_LABEL: Record<ReversalKind, string> = {
  COLLECTION: 'collection',
  EXPENSE: 'expense',
  TRANSFER: 'transfer',
  HANDOVER: 'hand over',
  GOODS_FUNDING: 'goods funding',
  CASH_MOVEMENT: 'cash movement',
  LEDGER_ENTRY: 'entry',
  ORDER_DEPOSIT: 'order deposit',
  CREDIT_NOTE: 'credit note',
  GOODS_RETURN_SETTLEMENT: 'goods refund',
  DRIVER_SHORTAGE_ACTION: 'driver shortage action',
  HANDOVER_SHORTAGE: 'hand-over shortage',
  GOODS_COST_ADJUSTMENT: 'additional goods cost',
}

/**
 * Which business event a ledger line belongs to, or null when this line cannot be reversed
 * (already reversed, itself a reversal, or a kind that is not reversible).
 */
export function reversalTarget(line: ReversibleLine): { kind: ReversalKind; id: string } | null {
  if (line.reversalId || line.reversesEntryId) return null
  // An order deposit is reversed as one event (customer and cashbox legs together), by the Admin or Owner only.
  if (line.depositOrderId) return { kind: 'ORDER_DEPOSIT', id: line.id }
  // An additional goods cost is reversed on its own (both legs), not with the whole goods funding.
  const gca = line.clientMutationId?.match(/^gca:([0-9a-f-]{36}):/)
  if (gca) return { kind: 'GOODS_COST_ADJUSTMENT', id: gca[1]! }
  const ref = line.referenceId ?? null
  switch (line.referenceType) {
    case 'COLLECTION': return ref ? { kind: 'COLLECTION', id: ref } : null
    case 'EXPENSE': return ref ? { kind: 'EXPENSE', id: ref } : null
    case 'TRANSFER': return ref ? { kind: 'TRANSFER', id: ref } : null
    case 'HANDOVER': return ref ? { kind: 'HANDOVER', id: ref } : null
    case 'CASH_MOVEMENT': return ref ? { kind: 'CASH_MOVEMENT', id: ref } : null
    case 'RECEIVING':
      return ref && (line.type === 'GOODS_CHARGE' || line.type === 'COMMISSION') ? { kind: 'GOODS_FUNDING', id: ref } : null
    case 'MANUAL':
      if (!MANUAL_TYPES.has(line.type)) return null
      return { kind: 'LEDGER_ENTRY', id: ref ?? line.id }
    default:
      return null
  }
}
