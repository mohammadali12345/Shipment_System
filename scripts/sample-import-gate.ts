/**
 * Phase I.5 gate — enforces backup + preview-only unless explicitly committing a small sample.
 *
 * Usage:
 *   npx tsx scripts/sample-import-gate.ts --check-backup ./backups/foo.dump
 *   npx tsx scripts/sample-import-gate.ts --preview-only --max-rows 50
 *
 * Actual API calls remain via Import UI or /api/imports; this script documents and validates prerequisites.
 */
import fs from 'node:fs/promises'

const args = process.argv.slice(2)
const previewOnly = args.includes('--preview-only')
const maxRows = Number(args[args.indexOf('--max-rows') + 1] ?? 50)
const backupIdx = args.indexOf('--check-backup')
const backupPath = backupIdx >= 0 ? args[backupIdx + 1] : undefined

async function main() {
  if (!backupPath) {
    console.error('Missing --check-backup <path> (pg_dump file). See docs/POSTGRES_BACKUP_RESTORE.md')
    process.exit(1)
  }
  try {
    await fs.access(backupPath)
  } catch {
    console.error(`Backup not found: ${backupPath}`)
    process.exit(1)
  }
  const stat = await fs.stat(backupPath)
  console.log(`Backup OK: ${backupPath} (${stat.size} bytes, mtime ${stat.mtime.toISOString()})`)
  console.log(`Mode: ${previewOnly ? 'PREVIEW ONLY' : 'SAMPLE COMMIT (requires explicit approval)'}`)
  console.log(`Max sample rows per entity: ${maxRows}`)
  if (!previewOnly) {
    console.warn('Sample commit must use ImportJob validate → commit with row subset in mapping metadata.')
  }
  console.log('Record this run in docs/sample-migration-log.md')
}

main()
