import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  console.log('# Dev / test data report (read-only)\n')

  const advanceTests = await prisma.employee.findMany({
    where: { name: { startsWith: 'Advance Test' } },
    select: { id: true, name: true, code: true },
  })
  console.log('## Advance Test employees')
  console.table(advanceTests.length ? advanceTests : [{ note: '(none found)' }])

  const ledgerTests = await prisma.ledgerEntry.findMany({
    where: { description: { contains: 'Test', mode: 'insensitive' } },
    take: 30,
    select: { id: true, description: true, type: true },
  })
  console.log('\n## Ledger entries with "Test" in description (sample)')
  console.table(ledgerTests.length ? ledgerTests : [{ note: '(none)' }])

  const imports = await prisma.importJob.findMany({
    orderBy: { createdAt: 'desc' },
    take: 15,
    select: { id: true, fileName: true, entityType: true, status: true, insertedRows: true },
  })
  console.log('\n## Recent import jobs')
  console.table(imports)

  console.log('\nSafe cleanup: delete by id after backup; do not run on production without approval.')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
