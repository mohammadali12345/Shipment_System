/**
 * Writes docs/FIELD_MATRIX.md: every stored field (read from the Prisma schema) with its database rules, then every
 * screen and form with the rule at each of the three layers (screen, API, database) and where it is tested.
 * Run: npx tsx src/scripts/generate-field-matrix.ts (from server/). Reads files only.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const schema = readFileSync(resolve(process.cwd(), '../prisma/schema.prisma'), 'utf8')
const enums = new Map<string, string[]>()
for (const m of schema.matchAll(/^enum (\w+) \{([\s\S]*?)^\}/gm)) {
  enums.set(m[1], m[2].split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//') && !l.startsWith('///')).map((l) => l.split(/\s+/)[0]))
}
const scalars = new Set(['String', 'Int', 'Boolean', 'DateTime', 'Decimal', 'Json', 'BigInt', 'Float', 'Bytes'])

/** Rules the database enforces on top of the column types (from the migrations). */
const DB_RULES: Record<string, string[]> = {
  Receiving: ['weight_kg > 0 (receivings_weight_positive)', 'parcels > 0, pieces > 0, goods_amount_paid >= 0 (receivings_counts_valid)', 'goods value above 0, or 0 only with no_goods_value (receivings_goods_value_rule)'],
  Shipment: ['weight_kg > 0 (shipments_weight_positive)', 'parcels > 0, pieces > 0 (shipments_counts_valid)', 'rate, base charge, fees, discount and final charge all >= 0 (shipments_amounts_valid)', 'goods value above 0, or 0 only with no_goods_value (shipments_goods_value_rule)'],
  Load: ['capacity_kg empty or > 0 (loads_capacity_valid)'],
  Customer: ['credit limit empty or >= 0; payment due days 0 to 365; air and sea rate empty or > 0 (customers_terms_valid)'],
  Driver: ['default delivery earning empty or >= 0 (drivers_earning_valid)'],
  Delivery: ['collected between 0 and due (deliveries_collected_within_due)', 'Assigned, Out for Delivery, Delayed, Rescheduled always have a driver; Ready has none (deliveries_driver_matches_status)', 'Delayed, Rescheduled, Cancelled, Returned have a reason; Rescheduled has a new day (deliveries_exception_rules)', 'driver earning empty or >= 0 (deliveries_earning_valid)'],
  PricingRule: ['rate_per_kg > 0 (pricing_rules_rate_valid)'],
  LedgerEntry: ['debit and credit not negative, exactly one of them above 0 (ledger_amounts_valid)', 'one shipping charge, goods charge, commission and collection posting per event and account (unique indexes)', 'a reversal entry points at a reversal and cancels one entry once (ledger_reversal_link_valid, unique)'],
  Collection: ['amount > 0 (collections_amount_positive)'],
  Expense: ['amount > 0 (expenses_amount_positive)'],
  Transfer: ['amount > 0 (transfers_amount_positive)'],
  CashMovement: ['amount > 0, reason present (cash_movements_*)', 'one opening balance per cashbox (ux_cash_opening_balance)'],
  CashCount: ['counted amount >= 0 (cash_counts_amounts_valid)'],
  FinancialReversal: ['reason present (financial_reversals_reason_present)', 'one reversal per original (unique)'],
  Invoice: ['no edit, no delete (trigger invoices_are_permanent)', 'one replacement per invoice (unique)'],
  InvoiceVoid: ['reason present; no edit, no delete (trigger)', 'one void per invoice (unique)'],
  User: ['email unique'],
}

type Row = [field: string, screen: string, api: string, db: string, test: string]
interface Form { title: string; where: string; rows: Row[] }

const FORMS: Form[] = [
  {
    title: 'Customer (new, edit)', where: 'People → Customers → New Customer / Edit',
    rows: [
      ['Name', 'required, up to 120 characters', 'zName: 1–120, no control characters', 'text', 'phase-v2 customers; screen-rules-match-server'],
      ['Phone', '6–15 digits, may start with +, spaces/dashes allowed', 'parsePhone (same rule)', 'text; duplicate check by digits', 'phase-v2; screen-rules-match-server'],
      ['Address, Notes', 'up to 300 / 500 characters', 'zOptionalText 300 / 500', 'text', 'phase-v2 customers'],
      ['Air / Sea rate per kg', 'optional; above 0, up to 4 decimals', 'zRatePerKg: > 0, ≤ 4 decimals, ≤ 100,000', 'customers_terms_valid (> 0)', 'phase-v2; phase-z1 (billing note)'],
      ['Credit limit', 'optional; amount ≥ 0, up to 2 decimals', 'zMoney (allow 0): ≤ 2 decimals, ≤ 1,000,000,000', 'customers_terms_valid (≥ 0)', 'phase-v2'],
      ['Payment due days', 'whole number 0–365', 'zWholeNumber 0–365', 'customers_terms_valid', 'phase-v2'],
      ['Status reason', 'required for On Hold / Blocked', 'max 500', 'text', 'phase-v2'],
    ],
  },
  {
    title: 'Merchant, Driver, Employee', where: 'People → Merchants / Drivers / Employees',
    rows: [
      ['Name', 'required, 1–120', 'zName', 'text', 'phase-v2'],
      ['Phone', 'merchant: optional; driver and employee: required; 6–15 digits', 'parsePhone / optional', 'text', 'phase-v2'],
      ['Merchant address / notes', 'up to 300 / 500', 'zOptionalText', 'text', 'phase-v2'],
      ['Driver areas', 'at least one area', '1–100 valid area ids', 'FK', 'phase-v2'],
      ['Driver default earning', 'optional amount ≥ 0', 'zMoney (allow 0)', 'drivers_earning_valid', 'phase-v2'],
      ['Employee role / department', 'role required ≤ 80; department ≤ 80', 'zName 80 / zOptionalText 80', 'text', 'phase-v2'],
      ['Employee hire date', 'a real day, not before 2020, not in the future', 'zValidDateString', 'date', 'phase-v2'],
    ],
  },
  {
    title: 'Receive goods (Turkey)', where: 'Shipping → Turkey Receiving → Receive Goods',
    rows: [
      ['Customer, merchant, goods type', 'required (picked)', 'valid ids', 'FK', 'phase-x2'],
      ['Parcels / Pieces', 'whole numbers ≥ 1', 'zWholeNumber 1–100,000 / 1–1,000,000', 'receivings_counts_valid', 'phase-v2'],
      ['Weight (kg)', 'text, 0.001–1,000,000, up to 3 decimals, 0.01 accepted, never rounded', 'parseWeightInput (same rule)', 'receivings_weight_positive; 3 decimals stored', 'phase-z1; screen-rules-match-server'],
      ['Goods value / No goods value', 'above 0, or the box "No goods value" (then value empty)', 'resolveGoodsValue', 'receivings_goods_value_rule', 'phase-z1; screen-rules-match-server'],
      ['Amount paid (goods)', 'optional amount ≥ 0', 'zMoney (allow 0)', 'receivings_counts_valid (≥ 0)', 'phase-v2'],
      ['Received date', 'a real day, 2020 or later, at most tomorrow', 'zValidDateString', 'timestamp', 'phase-v2'],
      ['Document no., bag no., reference', 'up to 100', 'zOptionalText 100', 'text', 'phase-v2'],
      ['Notes', 'up to 500', 'zOptionalText 500', 'text', 'phase-v2'],
    ],
  },
  {
    title: 'Shipment (create, edit) and Load', where: 'Shipping → Shipments / Loads',
    rows: [
      ['Weight, parcels, pieces, goods value', 'same as Receive goods', 'same', 'same', 'phase-z1, phase-v2'],
      ['Delivery fee, additional fees, discount', 'optional amounts ≥ 0, up to 2 decimals', 'zMoney (allow 0); final charge may not be negative (CHARGE_NEGATIVE)', 'shipments_amounts_valid', 'phase-v2'],
      ['Manual rate and reason', 'rate > 0, up to 4 decimals; reason up to 500', 'zRatePerKg; zOptionalText 500', 'shipments_amounts_valid', 'phase-v2'],
      ['Load origin / destination', 'up to 120', 'zOptionalText 120', 'text', 'phase-v2'],
      ['Load departure / expected arrival', 'a real day, 2020 or later, up to 400 days ahead', 'zValidDateString', 'date', 'phase-v2'],
      ['Load capacity (kg)', 'weight rule (0.001–1,000,000)', 'zWeightKg', 'loads_capacity_valid', 'phase-v2'],
    ],
  },
  {
    title: 'Deliveries', where: 'Deliveries',
    rows: [
      ['Delay / Reschedule / Cancel / Return', 'reason at least 3 characters; Reschedule also needs a new day (today or later)', 'reason ≥ 3, ≤ 500; new day not in the past', 'deliveries_exception_rules', 'phase-z2'],
      ['Driver earning', 'amount ≥ 0', 'zMoney (allow 0)', 'deliveries_earning_valid', 'phase-v2 (route), phase-z2'],
      ['Collect payment', 'amount > 0 and not above what is left', 'zMoney; COLLECTION_EXCEEDS_REMAINING', 'collections_amount_positive; deliveries_collected_within_due', 'phase-x1'],
    ],
  },
  {
    title: 'Money screens (payments, expenses, transfers, hand over, advances)', where: 'Money',
    rows: [
      ['Amount (every money form)', 'plain number, up to 2 decimals ("1,250.75" ok, "1,5" refused), above 0, at most 1,000,000,000', 'parseMoneyInput (same rule)', 'positive-amount CHECKs', 'phase-y1; screen-rules-match-server'],
      ['Customer pays more than owed', 'asks for a tick: keep the extra as credit', 'CUSTOMER_OVERPAYMENT unless allowCredit', 'ledger rules', 'phase-y1'],
      ['Merchant payment above what we owe', 'refused on the form', 'MERCHANT_OVERPAYMENT', 'ledger rules', 'phase-y1'],
      ['Cash out above the cashbox', 'shown by the server message', 'INSUFFICIENT_CASH', '(cashbox balance is derived)', 'phase-y1'],
      ['Payment method', 'required, up to 40', 'zText 1–40', 'text', 'phase-v2'],
      ['Reference / notes / reasons', 'up to 100 / 500 / 500', 'zOptionalText', 'text', 'phase-v2'],
      ['Expense date', 'a real day, 2020 or later, at most tomorrow', 'zBusinessDate (1 day ahead)', 'date', 'phase-v2'],
      ['Expense currency vs cashbox', 'cashbox list follows the chosen currency', 'CASHBOX_CURRENCY_MISMATCH', '—', 'phase-y1'],
    ],
  },
  {
    title: 'Cash, reversals, approvals', where: 'Money → Cash',
    rows: [
      ['Opening balance / money in / money out', 'amount rule; reason ≥ 5; date not in the future', 'cash movement service', 'cash_movements_amount_positive; one opening balance per box', 'phase-y3'],
      ['Cash count', 'counted amount ≥ 0; explanation ≥ 5 when different', 'cash count service', 'cash_counts_amounts_valid', 'phase-y3'],
      ['Reversal reason', 'at least 5 characters', 'REASON_REQUIRED (5–500)', 'financial_reversals_reason_present', 'phase-y2'],
      ['Approval limit', 'amount per currency (Admin only)', 'zMoney', '—', 'phase-y1'],
    ],
  },
  {
    title: 'Invoices', where: 'People → Customer → Invoices',
    rows: [
      ['Shipments', 'at least one, same customer, same currency', 'NO_SHIPMENTS, MIXED_CURRENCIES', 'array of ids', 'phase-w'],
      ['Void reason', 'at least 5 characters', 'REASON_REQUIRED', 'invoice_voids_reason_present', 'phase-z3'],
    ],
  },
  {
    title: 'Settings', where: 'Settings',
    rows: [
      ['Area, goods type, airport/port names', 'required, up to 120', 'zName', 'text', 'phase-v2'],
      ['Expense category name', 'required, up to 60', 'zName 60', 'text', 'phase-t'],
      ['Standard rate (pricing)', 'above 0, up to 4 decimals', 'zRatePerKg', 'pricing_rules_rate_valid', 'phase-v2'],
      ['Currency name / symbol', 'name ≤ 120; symbol ≤ 8', 'zName; max 8', 'text', '—'],
      ['Document number prefix', '1–12 letters, digits, - or _', 'validateDocumentPrefix', 'text', 'phase-x'],
      ['Goods commission %', '0–100', 'INVALID_COMMISSION', '—', 'phase-v'],
      ['General settings value', 'at most 10,000 characters', 'size check', 'json', '—'],
    ],
  },
  {
    title: 'Users and sign-in', where: 'Settings → Users & Access, Sign in',
    rows: [
      ['Name', 'required, up to 120', 'zName', 'text', 'phase-x3'],
      ['Email', 'valid address, up to 254', 'parseEmail', 'unique', 'phase-x3; screen-rules-match-server'],
      ['Phone', 'optional, 6–15 digits', 'parsePhone', 'text', 'phase-x3'],
      ['Password', 'password policy (length, not the old shared password, not the name or email)', 'passwordProblem', 'argon2 hash', 'phase-x3'],
    ],
  },
  {
    title: 'Imports (customers, merchants)', where: 'Settings → Import Data',
    rows: [
      ['File', 'CSV or Excel, up to 10 MB, one file', 'multipart limits', '—', 'phase-i'],
      ['Each row', 'the same name and phone rules as the forms; possible duplicates shown first; nothing saved until Commit', 'import validators', 'same CHECKs', 'phase-i'],
      ['Receivings and shipments', 'not importable yet. When built they must use the goods value and weight rules above.', '—', '—', '—'],
    ],
  },
]

const REPORTS = [
  ['Company profit', 'Shipping collected + commission − expenses, per currency, net of reversals', 'reports:profit + finance:sensitive'],
  ['Load profit', 'Shipping charged on the load − its expenses that were not reversed', 'finance:sensitive'],
  ['Expenses', 'Expenses that were not reversed', 'reports:read'],
  ['Regional expenses', 'Turkey vs Lebanon expenses that were not reversed', 'finance:sensitive'],
  ['Customer balances / Outstanding', 'Account balances from the ledger (debit − credit)', 'finance:sensitive'],
  ['Driver collections', 'Collections that were not reversed, by driver', 'finance:sensitive'],
  ['Merchant activity', 'What we owe each merchant (ledger balance)', 'finance:sensitive'],
  ['Air vs Sea / Monthly shipping', 'Shipment counts, weights and charges (exact decimal sums)', 'reports:read'],
]

const lines: string[] = []
lines.push('# Field matrix', '', 'Generated by `server/src/scripts/generate-field-matrix.ts` from the Prisma schema and the form rules. Regenerate after any change.', '')
lines.push('The same rule is applied three times: on the screen (so the person is told at once), in the API (so nothing else can send a bad value) and in the database (so no script or import can store one). The screen and API helpers are compared on the same inputs by `screen-rules-match-server.test.ts`.', '')

lines.push('## Part 1 — Screens and forms', '')
for (const f of FORMS) {
  lines.push(`### ${f.title}`, '', `Where: ${f.where}`, '', '| Field | On the screen | In the API | In the database | Tested in |', '|---|---|---|---|---|')
  for (const [a, b, c, d, e] of f.rows) lines.push(`| ${a} | ${b} | ${c} | ${d} | ${e} |`)
  lines.push('')
}

lines.push('## Part 2 — Reports and exports', '', '| Report | What it adds up | Who sees it |', '|---|---|---|')
for (const [a, b, c] of REPORTS) lines.push(`| ${a} | ${b} | ${c} |`)
lines.push('', 'Exports (customers, accounts, collections, expenses, deliveries, loads, shipments, receivings) use the same filters as the screens, leave out reversed collections and expenses, and are logged in the audit log. The customer list export needs the "download the customer list" right (Admin, Owner and Finance by default; not Turkey).', '')

lines.push('## Part 3 — Every stored field', '', 'Read from the Prisma schema. "Required" means the column cannot be empty. Rules the database enforces on top of the type are listed under each table.', '')
for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
  const name = m[1]
  const rows: string[] = []
  for (const raw of m[2].split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('//') || line.startsWith('@@')) continue
    const parts = line.split(/\s+/)
    const field = parts[0]
    const typeRaw = parts[1] ?? ''
    const type = typeRaw.replace(/[?[\]]/g, '')
    if (!scalars.has(type) && !enums.has(type)) continue // a link to another table
    const optional = typeRaw.endsWith('?')
    const list = typeRaw.endsWith('[]')
    const attrs = parts.slice(2).join(' ')
    const dec = /@db\.Decimal\((\d+), ?(\d+)\)/.exec(attrs)
    const kind = enums.has(type) ? `one of ${enums.get(type)!.join(', ')}` : dec ? `number, ${dec[2]} decimals` : list ? `${type} list` : type
    const flags = [optional ? 'optional' : 'required', /@unique/.test(attrs) ? 'unique' : '', /@id/.test(attrs) ? 'id' : '', /@default/.test(attrs) ? 'has a default' : ''].filter(Boolean).join(', ')
    rows.push(`| ${field} | ${kind} | ${flags} |`)
  }
  if (rows.length === 0) continue
  lines.push(`### ${name}`, '', '| Field | Kind | Rules |', '|---|---|---|', ...rows, '')
  for (const rule of DB_RULES[name] ?? []) lines.push(`- Database rule: ${rule}`)
  if (DB_RULES[name]) lines.push('')
}

writeFileSync(resolve(process.cwd(), '../docs/FIELD_MATRIX.md'), lines.join('\n'))
console.log(`Wrote docs/FIELD_MATRIX.md (${FORMS.length} forms, ${REPORTS.length} reports)`)
