import type { DriverBoardDelivery } from '../api/operationsFlow'
import { byCustomer, totalMoney, totalWeight } from './byCustomer'
import { formatCartons } from './cartons'
import { customerLabel } from './customerLabel'
import { formatMoney, formatWeight } from './formatters'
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

const cartonsOf = (d: DriverBoardDelivery) => d.handedOver?.cartons.length || d.cartonsAtDepot || d.shipment.parcels

function goodsLine(d: DriverBoardDelivery): string {
  const { from, to } = d.shipment.cartons
  const numbers = d.handedOver?.cartons.length ? formatCartons(d.handedOver.cartons) : from === to ? `${from}` : `${from}-${to}`
  const count = cartonsOf(d)
  return count === d.shipment.parcels || d.handedOver?.cartons.length ? `${count} carton(s): #${numbers}` : `${count} of ${d.shipment.parcels} carton(s)`
}

/** The driver's customers in one message, each once: name and code, phone, address, cartons, weight and what to collect. */
export function driverListMessage(driverName: string, deliveries: DriverBoardDelivery[]): string {
  const groups = byCustomer(deliveries)
  const rows = groups.map(({ customer, rows: goods }, i) => {
    const places = goods.map((d) => [d.deliveryAddressSnapshot || customer.address, customer.city, d.area?.name ?? customer.area?.name].filter(Boolean).join(', '))
    const due = totalMoney(goods.map((d) => d.collection))
    const weight = formatWeight(totalWeight(goods.map((d) => d.shipment.weightKg)))
    return [
      `${i + 1}. ${customerLabel(customer)}`,
      [...new Set(goods.map((d) => d.customerPhoneSnapshot || customer.phone).filter(Boolean))].join(' / '),
      ...new Set(places),
      ...goods.map(goodsLine),
      weight === 'Not measured' ? '' : `Weight: ${weight}`,
      due.length ? `Collect ${due.map((m) => formatMoney(m.amount, m.currency)).join(' + ')}` : goods.some((d) => d.collection.rule === 'WAIVED_NOW') ? 'Do not collect' : 'Nothing to collect',
    ].filter(Boolean).join('\n')
  })
  return [`${driverName}: ${groups.length} customer(s), ${deliveries.reduce((t, d) => t + cartonsOf(d), 0)} carton(s)`, ...rows].join('\n\n')
}
