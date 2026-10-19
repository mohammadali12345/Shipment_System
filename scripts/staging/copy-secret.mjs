#!/usr/bin/env node
/**
 * Copies ONE value from the git-ignored file .env.staging to your clipboard WITHOUT showing it, so you can paste it into
 * the hosting dashboard (Render). The clipboard is emptied after 60 seconds (or when you press Enter).
 *   node scripts/staging/copy-secret.mjs JWT_SECRET
 *   node scripts/staging/copy-secret.mjs STAGING_GATE_PASSWORD_HASH
 * Allowed names: JWT_SECRET, STAGING_GATE_PASSWORD_HASH, DATABASE_URL, STAGING_DATABASE_HOST, CORS_ORIGIN.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const ALLOWED = ['JWT_SECRET', 'STAGING_GATE_PASSWORD_HASH', 'DATABASE_URL', 'STAGING_DATABASE_HOST', 'CORS_ORIGIN']
const name = process.argv[2]
const stop = (msg) => {
  console.error(`\nSTOPPED: ${msg}\n`)
  process.exit(1)
}
if (!ALLOWED.includes(name)) stop(`Give one of: ${ALLOWED.join(', ')}`)
if (!existsSync('.env.staging')) stop('.env.staging does not exist yet. Run: node scripts/staging/setup-database.mjs --init')

let value = ''
for (const line of readFileSync('.env.staging', 'utf8').split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line)
  if (m && m[1] === name && !line.trim().startsWith('#')) value = m[2].replace(/^(['"])(.*)\1$/, '$2')
}
if (!value || /PASTE_|GENERATE_|YOUR-PASSWORD/.test(value)) stop(`${name} is not filled in .env.staging yet.`)

const setClipboard = (text) => {
  if (process.platform === 'win32') return spawnSync('clip', { input: text, shell: true }).status === 0
  if (process.platform === 'darwin') return spawnSync('pbcopy', { input: text }).status === 0
  return spawnSync('xclip', ['-selection', 'clipboard'], { input: text }).status === 0
}
if (!setClipboard(value)) stop('Could not use the clipboard on this computer.')
console.log(`${name} is on your clipboard (${value.length} characters; not shown). Paste it into Render now.`)
console.log('The clipboard is emptied in 60 seconds. Press Enter to empty it right now.')
const rl = createInterface({ input: process.stdin, output: process.stdout })
const done = () => {
  setClipboard(' ')
  console.log('Clipboard emptied.')
  process.exit(0)
}
rl.on('line', done)
setTimeout(done, 60_000)
