#!/usr/bin/env node
/**
 * Temporary QA accounts for testing the live staging system, separate from the five test accounts given to people.
 *   node scripts/staging/qa-users.mjs create    makes one QA account per role (random passwords, no forced change) and
 *                                               writes the passwords to qa-credentials.local.txt (git-ignored, not printed)
 *   node scripts/staging/qa-users.mjs disable   switches every QA account off (they stay in the audit trail)
 * Only the confirmed staging database from .env.staging is ever used.
 */
import { randomInt } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { PrismaClient, fail, stagingConnection } from './_common.mjs'

const require = createRequire(import.meta.url)
const argon2 = require('argon2')
const DOMAIN = 'qa.shiperp.test'
const ROLES = [
  ['qa-owner', 'OWNER'],
  ['qa-admin', 'ADMIN'],
  ['qa-turkey', 'TURKEY_OPERATIONS'],
  ['qa-lebanon', 'LEBANON_OPERATIONS'],
  ['qa-finance', 'FINANCE'],
]
const action = process.argv[2]
if (!['create', 'disable'].includes(action)) fail('Use: create or disable')

const conn = stagingConnection()
const prisma = new PrismaClient({ datasources: { db: { url: conn.url } } })

if (action === 'disable') {
  const r = await prisma.user.updateMany({ where: { email: { endsWith: `@${DOMAIN}` } }, data: { active: false } })
  console.log(`${r.count} QA account(s) switched off.`)
} else {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const make = () => Array.from({ length: 22 }, () => alphabet[randomInt(alphabet.length)]).join('') + '-9!'
  const lines = []
  for (const [name, role] of ROLES) {
    const email = `${name}@${DOMAIN}`
    const password = make()
    const passwordHash = await argon2.hash(password)
    const existing = await prisma.user.findUnique({ where: { email } })
    if (existing) await prisma.user.update({ where: { email }, data: { passwordHash, active: true, mustChangePassword: false, failedLoginCount: 0, lockedUntil: null } })
    else await prisma.user.create({ data: { name: `QA ${role} (testing)`, email, role, passwordHash, mustChangePassword: false } })
    lines.push(`${role} ${email} ${password}`)
  }
  writeFileSync('qa-credentials.local.txt', lines.join('\n') + '\n')
  console.log(`${ROLES.length} QA accounts ready; passwords saved in qa-credentials.local.txt (git-ignored, not shown).`)
}
await prisma.$disconnect()
