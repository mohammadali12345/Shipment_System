#!/usr/bin/env node
/**
 * Looks for passwords, keys and tokens that must never be committed.
 *   node scripts/scan-secrets.mjs            scans every file Git tracks
 *   node scripts/scan-secrets.mjs --staged   scans only what is about to be committed (used by the pre-commit hook)
 * It prints the file, line and rule, never the secret itself. Exit code 1 when something is found.
 * Intentional exceptions live in .secretscan-allow.json (file -> list of rule ids, with a reason).
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

const staged = process.argv.includes('--staged')
const git = (args, opts = {}) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...opts })

const files = (staged ? git(['diff', '--cached', '--name-only', '--diff-filter=ACM']) : git(['ls-files']))
  .split('\n')
  .map((f) => f.trim())
  .filter(Boolean)

const allow = existsSync('.secretscan-allow.json') ? JSON.parse(readFileSync('.secretscan-allow.json', 'utf8')) : {}

const SKIP = /(^|\/)(node_modules|dist|backups|test-results|visual|public)\/|package-lock\.json$|\.(png|jpe?g|gif|ico|woff2?|ttf|pdf|xlsx|zip|dump)$/i

/** Values that are known to have been shared or leaked, so they must not appear anywhere. */
// Kept as SHA-256 hashes so that this file does not itself contain the leaked values.
const KNOWN_VALUE_HASHES = new Set([
  '2e95bcb68e3c92dc97b0d8668c3d642d3708527c096bb482c4a5c45d6f708dac',
  'cb62cb05e8aa4874cdc3acbd2c5595b48c34e1ee50cd3bbd515d6a4a5a47030b',
])
const sha256 = (v) => createHash('sha256').update(v).digest('hex')
/** True when any word-like token on the line (or a user:password pair in a URL) equals a known leaked value. */
function hasKnownLeakedValue(line) {
  for (const token of line.split(/[^A-Za-z0-9!@#$%^&*_.\-]+/)) {
    if (token.length >= 6 && KNOWN_VALUE_HASHES.has(sha256(token))) return true
  }
  return false
}

const RULES = [
  { id: 'known-leaked-value', test: (line) => hasKnownLeakedValue(line) },
  { id: 'private-key', test: (line) => /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/.test(line) },
  { id: 'cloud-token', test: (line) => /\bAKIA[0-9A-Z]{16}\b|\bghp_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b|\bxox[baprs]-[A-Za-z0-9-]{10,}|\bsk-[A-Za-z0-9]{24,}\b/.test(line) },
  {
    id: 'database-url-with-password',
    test: (line) => {
      const m = line.match(/postgres(?:ql)?:\/\/[^:\s'"`]+:([^@\s'"`]+)@/i)
      if (!m) return false
      const pw = m[1]
      // placeholders and the throw-away password of the isolated local test database are fine
      return !/^(CHANGE_ME.*|<.*>|\$\{?.*|%s|\*+|password|pw|pass|\[.*\]|xxx+)$/i.test(pw)
    },
  },
  {
    id: 'secret-assignment',
    test: (line) => {
      const m = line.match(/\b(JWT_SECRET|SESSION_SECRET|COOKIE_SECRET|SECRET_KEY)\s*[=:]\s*["']?([A-Za-z0-9+/_=-]{24,})["']?/)
      if (!m) return false
      return !/change|example|placeholder|replace|your|xxx|<|\$\{|process\.env/i.test(m[2]) && !/process\.env/.test(line)
    },
  },
]

const findings = []

// Environment files must never be tracked (the example file is fine).
for (const f of files) {
  if (/(^|\/)\.env(\..+)?$/.test(f) && !/\.env\.example$/.test(f)) findings.push({ file: f, line: 0, rule: 'env-file-tracked' })
}

for (const f of files) {
  if (SKIP.test(f)) continue
  let text
  try {
    text = staged ? git(['show', `:${f}`]) : readFileSync(f, 'utf8')
  } catch {
    continue
  }
  if (text.includes('\u0000')) continue
  const allowed = new Set(allow[f]?.rules ?? [])
  const lines = text.split(/\r?\n/)
  lines.forEach((line, i) => {
    for (const rule of RULES) {
      if (allowed.has(rule.id) || allowed.has('*')) continue
      if (rule.test(line)) findings.push({ file: f, line: i + 1, rule: rule.id })
    }
  })
}

if (findings.length === 0) {
  console.log(`Secret scan: nothing found in ${files.length} file(s).`)
  process.exit(0)
}
console.error('Secret scan FAILED. Remove the secret (use an environment variable instead) or, if it is a harmless test value, add the file with a reason to .secretscan-allow.json:')
for (const f of findings) console.error(`  ${f.file}${f.line ? `:${f.line}` : ''}  [${f.rule}]`)
process.exit(1)
