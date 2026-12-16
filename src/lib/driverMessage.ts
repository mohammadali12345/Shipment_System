import type { DriverBoardDelivery } from '../api/operationsFlow'
import { formatCartons } from './cartons'
import { customerLabel } from './customerLabel'
import { formatMoney } from './formatters'
import { toInternationalPhone } from './phone'

/** A local Lebanese number gets 961 in front, as WhatsApp needs. */
export function whatsAppNumber(phone: string): string {
  const international = toInternationalPhone(phone)
  if (international) return international
  // Not a number we recognise: keep the old best guess (Lebanon) rather than no link at all.
  const raw = phone.trim()
  const digits = raw.replace(/\D/g, '').replace(/^00/, '')
  if (raw.startsWith('+') || raw.startsWith('00') || digits.startsWith('961')) return digits
  return `961${digits.replace(/^0/, '')}`
}

/** The driver's customers in one message: name and code, phone, address, carton numbers and what to collect. */
export function driverListMessage(driverName: string, deliveries: DriverBoardDelivery[]): string {
  const rows = deliveries.map((d, i) => {
    const { from, to } = d.shipment.cartons
    const numbers = d.handedOver?.cartons.length ? formatCartons(d.handedOver.cartons) : from === to ? `${from}` : `${from}-${to}`
    const count = d.handedOver?.cartons.length || d.cartonsAtDepot || d.shipment.parcels
    const where = [d.deliveryAddressSnapshot || d.customer.address, d.customer.city, d.area?.name ?? d.customer.area?.name].filter(Boolean).join(', ')
    return [
      `${i + 1}. ${customerLabel(d.customer)}`,
      d.customerPhoneSnapshot || d.customer.phone,
      where,
      count === d.shipment.parcels || d.handedOver?.cartons.length ? `${count} carton(s): #${numbers}` : `${count} of ${d.shipment.parcels} carton(s)`,
      d.collection.rule === 'WAIVED_NOW' ? 'Do not collect' : Number(d.collection.amount) > 0 ? `Collect ${formatMoney(d.collection.amount, d.collection.currency)}` : 'Nothing to collect',
    ].filter(Boolean).join('\n')
  })
  return [`${driverName}: ${deliveries.length} delivery(ies)`, ...rows].join('\n\n')
}
