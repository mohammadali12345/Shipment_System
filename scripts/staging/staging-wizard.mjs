#!/usr/bin/env node
/**
 * One guided step that collects everything private for the staging deployment, on YOUR computer only.
 *   node scripts/staging/staging-wizard.mjs
 *
 * It asks (typing is hidden) for:
 *   1. the Supabase "Session pooler" connection string of the staging project,
 *   2. the gate password for the client trial (twice; only its Argon2 hash is saved),
 *   3. a Render API key (so the Render service can be created and filled in for you),
 * saves them in the git-ignored file .env.staging, checks each one, and then opens the Cloudflare login in your browser.
 * Nothing is printed back and nothing is sent anywhere except to Supabase / Render / Cloudflare themselves.
 */
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const argon2 = require('argon2')
const FILE = '.env.staging'

function ask(question, hidden = true) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    if (hidden) {
      const write = rl._writeToOutput
      rl._writeToOutput = function (text) {
        if (text.startsWith(question)) write.call(rl, text)
        else if (text.includes('\n') || text.includes('\r')) write.call(rl, '\n')
      }
    }
    rl.question(question, (answer) => {
      rl.close()
      resolve(answer.trim())
    })
  })
}
const stop = (msg) => {
  console.error(`\nSTOPPED: ${msg}\n`)
  process.exit(1)
}

function readEnv() {
  const out = {}
  if (!existsSync(FILE)) return out
  for (const line of readFileSync(FILE, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line)
    if (m && !line.trim().startsWith('#')) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  return out
}
function save(values) {
  const current = readEnv()
  const next = { ...current, ...values }
  const lines = ['# Staging settings, kept on this computer only (git-ignored). Never share or commit this file.']
  for (const [k, v] of Object.entries(next)) lines.push(`${k}='${String(v).replace(/'/g, '')}'`)
  writeFileSync(FILE, lines.join('\n') + '\n')
}

console.log('Staging setup. Typing is hidden. Press Enter after each item. Nothing is shown again or stored outside .env.staging.\n')
const values = {}
const existing = readEnv()
values.JWT_SECRET = existing.JWT_SECRET && !/GENERATE_|PASTE_/.test(existing.JWT_SECRET) ? existing.JWT_SECRET : randomBytes(48).toString('base64url')
values.CORS_ORIGIN = existing.CORS_ORIGIN && !/PASTE_/.test(existing.CORS_ORIGIN) ? existing.CORS_ORIGIN : 'https://ship-erp-staging.pages.dev'

// 1. Supabase
const rawUrl = await ask('1/3  Paste the Supabase SESSION POOLER connection string (port 5432), then Enter: ')
let url
try {
  url = new URL(rawUrl)
} catch {
  stop('That is not a valid connection string. If the database password contains symbols such as @ # / ?, change the Supabase database password to letters and digits only and copy the string again.')
}
if (!/^postgres(ql)?:$/.test(url.protocol)) stop('The string must start with postgresql:// or postgres://')
if (/YOUR-PASSWORD|\[.*\]/.test(rawUrl)) stop('The string still contains the placeholder [YOUR-PASSWORD]: replace it with your database password.')
if (!url.password) stop('The string has no password in it.')
if (/^(localhost|127\.|0\.0\.0\.0)/.test(url.hostname)) stop('That is a database on this computer. Staging must use the hosted Supabase database.')
if (!/supabase\.(com|co)$/.test(url.hostname)) stop('That host is not a Supabase address.')
if (url.port === '6543') stop('That is the transaction pooler (port 6543). Use the SESSION pooler (port 5432).')
if (url.port && url.port !== '5432') stop(`Unexpected port ${url.port}: the session pooler uses 5432.`)
if (!url.username.startsWith('postgres.')) console.log('Note: the user is not of the form postgres.<project-ref>; continuing.')
url.searchParams.set('sslmode', 'require')
values.DATABASE_URL = url.toString()
values.STAGING_DATABASE_HOST = url.hostname.toLowerCase()
console.log(`     OK: Supabase host ${url.hostname}\n`)

// 2. Gate password
const gate = await ask('2/3  Choose the GATE PASSWORD for the client trial (at least 16 characters), then Enter: ')
const again = await ask('     Type it again: ')
if (gate !== again) stop('The two entries differ.')
if (gate.length < 16 || new Set(gate).size < 8) stop('Too weak: use at least 16 characters with a good mix (for example four random words and a number).')
values.STAGING_GATE_PASSWORD_HASH = await argon2.hash(gate)
console.log('     OK: only the hash is saved; remember the password yourself (you will give it to your client).\n')

// 3. Render API key
const key = await ask('3/3  Paste your RENDER API KEY (Render: Account Settings -> API Keys -> Create), then Enter: ')
if (!/^rnd_[A-Za-z0-9]{10,}$/.test(key)) stop('That does not look like a Render API key (it starts with rnd_).')
const res = await fetch('https://api.render.com/v1/owners?limit=5', { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } }).catch(() => null)
if (!res || !res.ok) stop('Render did not accept that key. Create a new one and try again.')
const owners = await res.json()
const owner = owners[0]?.owner
if (!owner) stop('That key has no Render workspace.')
values.RENDER_API_KEY = key
values.RENDER_OWNER_ID = owner.id
console.log(`     OK: Render workspace "${owner.name}"\n`)

save(values)
console.log(`Saved to ${FILE} (git-ignored).\n`)

// Cloudflare login (opens your browser; approve it there)
const candidates = ['C:/Users/Moham/Desktop/tools-wrangler/node_modules/.bin/wrangler.cmd', 'wrangler']
const wrangler = candidates.find((c) => c === 'wrangler' || existsSync(c))
console.log('Opening the Cloudflare login in your browser: sign in (or create a free account) and press Allow...')
const login = spawnSync(wrangler, ['login'], { stdio: 'inherit', shell: true })
if (login.status !== 0) console.log('The Cloudflare login did not finish. Run this script again, or tell Claude.')
else console.log('\nCloudflare login done.')
console.log('\nAll set. Go back to Claude and write: wizard done')
