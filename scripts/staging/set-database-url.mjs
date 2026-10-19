#!/usr/bin/env node
/**
 * Saves the Supabase SESSION POOLER connection string in the git-ignored file .env.staging (typing is hidden, nothing is
 * printed), checks it, and also saves the matching STAGING_DATABASE_HOST.
 *   node scripts/staging/set-database-url.mjs
 * It does NOT connect to the database and changes nothing in it.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const FILE = '.env.staging'
const stop = (msg) => {
  console.error(`\nSTOPPED: ${msg}\n`)
  process.exit(1)
}
if (!existsSync(FILE)) stop('.env.staging does not exist. Run: node scripts/staging/setup-database.mjs --init')

const question = 'Paste the Supabase SESSION POOLER connection string (port 5432) with your database password, then Enter: '
const raw = await new Promise((resolve) => {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
  const write = rl._writeToOutput
  rl._writeToOutput = function (text) {
    if (text.startsWith(question)) write.call(rl, text)
    else if (text.includes('\n') || text.includes('\r')) write.call(rl, '\n')
  }
  rl.question(question, (a) => {
    rl.close()
    resolve(a.trim())
  })
})

let url
try {
  url = new URL(raw)
} catch {
  stop('That is not a valid connection string. If the database password contains symbols such as @ # / ?, reset the Supabase database password to letters and digits only and copy the string again.')
}
if (!/^postgres(ql)?:$/.test(url.protocol)) stop('The string must start with postgresql:// or postgres://')
if (/YOUR-PASSWORD|\[.*\]/.test(raw)) stop('The string still contains the placeholder [YOUR-PASSWORD]: replace it (brackets included) with your real database password.')
if (!url.password) stop('The string has no password in it.')
if (/^(localhost|127\.|0\.0\.0\.0)/.test(url.hostname)) stop('That is a database on this computer. Staging must use the hosted Supabase database.')
if (!/supabase\.(com|co)$/.test(url.hostname)) stop('That host is not a Supabase address.')
if (url.port === '6543') stop('That is the transaction pooler (port 6543). Use the SESSION pooler (port 5432).')
if (url.port && url.port !== '5432') stop(`Unexpected port ${url.port}: the session pooler uses 5432.`)
if (!url.username.startsWith('postgres.')) console.log('Note: the user is not of the form postgres.<project-ref>; continuing.')
url.searchParams.set('sslmode', 'require')

const values = { DATABASE_URL: url.toString(), STAGING_DATABASE_HOST: url.hostname.toLowerCase() }
let text = readFileSync(FILE, 'utf8')
for (const [k, v] of Object.entries(values)) {
  const line = `${k}='${v.replace(/'/g, '')}'`
  text = new RegExp(`^${k}=.*$`, 'm').test(text) ? text.replace(new RegExp(`^${k}=.*$`, 'm'), () => line) : text.replace(/\n?$/, '\n') + line + '\n'
}
writeFileSync(FILE, text)
console.log(`Saved DATABASE_URL and STAGING_DATABASE_HOST (${url.hostname}) in ${FILE}. Nothing was shown or sent anywhere.`)
