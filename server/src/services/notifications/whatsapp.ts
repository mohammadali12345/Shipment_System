/**
 * WhatsApp Business API (Meta Cloud API) notification service.
 *
 * This module sends pre-approved template messages when WABA credentials are
 * configured via env vars. When the credentials are absent it returns null
 * and never throws, so callers work identically in both states — the route
 * still records whatsappNotifiedAt even without WABA.
 *
 * Required env vars (all optional; absence = "record-only" mode):
 *   WABA_PHONE_NUMBER_ID   – from Meta Business Suite > WhatsApp > API Setup
 *   WABA_ACCESS_TOKEN      – System User permanent access token
 *   WABA_API_VERSION       – defaults to v19.0
 *
 * Template names and language codes must match the approved templates in
 * Meta Business Suite. All three default templates are Arabic (ar) because
 * SKY CARGO serves Arabic-speaking customers. Update TEMPLATE_LANG if your
 * approved templates use a different language.
 *
 * Template variable format: each string in `components` becomes {{1}}, {{2}} …
 * in the template body. Count must match the approved template exactly.
 */

const TEMPLATE_LANG = 'ar'

export type WabaConfig = {
  phoneNumberId: string
  accessToken: string
  apiVersion: string
}

/** Returns WABA credentials from env if fully configured, otherwise null. */
export function getWabaConfig(): WabaConfig | null {
  const id = process.env['WABA_PHONE_NUMBER_ID']
  const token = process.env['WABA_ACCESS_TOKEN']
  const version = process.env['WABA_API_VERSION'] ?? 'v19.0'
  if (!id || !token) return null
  return { phoneNumberId: id, accessToken: token, apiVersion: version }
}

type TemplateSendResult = { messageId: string } | null

/**
 * Sends a WhatsApp template message.
 * Returns the WABA message ID on success, null when WABA is not configured or
 * when the API returns an error (soft-fail: the caller records whatsappNotifiedAt
 * regardless).
 *
 * @param to         Recipient phone in E.164 format, e.g. "+96170000000"
 * @param template   Pre-approved template name in Meta Business Suite
 * @param bodyParams Positional body variables {{1}}, {{2}} …
 */
export async function sendWhatsAppTemplate(
  to: string | null | undefined,
  template: string,
  bodyParams: string[],
  config?: WabaConfig | null,
): Promise<TemplateSendResult> {
  const cfg = config ?? getWabaConfig()
  if (!cfg) return null
  if (!to) return null

  const phone = to.replace(/\s/g, '')
  if (!phone) return null

  const components =
    bodyParams.length > 0
      ? [
          {
            type: 'body',
            parameters: bodyParams.map((text) => ({ type: 'text', text })),
          },
        ]
      : []

  try {
    const res = await fetch(
      `https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: phone,
          type: 'template',
          template: {
            name: template,
            language: { code: TEMPLATE_LANG },
            components,
          },
        }),
      },
    )
    if (!res.ok) return null
    const data = (await res.json()) as { messages?: [{ id: string }] }
    const id = data.messages?.[0]?.id
    return id ? { messageId: id } : null
  } catch {
    return null
  }
}

// ─── Domain-specific helpers ──────────────────────────────────────────────────
// Template names must match exactly what was approved in Meta Business Suite.
// Body parameter positions {{1}}, {{2}} … must match the template body.

/**
 * Notifies a customer that their goods have been received in Turkey.
 * Template: goods_received_notification
 * Body: {{1}} = customer name, {{2}} = receiving reference number
 */
export async function notifyGoodsReceived(
  customerPhone: string | null | undefined,
  customerName: string,
  receivingRef: string,
): Promise<TemplateSendResult> {
  return sendWhatsAppTemplate(customerPhone, 'goods_received_notification', [
    customerName,
    receivingRef,
  ])
}

/**
 * Notifies a customer that their order has been created.
 * Template: order_created_confirmation
 * Body: {{1}} = customer name, {{2}} = order reference number
 */
export async function notifyCustomerOrderCreated(
  customerPhone: string | null | undefined,
  customerName: string,
  orderRef: string,
): Promise<TemplateSendResult> {
  return sendWhatsAppTemplate(customerPhone, 'order_created_confirmation', [
    customerName,
    orderRef,
  ])
}

/**
 * Notifies a customer of a merchant order update (e.g. ready for pickup).
 * Template: merchant_order_update
 * Body: {{1}} = customer name, {{2}} = merchant order reference
 */
export async function notifyMerchantOrderUpdate(
  customerPhone: string | null | undefined,
  customerName: string,
  orderRef: string,
): Promise<TemplateSendResult> {
  return sendWhatsAppTemplate(customerPhone, 'merchant_order_update', [
    customerName,
    orderRef,
  ])
}
