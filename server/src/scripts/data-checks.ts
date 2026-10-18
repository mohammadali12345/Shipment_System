/**
 * Runs the read-only data checks and prints a short report. Safe to run against any database: it only reads.
 * Exit code 1 when a check that needs fixing (ERROR) finds something, so a nightly job can alert on it.
 *   npm run data-checks --prefix server
 */
import { PrismaClient } from '@prisma/client'
import { runDataChecks } from '../services/finance/dataChecks.js'

const prisma = new PrismaClient()
try {
  const result = await runDataChecks(prisma)
  console.log(`Data checks ${result.ranAt}: ${result.summary.errors} to fix, ${result.summary.warnings} to look at, ${result.summary.info} for information.`)
  for (const c of result.checks) {
    console.log(`${c.count === 0 ? 'OK     ' : c.severity.padEnd(7)} ${c.title}${c.count ? ` (${c.count})` : ''}`)
    for (const ex of c.examples) console.log(`          ${Object.entries(ex).map(([k, v]) => `${k}: ${v}`).join(' · ')}`)
  }
  process.exitCode = result.summary.errors > 0 ? 1 : 0
} finally {
  await prisma.$disconnect()
}
