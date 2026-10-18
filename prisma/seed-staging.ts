import { randomInt } from 'node:crypto'
import { PrismaClient, type Role } from '@prisma/client'
import argon2 from 'argon2'

const prisma = new PrismaClient()

/**
 * Staging seed: sets up an EMPTY staging database so testers can enter synthetic records by hand.
 *
 *  - It never deletes anything and can be run again safely (it only adds what is missing).
 *  - It refuses to run unless APP_ENV=staging AND the database is named for staging (or its exact host is confirmed in
 *    STAGING_DATABASE_HOST), and never on a database on this computer.
 *  - It creates the reference data (currencies, areas, goods types, airports and ports, price rules, numbering, the two
 *    cashboxes) and one test account per role with a NEW random password each, which must be changed at first sign in.
 *  - Passwords are printed once to this terminal and stored nowhere (only their hashes go into the database).
 *    Copy them into your password manager and give each tester theirs through a different channel from the gate password.
 *  - It creates no customers, merchants, shipments, receivings or payments.
 */

function assertSafeToSeed() {
  if ((process.env.APP_ENV ?? '').toLowerCase() !== 'staging') throw new Error('Staging seed refused: APP_ENV must be "staging".')
  let name = ''
  let host = ''
  try {
    const u = new URL(process.env.DATABASE_URL ?? '')
    name = decodeURIComponent(u.pathname.replace(/^\//, '')).toLowerCase()
    host = u.hostname.toLowerCase()
  } catch {
    throw new Error('Staging seed refused: DATABASE_URL is missing or not readable.')
  }
  // A hosted database often has a fixed name (Supabase: "postgres"): then STAGING_DATABASE_HOST must name its exact host.
  const confirmed = (process.env.STAGING_DATABASE_HOST ?? '').trim().toLowerCase()
  const named = name.includes('staging') || host.includes('staging')
  if (!named && !(confirmed && confirmed === host)) {
    throw new Error(`Staging seed refused: the database must be named for staging, or STAGING_DATABASE_HOST must be set to its exact host (this one is "${host}", database "${name}").`)
  }
  if (['localhost', '127.0.0.1', '::1', '[::1]'].includes(host) && process.env.ALLOW_LOCAL_DATABASE !== 'true') {
    throw new Error('Staging seed refused: this is a database on this computer.')
  }
}

const LOWER = 'abcdefghijkmnopqrstuvwxyz'
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const DIGITS = '23456789'
const SYMBOLS = '!#$%&*+-=?@^_'

/** 20 characters from a cryptographic source, always with a lower case letter, a capital, a digit and a symbol. */
export function randomPassword(): string {
  const pick = (set: string) => set[randomInt(set.length)]
  const all = LOWER + UPPER + DIGITS + SYMBOLS
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS), pick(SYMBOLS)]
  while (chars.length < 20) chars.push(pick(all))
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

const SEQUENCES = [
  ['customer', 'C-', 3], ['merchant', 'M-', 3], ['receiving', 'RCV-', 4], ['shipment', 'SHP-', 5],
  ['air_load', 'AIR-', 4], ['sea_load', 'SEA-', 4], ['driver', 'DRV-', 3], ['employee', 'EMP-', 3],
  ['expense', 'EXP-', 4], ['collection', 'COL-', 4], ['ledger', 'LED-', 5], ['delivery', 'DEL-', 4],
] as const

const TESTERS: Array<{ key: string; name: string; role: Role }> = [
  { key: 'owner', name: 'Owner (staging)', role: 'OWNER' },
  { key: 'admin', name: 'Administrator (staging)', role: 'ADMIN' },
  { key: 'turkey', name: 'Turkey office (staging)', role: 'TURKEY_OPERATIONS' },
  { key: 'lebanon', name: 'Lebanon office (staging)', role: 'LEBANON_OPERATIONS' },
  { key: 'finance', name: 'Finance (staging)', role: 'FINANCE' },
]

async function main() {
  assertSafeToSeed()
  const domain = (process.env.STAGING_EMAIL_DOMAIN ?? 'staging.shiperp.test').trim()

  const usd = (await prisma.currency.findUnique({ where: { code: 'USD' } })) ?? (await prisma.currency.create({ data: { code: 'USD', name: 'US Dollar', symbol: '$' } }))
  for (const c of [{ code: 'LBP', name: 'Lebanese Pound', symbol: 'L.L.' }, { code: 'TRY', name: 'Turkish Lira', symbol: '₺' }]) {
    if (!(await prisma.currency.findUnique({ where: { code: c.code } }))) await prisma.currency.create({ data: c })
  }

  if ((await prisma.area.count()) === 0) {
    await prisma.area.createMany({ data: ['Beirut', 'Dahieh', 'Jounieh', 'Tripoli', 'Saida', 'Zahle', 'Baabda', 'Aley'].map((name, i) => ({ name, sortOrder: i })) })
  }
  if ((await prisma.goodsType.count()) === 0) {
    await prisma.goodsType.createMany({ data: ['Textiles', 'Electronics', 'Cosmetics', 'Clothes', 'Shoes', 'General'].map((name) => ({ name })) })
  }
  if ((await prisma.airportPort.count()) === 0) {
    await prisma.airportPort.createMany({
      data: [
        { name: 'Istanbul Airport', method: 'AIR' },
        { name: 'Beirut Airport', method: 'AIR' },
        { name: 'Mersin Port', method: 'SEA' },
        { name: 'Tripoli Port', method: 'SEA' },
      ],
    })
  }
  if ((await prisma.pricingRule.count()) === 0) {
    await prisma.pricingRule.createMany({
      data: [
        { method: 'AIR', ratePerKg: '4.50', currencyId: usd.id },
        { method: 'SEA', ratePerKg: '1.20', currencyId: usd.id },
      ],
    })
  }
  for (const [entityKey, prefix, padLength] of SEQUENCES) {
    if (!(await prisma.numberSequence.findUnique({ where: { entityKey } }))) {
      await prisma.numberSequence.create({ data: { entityKey, prefix, padLength, lastValue: 0 } })
    }
  }
  for (const label of ['Turkey Cashbox (USD)', 'Lebanon Cashbox (USD)']) {
    if (!(await prisma.account.findFirst({ where: { type: 'INTERNAL', label } }))) {
      await prisma.account.create({ data: { type: 'INTERNAL', currencyId: usd.id, label } })
    }
  }

  const created: Array<{ email: string; role: string; password: string }> = []
  for (const t of TESTERS) {
    const email = `${t.key}@${domain}`
    if (await prisma.user.findUnique({ where: { email } })) continue
    const password = randomPassword()
    await prisma.user.create({
      data: { name: t.name, email, role: t.role, passwordHash: await argon2.hash(password), mustChangePassword: true },
    })
    created.push({ email, role: t.role, password })
  }

  console.log('Staging reference data is ready (nothing was deleted).')
  if (created.length === 0) {
    console.log('All test accounts already exist; no new passwords were created.')
  } else {
    console.log('\nNEW TEST ACCOUNTS. These passwords are shown ONCE and are stored nowhere. Each must be changed at first sign in.\n')
    for (const c of created) console.log(`${c.role.padEnd(20)} ${c.email.padEnd(40)} ${c.password}`)
    console.log('')
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
