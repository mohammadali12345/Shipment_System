import { toInternationalPhone } from './phone'

/** Click-to-chat WhatsApp link (no server API). A local number ("03 123 456", "0532…") gets its country code. */
export function buildWhatsAppChatUrl(phone: string, message: string): string {
  const digits = toInternationalPhone(phone) ?? phone.replace(/\D/g, '')
  const text = encodeURIComponent(message)
  return `https://wa.me/${digits}?text=${text}`
}

export function customerStatementWhatsAppMessage(input: {
  customerName: string
  balanceLines: string[]
  note?: string
}): string {
  const lines = [
    `Hello ${input.customerName},`,
    '',
    'Your account summary from SHIP ERP:',
    ...input.balanceLines.map((l) => `• ${l}`),
  ]
  if (input.note) lines.push('', input.note)
  lines.push('', 'Thank you.')
  return lines.join('\n')
}
