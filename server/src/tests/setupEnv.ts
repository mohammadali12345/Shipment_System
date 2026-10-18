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
