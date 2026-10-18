import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The password of the seeded accounts in the ISOLATED TEST database only (see prisma/seed.ts). There is no default
 * password in the code: it comes from TEST_PASSWORD or SEED_PASSWORD, or from the git-ignored file `.env.isolated`
 * that `scripts/reset-isolated-test-db.ps1` writes. It is not used by any real account, the seed refuses any database
 * not named *_test or *_dev, and the test run refuses to touch any other database.
 */
function fromIsolatedFile(): string | undefined {
  for (const base of [process.cwd(), resolve(process.cwd(), '..')]) {
    const file = resolve(base, '.env.isolated')
    if (!existsSync(file)) continue
    const m = /^SEED_PASSWORD=(.+)$/m.exec(readFileSync(file, 'utf8'))
    if (m) return m[1].trim()
  }
  return undefined
}

const value = process.env.TEST_PASSWORD ?? process.env.SEED_PASSWORD ?? fromIsolatedFile()
if (!value) {
  throw new Error('Set TEST_PASSWORD (or SEED_PASSWORD) to the password of the isolated test accounts, or run scripts/reset-isolated-test-db.ps1 which writes .env.isolated.')
}
export const TEST_PASSWORD: string = value
