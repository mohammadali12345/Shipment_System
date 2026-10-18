/**
 * "What happens next" for a shipment, in plain words.
 * Pure on purpose: it only reads what is passed in, so it can be tested without a screen.
 */
export interface NextStepInput {
  status: string
  archived: boolean
  hasLoad: boolean
  loadStatus?: string | null
  delivery?: {
    deliveryStatus: string
    amountDue: string
    amountCollected: string
    driverName?: string | null
    currencyCode: string
  } | null
  can: {
    addToLoad: boolean
    processArrival: boolean
    assignDriver: boolean
    collectPayment: boolean
    customerPays: boolean
    seeHandOver: boolean
  }
}

export type NextStepAction =
  | { kind: 'add-to-load'; label: string }
  | { kind: 'assign-driver'; label: string }
  | { kind: 'link'; label: string; to: string; quick?: string }

export interface NextStep {
  id: string
  tone: 'todo' | 'waiting' | 'done' | 'problem'
  title: string
  text: string
  action?: NextStepAction
  /** A second, lighter link, for example to see the cash a driver must hand over. */
  also?: { label: string; to: string }
}

/** Decimal-safe: compares two money strings without floating point. */
function remainingOf(due: string, paid: string): { left: string; hasLeft: boolean } {
  const toCents = (v: string) => {
    const [whole, frac = ''] = v.replace('-', '').split('.')
    return BigInt(`${whole || '0'}${frac.padEnd(2, '0').slice(0, 2)}`) * (v.startsWith('-') ? -1n : 1n)
  }
  const diff = toCents(due) - toCents(paid)
  if (diff <= 0n) return { left: '0.00', hasLeft: false }
  const s = diff.toString().padStart(3, '0')
  return { left: `${s.slice(0, -2)}.${s.slice(-2)}`, hasLeft: true }
}

export function nextStepFor(input: NextStepInput): NextStep {
  const { status, delivery, can } = input

  if (input.archived) {
    return { id: 'archived', tone: 'waiting', title: 'This shipment is archived', text: 'Restore it from the menu if you need to work on it again.' }
  }

  if (delivery?.deliveryStatus === 'DELAYED' || delivery?.deliveryStatus === 'RESCHEDULED') {
    return {
      id: 'held', tone: 'waiting',
      title: delivery.deliveryStatus === 'RESCHEDULED' ? 'The delivery was moved to a new day' : 'The delivery is delayed',
      text: 'The driver keeps it. Resume it from Deliveries when it can go out again.',
    }
  }
  if (delivery?.deliveryStatus === 'RETURNED' || delivery?.deliveryStatus === 'CANCELLED') {
    return {
      id: 'closed-out', tone: 'problem',
      title: delivery.deliveryStatus === 'RETURNED' ? 'The goods were returned' : 'The delivery was cancelled',
      text: 'No money was changed. Re-open it from Deliveries if it should go out again, or reverse any charge or payment separately.',
    }
  }

  if (delivery?.deliveryStatus === 'FAILED') {
    return {
      id: 'failed', tone: 'problem', title: 'The delivery failed', text: 'Choose a driver and try again.',
      action: can.assignDriver ? { kind: 'assign-driver', label: 'Choose a driver' } : undefined,
    }
  }

  // The shipment's own status is not moved when a driver is assigned or goes out, so once a
  // delivery exists its status is the one to trust.
  const stage =
    delivery && ['READY_FOR_DELIVERY', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(status)
      ? ({ READY: 'READY_FOR_DELIVERY', ASSIGNED: 'ASSIGNED', OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY', DELIVERED: 'DELIVERED' } as Record<string, string>)[delivery.deliveryStatus] ?? status
      : status

  switch (stage) {
    case 'DRAFT':
      return { id: 'draft', tone: 'todo', title: 'This shipment is a draft', text: 'Confirm it from the menu when the details are right.' }
    case 'RECEIVED':
    case 'WAITING_FOR_LOAD':
      if (!input.hasLoad) {
        return {
          id: 'needs-load', tone: 'todo', title: 'Put it on a load',
          text: 'This shipment is ready. Add it to an air or sea load so it can travel to Lebanon.',
          action: can.addToLoad ? { kind: 'add-to-load', label: 'Add to a load' } : undefined,
        }
      }
      return { id: 'in-load-waiting', tone: 'waiting', title: 'On a load, waiting to leave', text: 'The load is being prepared in Turkey.', action: { kind: 'link', label: 'Open the load', to: '#load' } }
    case 'LOADING':
      return { id: 'loading', tone: 'waiting', title: 'Being loaded', text: 'The load is being filled and prepared in Turkey.', action: { kind: 'link', label: 'Open the load', to: '#load' } }
    case 'ON_THE_WAY':
      return { id: 'on-the-way', tone: 'waiting', title: 'On the way to Lebanon', text: 'Lebanon will process the arrival when the load lands.', action: { kind: 'link', label: 'Open the load', to: '#load' } }
    case 'ARRIVED':
      return {
        id: 'arrived', tone: 'todo', title: 'Arrived in Lebanon',
        text: 'Process the arrival so the delivery is created and the customer can be charged.',
        action: can.processArrival ? { kind: 'link', label: 'Process the arrival', to: '/lebanon-arrival' } : undefined,
      }
    case 'READY_FOR_DELIVERY':
      return {
        id: 'ready', tone: 'todo', title: 'Ready for delivery', text: 'Give it to a driver.',
        action: can.assignDriver ? { kind: 'assign-driver', label: 'Choose a driver' } : undefined,
      }
    case 'ASSIGNED':
      return {
        id: 'assigned', tone: 'waiting', title: `With ${delivery?.driverName ?? 'a driver'}`,
        text: 'The driver has this shipment and has not left yet.',
        action: { kind: 'link', label: 'Open deliveries', to: '/deliveries' },
      }
    case 'OUT_FOR_DELIVERY': {
      const r = delivery ? remainingOf(delivery.amountDue, delivery.amountCollected) : null
      return {
        id: 'out', tone: 'waiting', title: 'Out for delivery',
        text: r?.hasLeft ? `The customer still has ${delivery!.currencyCode} ${r.left} to pay.` : 'The customer has paid in full.',
        action: r?.hasLeft && can.collectPayment ? { kind: 'link', label: 'Collect payment', to: '/deliveries' } : { kind: 'link', label: 'Open deliveries', to: '/deliveries' },
      }
    }
    case 'DELIVERED': {
      const r = delivery ? remainingOf(delivery.amountDue, delivery.amountCollected) : null
      if (r?.hasLeft) {
        return {
          id: 'delivered-unpaid', tone: 'todo', title: 'Delivered, payment left',
          text: `The customer still has ${delivery!.currencyCode} ${r.left} to pay.`,
          action: can.customerPays
            ? { kind: 'link', label: 'Customer pays us', to: '#customer', quick: 'pay' }
            : can.collectPayment ? { kind: 'link', label: 'Collect payment', to: '/deliveries' } : undefined,
        }
      }
      return {
        id: 'done', tone: 'done', title: 'Delivered and paid',
        text: 'Nothing more to do for this shipment.',
        also: can.seeHandOver ? { label: 'If a driver collected cash, it is handed over on Hand Over Money', to: '/hand-over' } : undefined,
      }
    }
    default:
      return { id: 'unknown', tone: 'waiting', title: 'In progress', text: 'Follow the journey above.' }
  }
}
