#!/usr/bin/env node
/**
 * Makes the Argon2 hash of the staging gate password and saves it in the git-ignored file .env.staging.
 * The password is typed here (hidden) and is never written anywhere; only its hash is saved.
 *   node scripts/staging/make-gate-hash.mjs
 * (For automation only, the password can come from the GATE_PASSWORD environment variable.)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const argon2 = require('argon2')

function ask(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    const write = rl._writeToOutput
    rl._writeToOutput = function (text) {
      if (text.startsWith(question)) write.call(rl, text)
      else if (text.includes('\n') || text.includes('\r')) write.call(rl, '\n')
    }
    rl.question(question, (answer) => {
      rl.close()
      resolve(answer)
    })
  })
}

const password = process.env.GATE_PASSWORD ?? (await ask('Gate password (at least 16 characters, hidden): '))
if (!process.env.GATE_PASSWORD) {
  const again = await ask('Type it again: ')
  if (again !== password) {
    console.error('The two entries differ. Nothing was saved.')
    process.exit(1)
  }
}
if (password.length < 16 || new Set(password).size < 8) {
  console.error('Too weak: use at least 16 characters with a good mix (a few random words with numbers works well). Nothing was saved.')
  process.exit(1)
}
const hash = await argon2.hash(password)
const file = '.env.staging'
const line = `STAGING_GATE_PASSWORD_HASH='${hash}'`
let text = existsSync(file) ? readFileSync(file, 'utf8') : ''
text = /^STAGING_GATE_PASSWORD_HASH=.*$/m.test(text) ? text.replace(/^STAGING_GATE_PASSWORD_HASH=.*$/m, line) : text + (text && !text.endsWith('\n') ? '\n' : '') + line + '\n'
writeFileSync(file, text)
console.log(`Saved the hash in ${file} (git-ignored). The password itself was not stored anywhere. Copy the hash into the Render setting STAGING_GATE_PASSWORD_HASH.`)
