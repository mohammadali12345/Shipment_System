#!/usr/bin/env node
/**
 * Sets up the STAGING database (Supabase) from a trusted computer. Never run by the hosted service itself.
 *
 *   node scripts/staging/setup-database.mjs --init          creates .env.staging (git-ignored) with a fresh random JWT_SECRET
 *   node scripts/staging/setup-database.mjs --check         only checks the settings and the connection
 *   node scripts/staging/setup-database.mjs                 applies the migrations and the staging seed (reference data + test accounts)
 *   node scripts/staging/setup-database.mjs --with-demo     ... and also the sample (demo) business data
 *   node scripts/staging/setup-database.mjs --reset         wipes ALL staging data first (then seeds again)
 *
 * Safety: refuses a database on this computer, refuses the host of the real database in .env, refuses anything that is
 * not confirmed as the staging database (STAGING_DATABASE_HOST), and the seeds repeat these checks themselves.
 * The passwords of the new test accounts are written to staging-credentials.local.txt (git-ignored), never printed:
 * copy them to your password manager, then delete that file.
 */
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

const args = new Set(process.argv.slice(2))
const FILE = '.env.staging'
const CREDS = 'staging-credentials.local.txt'

function parse(text) {
  const out = {}
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line)
    if (!m || line.trim().startsWith('#')) continue
    out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  return out
}
const fail = (msg) => {
  console.error(`\nSTOPPED: ${msg}\n`)
  process.exit(1)
}

if (args.has('--init')) {
  if (existsSync(FILE)) fail(`${FILE} already exists; edit it by hand (it is never overwritten).`)
  writeFileSync(
    FILE,
    [
      '# Staging settings, kept on your computer only (git-ignored). Copy the same values into the Render dashboard.',
      '# DATABASE_URL: Supabase -> Connect -> Session pooler (port 5432), user prisma.<project-ref>',
      "DATABASE_URL='PASTE_THE_SUPABASE_SESSION_POOLER_URL_HERE'",
      '# STAGING_DATABASE_HOST: the host part of DATABASE_URL, exactly (for example aws-0-eu-west-1.pooler.supabase.com)',
      'STAGING_DATABASE_HOST=PASTE_THE_HOST_HERE',
      `JWT_SECRET=${randomBytes(48).toString('base64url')}`,
      '# CORS_ORIGIN: the exact https address of the Cloudflare Pages site, no trailing slash',
      'CORS_ORIGIN=https://ship-erp-staging.pages.dev',
      '# STAGING_GATE_PASSWORD_HASH is added by: node scripts/staging/make-gate-hash.mjs',
      '',
    ].join('\n'),
  )
  console.log(`Created ${FILE} with a new random JWT_SECRET. Now open it, paste the Supabase URL and host, then run: node scripts/staging/make-gate-hash.mjs`)
  process.exit(0)
}

if (!existsSync(FILE)) fail(`${FILE} is missing. Run: node scripts/staging/setup-database.mjs --init`)
const cfg = parse(readFileSync(FILE, 'utf8'))
for (const key of ['DATABASE_URL', 'STAGING_DATABASE_HOST', 'JWT_SECRET', 'CORS_ORIGIN', 'STAGING_GATE_PASSWORD_HASH']) {
  if (!cfg[key] || /PASTE_|GENERATE_/.test(cfg[key])) fail(`${key} is not filled in ${FILE}.`)
}
let url
try {
  url = new URL(cfg.DATABASE_URL)
} catch {
  fail('DATABASE_URL is not a valid address.')
}
const host = url.hostname.toLowerCase()
if (/^(localhost|127\.|0\.0\.0\.0|\[?::1\]?$)/.test(host)) fail('This is a database on this computer. Staging must use the hosted Supabase database.')
if (host !== cfg.STAGING_DATABASE_HOST.trim().toLowerCase()) fail('STAGING_DATABASE_HOST must equal the host of DATABASE_URL exactly.')
if (existsSync('.env')) {
  const real = parse(readFileSync('.env', 'utf8')).DATABASE_URL
  try {
    if (real && new URL(real).hostname.toLowerCase() === host && new URL(real).pathname === url.pathname) fail('DATABASE_URL points to the same database as the real one in .env.')
  } catch {
    /* the local file has no readable address */
  }
}
if (!/supabase\.(co|com)$/.test(host)) console.warn(`Note: ${host} does not look like Supabase; continuing because you confirmed it as the staging host.`)
if (!url.searchParams.has('sslmode')) url.searchParams.set('sslmode', 'require')

const env = {
  ...process.env,
  ...cfg,
  DATABASE_URL: url.toString(),
  APP_ENV: 'staging',
  NODE_ENV: 'production',
  COOKIE_SECURE: 'true',
  // The hosted database is far away: give every money transaction of the seeding plenty of time.
  DB_TRANSACTION_TIMEOUT_MS: '300000',
}
const run = (label, command, commandArgs, capture) => {
  console.log(`\n== ${label}`)
  const res = spawnSync(command, commandArgs, { env, shell: process.platform === 'win32', stdio: capture ? ['inherit', 'pipe', 'inherit'] : 'inherit', encoding: 'utf8' })
  if (res.status !== 0) fail(`${label} failed.`)
  return res.stdout ?? ''
}
const saveCredentials = (out) => {
  const lines = out.split(/\r?\n/).filter((l) => /@/.test(l) && /\s\S{16,}$/.test(l))
  if (lines.length) {
    appendFileSync(CREDS, lines.join('\n') + '\n')
    console.log(`${lines.length} new test account(s): the passwords were saved in ${CREDS} (git-ignored). Copy them to your password manager, then delete that file.`)
  }
  const rest = out.split(/\r?\n/).filter((l) => !lines.includes(l) && !/NEW TEST ACCOUNT/.test(l)).join('\n').trim()
  if (rest) console.log(rest)
}

if (args.has('--check')) {
  run('Checking the connection and the migrations', 'npx', ['prisma', 'migrate', 'status'])
  console.log('\nSettings look right and the staging database answered.')
  process.exit(0)
}
if (args.has('--reset')) {
  if (!args.has('--yes-wipe-staging')) fail('--reset deletes ALL staging data. Add --yes-wipe-staging to confirm.')
  env.CONFIRM_STAGING_RESET = 'wipe-all-staging-data' // given only because both flags were typed on purpose
  run('Wiping all staging data', 'npx', ['tsx', 'prisma/reset-staging.ts'])
}
run('Applying the migrations', 'npx', ['prisma', 'migrate', 'deploy'])
saveCredentials(run('Staging seed (reference data and test accounts)', 'npx', ['tsx', 'prisma/seed-staging.ts'], true))
if (args.has('--with-demo')) saveCredentials(run('Sample (demo) business data', 'npx', ['tsx', 'prisma/seed-staging-demo.ts'], true))
console.log('\nDone. Check the result with: node scripts/staging/setup-database.mjs --check')
