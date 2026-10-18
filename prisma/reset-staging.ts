import { PrismaClient } from '@prisma/client'
import { assertStagingDatabase } from './stagingSupport.js'

const prisma = new PrismaClient()

/**
 * Wipes EVERY record of the STAGING database (the schema and the migration history stay), so the trial can start again
 * from nothing. Afterwards run the staging seed and the demo seed again (new test accounts get new passwords).
 *
 * Safety: it refuses unless APP_ENV=staging and the database is confirmed as the staging one (see stagingSupport.ts),
 * never touches a database on this computer, and needs this exact confirmation in the environment:
 *     CONFIRM_STAGING_RESET=wipe-all-staging-data
 */
async function main() {
  assertStagingDatabase('Staging reset')
  if (process.env.CONFIRM_STAGING_RESET !== 'wipe-all-staging-data') {
    throw new Error('Staging reset refused: set CONFIRM_STAGING_RESET=wipe-all-staging-data to confirm that ALL staging data may be deleted.')
  }
  const tables = (await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename)
  if (tables.length === 0) throw new Error('Staging reset refused: no tables found (are the migrations applied?).')
  const users = await prisma.user.count()
  const customers = await prisma.customer.count()
  // The migrations create the built-in expense categories; keep them (the tables are wiped, these rows are put back).
  const keep = (await prisma.$queryRawUnsafe<Array<{ j: string }>>(`SELECT row_to_json(t)::text AS j FROM "expense_categories" t`)).map((r) => r.j)
  const list = tables.map((t) => `"${t}"`).join(', ')
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`)
  if (keep.length) await prisma.$executeRawUnsafe(`INSERT INTO "expense_categories" SELECT * FROM json_populate_recordset(null::"expense_categories", $1::json)`, '[' + keep.join(',') + ']')
  console.log(`Staging data wiped: ${tables.length} tables emptied (it had ${users} accounts and ${customers} customers). Run the staging seed and the demo seed next.`)
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
