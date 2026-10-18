/**
 * Development-only test data cleanup (dry-run by default).
 *
 * Usage:
 *   npx tsx server/scripts/cleanup-dev-test-data.ts           # dry-run
 *   npx tsx server/scripts/cleanup-dev-test-data.ts --execute # destructive (refuses unsafe targets)
 */
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

const EXECUTE = process.argv.includes('--execute')
const FORCE = process.argv.includes('--force')

const TEST_CUSTOMER_PREFIXES = ['E2E ', 'Draft Cust ', 'Ctx Draft ', 'E2E Offline', 'E2E Rcv', 'E2E Dep', 'E2E Auth', 'E2E MultiTab', 'No Queue ', 'E2E Q Restart', 'E2E Draft Clear', 'E2E Fail Keep']
const TEST_EMPLOYEE_PREFIX = 'Advance Test'

function isUnsafeDatabaseUrl(url: string | undefined): boolean {
  if (!url) return true
  const lower = url.toLowerCase()
  if (lower.includes('prod') || lower.includes('production') || lower.includes('live')) return true
  return false
}

function matchesTestCustomer(name: string): boolean {
  return TEST_CUSTOMER_PREFIXES.some((p) => name.startsWith(p)) || name.includes('E2E ')
}

async function main() {
  const dbUrl = process.env.DATABASE_URL
  console.log(`# Dev test-data cleanup (${EXECUTE ? 'EXECUTE' : 'DRY-RUN'})\n`)

  if (isUnsafeDatabaseUrl(dbUrl) && !FORCE) {
    console.error('Refusing: DATABASE_URL looks like production (use --force only on a verified dev DB).')
    process.exit(1)
  }

  if (process.env.NODE_ENV === 'production' && !FORCE) {
    console.error('Refusing: NODE_ENV=production. Set NODE_ENV=development or pass --force on a dev database.')
    process.exit(1)
  }

  const testEmployees = await prisma.employee.findMany({
    where: { name: { startsWith: TEST_EMPLOYEE_PREFIX } },
    select: { id: true, name: true, code: true },
  })

  const testCustomers = await prisma.customer.findMany({
    where: {
      OR: TEST_CUSTOMER_PREFIXES.map((p) => ({ name: { startsWith: p } })),
    },
    select: { id: true, name: true, code: true },
  })

  const extraE2E = await prisma.customer.findMany({
    where: { name: { contains: 'E2E' } },
    select: { id: true, name: true, code: true },
  })
  const customerIds = new Map<string, { id: string; name: string; code: string }>()
  for (const c of [...testCustomers, ...extraE2E]) {
    if (matchesTestCustomer(c.name)) customerIds.set(c.id, c)
  }

  const customers = [...customerIds.values()]

  console.log('## Would remove employees')
  console.table(testEmployees.length ? testEmployees : [{ note: '(none)' }])

  console.log('\n## Would remove customers (test-generated names only)')
  console.table(customers.length ? customers : [{ note: '(none)' }])

  if (customers.length) {
    const ids = customers.map((c) => c.id)
    const receivings = await prisma.receiving.count({ where: { customerId: { in: ids } } })
    const shipments = await prisma.shipment.count({ where: { customerId: { in: ids } } })
    const deliveries = await prisma.delivery.count({ where: { customerId: { in: ids } } })
    console.log(`\nDependent rows: receivings=${receivings}, shipments=${shipments}, deliveries=${deliveries}`)
    console.log(
      'Note: full cascade delete is NOT implemented — manual review required before deleting customers with operational history.',
    )
  }

  if (!EXECUTE) {
    console.log('\nDry-run complete. Re-run with --execute after backup to delete listed employees only.')
    console.log('Customer deletion is blocked until explicit cascade rules are approved.')
    return
  }

  if (customers.length > 0) {
    console.error('\nRefusing --execute for customers: use targeted SQL after backup or extend this script with approved cascades.')
    process.exit(1)
  }

  if (testEmployees.length === 0) {
    console.log('Nothing to delete.')
    return
  }

  for (const emp of testEmployees) {
    const account = await prisma.account.findFirst({ where: { employeeId: emp.id }, select: { id: true } })
    if (account) {
      const entries = await prisma.ledgerEntry.count({ where: { accountId: account.id } })
      if (entries > 0) {
        console.error(`Refusing: employee ${emp.code} has ${entries} ledger row(s). Clean manually first.`)
        process.exit(1)
      }
    }
  }

  const deleted = await prisma.employee.deleteMany({
    where: { id: { in: testEmployees.map((e) => e.id) } },
  })
  console.log(`Deleted ${deleted.count} test employee(s).`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
