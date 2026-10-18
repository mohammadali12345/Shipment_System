import { config as loadEnv } from 'dotenv'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

const serverDir = resolve(import.meta.dirname, '../..')
const rootEnv = resolve(serverDir, '../.env')
const localEnv = resolve(serverDir, '.env')

if (existsSync(rootEnv)) {
  loadEnv({ path: rootEnv })
} else if (existsSync(localEnv)) {
  loadEnv({ path: localEnv })
}

// Tests that do not use the database (pure rules, the staging gate, the configuration checks) must also run on a clean
// checkout with no .env file: give the settings a harmless placeholder so the configuration can be loaded.
// Integration runs never get a fake database address (they refuse to start without the isolated test database).
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-placeholder-jwt-secret-0123456789abcdef'
if (!process.env.DATABASE_URL && process.env.RUN_DB_INTEGRATION !== '1') process.env.DATABASE_URL = 'postgresql://user:pw@localhost:5432/ship_erp_test'
