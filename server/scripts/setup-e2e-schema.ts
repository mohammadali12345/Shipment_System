import { PrismaClient } from '@prisma/client'
import { execSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCHEMA = 'e2e_isolated'

function buildE2eUrl(businessUrl: string): string {
  const [base, query = ''] = businessUrl.split('?')
  const params = new URLSearchParams(query)
  params.set('schema', SCHEMA)
  return `${base}?${params.toString()}`
}

async function main() {
  const businessUrl = process.env.DATABASE_URL
  if (!businessUrl) throw new Error('DATABASE_URL required')
  if (businessUrl.includes(`schema=${SCHEMA}`)) {
    throw new Error(`Refusing: already on ${SCHEMA} schema`)
  }

  const business = new PrismaClient({ datasources: { db: { url: businessUrl } } })
  const beforeCustomers = await business.customer.count()
  console.log(`public (business) customer count before: ${beforeCustomers}`)

  await business.$executeRawUnsafe(`CREATE SCHEMA IF NOT EXISTS "${SCHEMA}"`)
  const schemas = await business.$queryRaw<Array<{ schema_name: string }>>`
    SELECT schema_name FROM information_schema.schemata WHERE schema_name = ${SCHEMA}
  `
  console.log('schema ready:', schemas[0]?.schema_name === SCHEMA)

  await business.$disconnect()

  const e2eUrl = buildE2eUrl(businessUrl)
  console.log('E2E_DATABASE_URL=' + e2eUrl.replace(/:[^:@]+@/, ':***@'))

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  execSync('npx prisma migrate deploy', {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: e2eUrl },
  })
  execSync('npx tsx prisma/seed.ts', {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: e2eUrl },
  })

  const e2e = new PrismaClient({ datasources: { db: { url: e2eUrl } } })
  const e2eCustomers = await e2e.customer.count()
  const afterBusiness = new PrismaClient({ datasources: { db: { url: businessUrl } } })
  const afterCustomers = await afterBusiness.customer.count()
  console.log(`e2e_isolated customer count after seed: ${e2eCustomers}`)
  console.log(`public (business) customer count after: ${afterCustomers}`)
  if (beforeCustomers !== afterCustomers) {
    throw new Error('Business schema customer count changed — isolation failed')
  }
  await e2e.$disconnect()
  await afterBusiness.$disconnect()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
