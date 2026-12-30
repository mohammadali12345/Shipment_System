import type { Prisma, PrismaClient } from '@prisma/client'

/**
 * Everything the customer-credit rules need (customerCredit.ts, officeShippingCredit.ts), read from the database in ONE
 * query. The hosted database is far from the server (about a quarter second per query), and these rules run on every
 * payment, collection and list: read table by table they took about 25 round trips each time, enough to make a
 * collection fail after 30 seconds (19 Dec 2026). Only reading happens here; no rule and no arithmetic beyond sums.
 * Amounts travel as text, so no cent is ever rounded.
 */
type Db = Prisma.TransactionClient | PrismaClient

export interface CustomerMoneyRows {
  /** One customer account, with the sums of its ledger entries (reversals included, they keep the type of what they cancel). */
  accounts: Array<{
    id: string; customerId: string; currencyId: string
    /** Shipping still owed: shipping charges − collections − office shipping payments − shipping credit notes. */
    shippingBalance: string
    shippingPaid: string; shippingPaidAt: string | null
    goodsPaid: string; goodsPaidAt: string | null
  }>
  /** Every delivery, oldest first. `orderId`: the order of its shipment, or of the receiving it came from. */
  deliveries: Array<{
    id: string; customerId: string; currencyId: string; shipmentId: string; status: string; paymentStatus: string
    amountDue: string; amountCollected: string; createdAt: string; deliveryNumber: string; orderId: string | null; receivingId: string | null
  }>
  /** Receivings whose goods the company paid for and posted. */
  receivings: Array<{
    id: string; customerId: string; merchantId: string; receivedAt: string; goodsPostedAt: string; goodsCurrencyId: string
    goodsInvoiceValue: string; goodsFundedAmount: string | null; goodsCommissionAmount: string | null; goodsTransferFeeAmount: string | null; customerOrderId: string | null
    lines: Array<{ id: string; customerId: string; merchantId: string | null; goodsInvoiceValue: string; noGoodsValue: boolean; sortOrder: number; customerOrderId: string | null }>
  }>
  orders: Array<{ id: string; customerId: string; paymentStatus: string }>
  /** Additional goods costs in force, per receiving and customer. */
  extraCosts: Array<{ receivingId: string; customerId: string; amount: string }>
  /** Shipping credit notes in force on these customers' deliveries, oldest first. */
  creditNotes: Array<{ shipmentId: string; amount: string; at: string }>
  /** Goods refunds in force, oldest first. */
  refunds: Array<{ receivingId: string; customerId: string; amount: string; at: string }>
  /** Shipping charges on shipments and fees charged by hand, in force, oldest first (additional goods costs left out, and transfer fees paid at once with a payment). */
  debits: Array<{ id: string; accountId: string; type: string; referenceType: string; referenceId: string | null; amount: string; at: string; entryNumber: string; shipmentOrderId: string | null }>
  /** Deposits and overpayments in force, oldest first. */
  advances: Array<{ accountId: string; amount: string; referenceType: string; referenceId: string | null; at: string }>
}

export async function loadCustomerMoneyRows(db: Db, customerIds: string[]): Promise<CustomerMoneyRows> {
  const [row] = await db.$queryRaw<Array<{ data: CustomerMoneyRows }>>`
    WITH acc AS MATERIALIZED (
      SELECT id, customer_id, currency_id FROM accounts WHERE type = 'CUSTOMER' AND customer_id = ANY(${customerIds}::uuid[])
    ),
    dl AS MATERIALIZED (
      SELECT d.id, d.customer_id, d.currency_id, d.shipment_id, d.delivery_status, d.payment_status, d.amount_due, d.amount_collected,
             d.created_at, d.delivery_number,
             COALESCE(s.customer_order_id, r.customer_order_id, lr.customer_order_id) AS order_id,
             COALESCE(s.receiving_id, l.receiving_id) AS receiving_id
      FROM deliveries d
      LEFT JOIN shipments s ON s.id = d.shipment_id
      LEFT JOIN receivings r ON r.id = s.receiving_id
      LEFT JOIN receiving_lines l ON l.id = s.receiving_line_id
      LEFT JOIN receivings lr ON lr.id = l.receiving_id
      WHERE d.customer_id = ANY(${customerIds}::uuid[])
    )
    SELECT json_build_object(
      'accounts', (
        SELECT COALESCE(json_agg(json_build_object(
          'id', a.id, 'customerId', a.customer_id, 'currencyId', a.currency_id,
          'shippingBalance', COALESCE(t.shipping_balance, 0)::text,
          'shippingPaid', COALESCE(t.shipping_paid, 0)::text, 'shippingPaidAt', t.shipping_paid_at,
          'goodsPaid', COALESCE(t.goods_paid, 0)::text, 'goodsPaidAt', t.goods_paid_at)), '[]'::json)
        FROM acc a
        LEFT JOIN LATERAL (
          SELECT
            SUM(e.debit - e.credit) FILTER (WHERE e.type IN ('SHIPPING_CHARGE', 'COLLECTION') OR (e.type = 'PAYMENT' AND e.applies_to = 'SHIPPING')
              OR (e.type = 'ADJUSTMENT' AND e.reference_type IN ('SHIPMENT', 'REVERSAL'))) AS shipping_balance,
            SUM(e.credit - e.debit) FILTER (WHERE e.type = 'PAYMENT' AND e.applies_to = 'SHIPPING') AS shipping_paid,
            MAX(e.occurred_at) FILTER (WHERE e.type = 'PAYMENT' AND e.applies_to = 'SHIPPING') AS shipping_paid_at,
            SUM(e.credit - e.debit) FILTER (WHERE e.type = 'PAYMENT' AND e.applies_to = 'GOODS') AS goods_paid,
            MAX(e.occurred_at) FILTER (WHERE e.type = 'PAYMENT' AND e.applies_to = 'GOODS') AS goods_paid_at
          FROM ledger_entries e WHERE e.account_id = a.id
        ) t ON true
      ),
      'deliveries', (
        SELECT COALESCE(json_agg(json_build_object(
          'id', id, 'customerId', customer_id, 'currencyId', currency_id, 'shipmentId', shipment_id, 'status', delivery_status,
          'paymentStatus', payment_status, 'amountDue', amount_due::text, 'amountCollected', amount_collected::text,
          'createdAt', created_at, 'deliveryNumber', delivery_number, 'orderId', order_id, 'receivingId', receiving_id)
          ORDER BY created_at, delivery_number, id), '[]'::json)
        FROM dl
      ),
      'receivings', (
        SELECT COALESCE(json_agg(json_build_object(
          'id', r.id, 'customerId', r.customer_id, 'merchantId', r.merchant_id, 'receivedAt', r.received_at, 'goodsPostedAt', r.goods_posted_at,
          'goodsCurrencyId', r.goods_currency_id, 'goodsInvoiceValue', r.goods_invoice_value::text, 'goodsFundedAmount', r.goods_funded_amount::text,
          'goodsCommissionAmount', r.goods_commission_amount::text, 'goodsTransferFeeAmount', r.goods_transfer_fee_amount::text, 'customerOrderId', r.customer_order_id,
          'lines', (
            SELECT COALESCE(json_agg(json_build_object(
              'id', l.id, 'customerId', l.customer_id, 'merchantId', l.merchant_id, 'goodsInvoiceValue', l.goods_invoice_value::text,
              'noGoodsValue', l.no_goods_value, 'sortOrder', l.sort_order, 'customerOrderId', l.customer_order_id) ORDER BY l.sort_order), '[]'::json)
            FROM receiving_lines l WHERE l.receiving_id = r.id
          )) ORDER BY r.received_at, r.id), '[]'::json)
        FROM receivings r
        WHERE r.goods_posted_at IS NOT NULL AND r.goods_responsibility = 'COMPANY_ADVANCES'
          AND (r.customer_id = ANY(${customerIds}::uuid[])
            OR r.id IN (SELECT receiving_id FROM receiving_lines WHERE customer_id = ANY(${customerIds}::uuid[])))
      ),
      'orders', (
        SELECT COALESCE(json_agg(json_build_object('id', id, 'customerId', customer_id, 'paymentStatus', "paymentStatus")), '[]'::json)
        FROM customer_orders WHERE customer_id = ANY(${customerIds}::uuid[])
      ),
      'extraCosts', (
        SELECT COALESCE(json_agg(json_build_object('receivingId', x.receiving_id, 'customerId', x.customer_id, 'amount', x.amount::text)), '[]'::json)
        FROM (SELECT receiving_id, customer_id, SUM(amount) AS amount FROM goods_cost_adjustments
              WHERE customer_id = ANY(${customerIds}::uuid[]) AND reversed_at IS NULL GROUP BY 1, 2) x
      ),
      'creditNotes', (
        SELECT COALESCE(json_agg(json_build_object('shipmentId', e.reference_id, 'amount', e.credit::text, 'at', e.occurred_at)
          ORDER BY e.occurred_at, e.entry_number), '[]'::json)
        FROM ledger_entries e JOIN accounts a ON a.id = e.account_id AND a.type = 'CUSTOMER'
        WHERE e.type = 'ADJUSTMENT' AND e.reference_type = 'SHIPMENT' AND e.reference_id IN (SELECT shipment_id FROM dl)
          AND e.reversal_id IS NULL AND e.reverses_entry_id IS NULL AND e.credit > 0
      ),
      'refunds', (
        SELECT COALESCE(json_agg(json_build_object('receivingId', g.receiving_id, 'customerId', g.customer_id, 'amount', e.credit::text, 'at', e.occurred_at)
          ORDER BY e.occurred_at, e.entry_number), '[]'::json)
        FROM ledger_entries e
        JOIN goods_return_settlements t ON t.id = e.reference_id
        JOIN goods_returns g ON g.id = t.goods_return_id
        WHERE e.account_id IN (SELECT id FROM acc) AND e.type = 'ADJUSTMENT' AND e.reference_type = 'GOODS_RETURN'
          AND e.reversal_id IS NULL AND e.reverses_entry_id IS NULL AND e.credit > 0
      ),
      'debits', (
        SELECT COALESCE(json_agg(json_build_object(
          'id', e.id, 'accountId', e.account_id, 'type', e.type, 'referenceType', e.reference_type, 'referenceId', e.reference_id,
          'amount', e.debit::text, 'at', e.occurred_at, 'entryNumber', e.entry_number,
          'shipmentOrderId', COALESCE(s.customer_order_id, r.customer_order_id, lr.customer_order_id))
          ORDER BY e.occurred_at, e.entry_number), '[]'::json)
        FROM ledger_entries e
        LEFT JOIN shipments s ON e.reference_type = 'SHIPMENT' AND s.id = e.reference_id
        LEFT JOIN receivings r ON r.id = s.receiving_id
        LEFT JOIN receiving_lines l ON l.id = s.receiving_line_id
        LEFT JOIN receivings lr ON lr.id = l.receiving_id
        WHERE e.account_id IN (SELECT id FROM acc) AND e.reversal_id IS NULL AND e.reverses_entry_id IS NULL AND e.debit > 0
          -- A transfer fee on funded goods is part of what those goods cost (see 'receivings'), not a charge of its own.
          AND ((e.type = 'ADDITIONAL_FEE' AND e.reference_type <> 'RECEIVING')
            OR (e.type IN ('SHIPPING_CHARGE', 'GOODS_CHARGE') AND e.reference_type = 'MANUAL')
            OR (e.type = 'SHIPPING_CHARGE' AND e.reference_type = 'SHIPMENT'))
          AND (e.client_mutation_id IS NULL OR NOT (starts_with(e.client_mutation_id, 'gca:') OR starts_with(e.client_mutation_id, 'tfc:')))
      ),
      'advances', (
        SELECT COALESCE(json_agg(json_build_object('accountId', e.account_id, 'amount', e.credit::text, 'referenceType', e.reference_type,
          'referenceId', e.reference_id, 'at', e.occurred_at) ORDER BY e.occurred_at, e.entry_number), '[]'::json)
        FROM ledger_entries e
        WHERE e.account_id IN (SELECT id FROM acc) AND e.type = 'ADVANCE' AND e.reversal_id IS NULL AND e.reverses_entry_id IS NULL AND e.credit > 0
      )
    ) AS data`
  return row.data
}
