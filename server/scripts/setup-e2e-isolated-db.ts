/**
 * Creates an isolated PostgreSQL database for E2E / integration tests.
 * Never touches data in the primary DATABASE_URL database except reading its name for verification.
 */
import { PrismaClient } from '@prisma/client'

const E2E_DB_NAME = 'ship_erp_e2e_isolated'

function parseDbName(url: string): string {
  const m = url.match(/\/([^/?]+)(\?|$)/)
  if (!m) throw new Error('Could not parse database name from DATABASE_URL')
  return m[1]
}

function postgresAdminUrl(url: string): string {
  const name = parseDbName(url)
  return url.replace(`/${name}`, '/postgres')
}

function e2eUrl(url: string): string {
  const name = parseDbName(url)
  return url.replace(`/${name}`, `/${E2E_DB_NAME}`)
}

async function main() {
  const businessUrl = process.env.DATABASE_URL
  if (!businessUrl) {
    console.error('DATABASE_URL is required')
    process.exit(1)
  }

  const businessDb = parseDbName(businessUrl)
  if (businessDb === E2E_DB_NAME) {
    console.error(`Refusing: DATABASE_URL already points at ${E2E_DB_NAME}`)
    process.exit(1)
  }

  const business = new PrismaClient({ datasources: { db: { url: businessUrl } } })

  const beforeCount = await business.customer.count()
  console.log(`Primary database: ${businessDb}`)
  console.log(`Primary customer count (read-only): ${beforeCount}`)

  const exists = await business.$queryRaw<Array<{ exists: boolean }>>`
    SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname = ${E2E_DB_NAME}) AS exists
  `
  if (!exists[0]?.exists) {
    let created = false
    try {
      await business.$executeRawUnsafe(`CREATE DATABASE "${E2E_DB_NAME}"`)
      created = true
      console.log(`Created database ${E2E_DB_NAME}`)
    } catch {
      const admin = new PrismaClient({ datasources: { db: { url: postgresAdminUrl(businessUrl) } } })
      try {
        await admin.$executeRawUnsafe(`CREATE DATABASE "${E2E_DB_NAME}"`)
        created = true
        console.log(`Created database ${E2E_DB_NAME} (via postgres admin)`)
      } finally {
        await admin.$disconnect()
      }
    }
    if (!created) {
      throw new Error(`Could not create ${E2E_DB_NAME}; grant CREATEDB or create the database manually.`)
    }
  } else {
    console.log(`Database ${E2E_DB_NAME} already exists`)
  }

  await business.$disconnect()

  console.log('E2E_DATABASE_URL=' + e2eUrl(businessUrl))
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
