/**
 * Wipe development/demo business data; preserve users, settings, master data, INTERNAL cashboxes.
 *
 * Usage (from repo root, .env loaded):
 *   npx tsx server/scripts/clean-dev-business-data.ts              # inspect only
 *   npx tsx server/scripts/clean-dev-business-data.ts --execute    # after backup
 */
import { PrismaClient } from '@prisma/client'
import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.resolve(__dirname, '../../.env') })

const prisma = new PrismaClient()
const EXECUTE = process.argv.includes('--execute')
const FORCE = process.argv.includes('--force')
/** Required when inspect finds customers that are not seed/integration/E2E patterns (may be real). */
const CONFIRM_WIPE_UNCERTAIN = process.argv.includes('--confirm-wipe-uncertain')

const SEED_CUSTOMER_NAMES = new Set([
  'Ahmad Khoury', 'Sara Haddad', 'Omar Fadel', 'Layla Mansour', 'Karim Nassar',
  'Maya Gemayel', 'Hassan Saad', 'Nour Abou', 'Rami Zein', 'Dina Mourad',
  'Fadi Chamoun', 'Yara Karam', 'Walid Issa', 'Nada Saliba', 'Samir Aoun',
  'Rita Farhat', 'George Njeim', 'Lina Daher', 'Tarek Hamdan', 'Mira Saab',
])

const SEED_MERCHANT_NAMES = new Set([
  'Laleli Textiles', 'Moda Istanbul', 'Beirut Imports', 'Sea Freight Co',
  'Electro Turkey', 'Cosmo Supply', 'Hamra Trading', 'Port Merchants',
])

const DEV_USER_EMAILS = new Set([
  'owner@dev.shiperp.local',
  'admin@dev.shiperp.local',
  'turkey@dev.shiperp.local',
  'lebanon@dev.shiperp.local',
  'finance@dev.shiperp.local',
  'driver@dev.shiperp.local',
])

function isTestCustomerName(name: string, code?: string): boolean {
  if (SEED_CUSTOMER_NAMES.has(name)) return true
  const n = name.trim()
  const c = code?.trim() ?? ''
  if (/^E2E\b/i.test(n) || n.includes('E2E ')) return true
  if (n.startsWith('Draft Cust ') || n.startsWith('Ctx Draft ')) return true
  if (n.startsWith('Collection Test') || n.startsWith('Detail ') || n.startsWith('Outstanding ')) return true
  if (/^K18\b/i.test(n) || n.startsWith('Transfer B ')) return true
  if (/^No Queue\b/i.test(n)) return true
  if (n.startsWith('E2E Biz Cust ') || n.startsWith('E2E Import ') || n.startsWith('E2E Offline Cust ')) return true
  if (n.startsWith('E2E Rcv Cust ') || n.startsWith('E2E Dep Cust ') || n.startsWith('E2E Auth Cust ')) return true
  if (n.startsWith('E2E MultiTab ')) return true
  if (n.startsWith('Workflow Customer ') || n.startsWith('Clear ') || n.startsWith('Ship ')) return true
  if (n.startsWith('Committed ') || n.startsWith('Offline Idem ') || n.startsWith('Retry Idem ')) return true
  if (n.startsWith('Transfer A ') || n.startsWith('Transfer TRY ') || n.startsWith('L Rate ')) return true
  if (n.startsWith('DebugRcv ') || n === 'Bundle Offer' || n === 'sasd') return true
  if (/^C-WF-|^C-CLR-|^C-SHP-|^C-TRF-|^C-L-/i.test(c)) return true
  return false
}

function isUnsafeDatabaseUrl(url: string | undefined): boolean {
  if (!url) return true
  const lower = url.toLowerCase()
  return lower.includes('prod') || lower.includes('production') || lower.includes('live')
}

type Counts = Record<string, number>

async function countAll(): Promise<Counts> {
  const keys = {
    customers: prisma.customer.count(),
    merchants: prisma.merchant.count(),
    employees: prisma.employee.count(),
    drivers: prisma.driver.count(),
    receivings: prisma.receiving.count(),
    shipments: prisma.shipment.count(),
    loads: prisma.load.count(),
    deliveries: prisma.delivery.count(),
    collections: prisma.collection.count(),
    ledgerEntries: prisma.ledgerEntry.count(),
    expenses: prisma.expense.count(),
    settlements: prisma.settlement.count(),
    transfers: prisma.transfer.count(),
    importJobs: prisma.importJob.count(),
    auditLogs: prisma.auditLog.count(),
    accounts: prisma.account.count(),
    internalAccounts: prisma.account.count({ where: { type: 'INTERNAL' } }),
    users: prisma.user.count(),
  }
  const entries = await Promise.all(Object.entries(keys).map(async ([k, p]) => [k, await p]))
  return Object.fromEntries(entries) as Counts
}

async function inspectUncertainRecords(): Promise<string[]> {
  const warnings: string[] = []
  const customers = await prisma.customer.findMany({ select: { id: true, name: true, code: true } })
  for (const c of customers) {
    if (!isTestCustomerName(c.name, c.code)) {
      warnings.push(`Uncertain customer (not seed/E2E pattern): ${c.code} ${c.name}`)
    }
  }
  const merchants = await prisma.merchant.findMany({ select: { name: true, code: true } })
  for (const m of merchants) {
    if (!SEED_MERCHANT_NAMES.has(m.name) && !/test|e2e/i.test(m.name)) {
      warnings.push(`Uncertain merchant: ${m.code} ${m.name}`)
    }
  }
  const users = await prisma.user.findMany({ select: { email: true } })
  for (const u of users) {
    if (!DEV_USER_EMAILS.has(u.email) && !u.email.endsWith('@dev.shiperp.local')) {
      warnings.push(`Non-dev user email (will keep): ${u.email}`)
    }
    if (u.email.includes('turkey.custom.') || u.email.startsWith('E2E')) {
      warnings.push(`Test user to remove: ${u.email}`)
    }
  }
  return warnings
}

async function executeCleanup(): Promise<Counts> {
  const driverUser = await prisma.user.findUnique({ where: { email: 'driver@dev.shiperp.local' } })
  if (!driverUser) throw new Error('driver@dev.shiperp.local not found — aborting.')

  await prisma.$transaction(async (tx) => {
    await tx.auditLog.deleteMany({})
    await tx.importIssue.deleteMany({})
    await tx.importJob.deleteMany({})
    await tx.collection.deleteMany({})
    await tx.ledgerEntry.deleteMany({})
    await tx.settlement.deleteMany({})
    await tx.transfer.deleteMany({})
    await tx.expense.deleteMany({})
    await tx.delivery.deleteMany({})
    await tx.shipment.deleteMany({})
    await tx.receiving.deleteMany({})
    await tx.load.deleteMany({})

    await tx.account.deleteMany({ where: { type: { not: 'INTERNAL' } } })

    await tx.user.updateMany({ data: { driverId: null }, where: { driverId: { not: null } } })
    await tx.driverArea.deleteMany({})
    await tx.driver.deleteMany({})

    await tx.employee.deleteMany({})
    await tx.merchant.deleteMany({})
    await tx.customer.deleteMany({})

    await tx.user.deleteMany({
      where: {
        email: { notIn: [...DEV_USER_EMAILS] },
      },
    })

    const usd = await tx.currency.findFirst({ where: { code: 'USD' } })
    if (!usd) throw new Error('USD currency missing')

    const driver = await tx.driver.create({
      data: {
        code: 'DRV-001',
        name: 'Dev Driver',
        phone: '+961 70000000',
        status: 'ACTIVE',
      },
    })
    await tx.account.create({
      data: { type: 'DRIVER', driverId: driver.id, currencyId: usd.id },
    })
    await tx.user.update({
      where: { id: driverUser.id },
      data: { driverId: driver.id },
    })

    await tx.numberSequence.updateMany({ data: { lastValue: 0 } })
    await tx.numberSequence.update({
      where: { entityKey: 'driver' },
      data: { lastValue: 1 },
    })
  }, { timeout: 120_000 })

  return countAll()
}

async function main() {
  console.log(`# Clean dev business data (${EXECUTE ? 'EXECUTE' : 'INSPECT ONLY'})\n`)

  if (isUnsafeDatabaseUrl(process.env.DATABASE_URL) && !FORCE) {
    console.error('Refusing: DATABASE_URL looks like production.')
    process.exit(1)
  }

  const before = await countAll()
  console.log('## Counts before')
  console.table(before)

  const warnings = await inspectUncertainRecords()
  const blocking = warnings.filter((w) => w.startsWith('Uncertain'))
  if (blocking.length) {
    console.error('\n## Uncertain records (may be real client data):')
    blocking.forEach((w) => console.error(' -', w))
    if (!EXECUTE || !CONFIRM_WIPE_UNCERTAIN) {
      console.error('\nSTOP: Re-run with --execute --confirm-wipe-uncertain only if you intend to delete these too.')
      process.exit(1)
    }
    console.error('\n## Proceeding: --confirm-wipe-uncertain (full business wipe)\n')
  }
  if (warnings.length) {
    console.log('\n## Notes')
    warnings.forEach((w) => console.log(' -', w))
  }

  console.log('\n## Categories to clean (all business + ledger; keep users/settings/master/INTERNAL accounts)')
  console.log(JSON.stringify(before, null, 2))

  if (!EXECUTE) {
    console.log('\nRe-run with --execute after backup.')
    return
  }

  const after = await executeCleanup()
  console.log('\n## Counts after')
  console.table(after)

  const seq = await prisma.numberSequence.findMany({ orderBy: { entityKey: 'asc' } })
  console.log('\n## Number sequences (lastValue; next = lastValue+1)')
  console.table(seq.map((s) => ({ entityKey: s.entityKey, prefix: s.prefix, pad: s.padLength, lastValue: s.lastValue })))
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
