/**
 * Writes docs/PERMISSION_MATRIX.md from the real route table and role defaults.
 * Run: npx tsx src/scripts/generate-permission-matrix.ts (from server/). Reads route definitions only; changes no data.
 */
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildApp } from '../app.js'
import { ALL_PERMISSIONS, ROLE_PERMISSIONS, ADMIN_RESERVED_PERMISSIONS, ADMIN_DEFAULT_ONLY_PERMISSIONS } from '../auth/permissions.js'

const roles = ['ADMIN', 'OWNER', 'FINANCE', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS', 'DRIVER'] as const
const short: Record<(typeof roles)[number], string> = { ADMIN: 'Admin', OWNER: 'Owner', FINANCE: 'Finance', TURKEY_OPERATIONS: 'Turkey', LEBANON_OPERATIONS: 'Lebanon', DRIVER: 'Driver' }

const app = await buildApp()
await app.ready()
const routes = [...app.routeAccess].sort((a, b) => (a.url + a.method).localeCompare(b.url + b.method))
await app.close()

const out: string[] = []
out.push('# Permission matrix', '', 'Generated from the real route table and role defaults (`server/src/scripts/generate-permission-matrix.ts`). Do not edit by hand; regenerate after any permission change.', '')
out.push('Principles: Admin is the highest authority and controls users, roles, permissions, security settings and the audit log. Owner holds an explicit list below Admin, cannot grant itself rights and cannot escalate through the API. A permission added later is **not** inherited by Owner. Admin can grant an individual person extra permissions, except the reserved ones.', '')
out.push(`Reserved for Admin (cannot be granted): ${ADMIN_RESERVED_PERMISSIONS.map((p) => `\`${p}\``).join(', ')}. Admin-default only (grantable): ${ADMIN_DEFAULT_ONLY_PERMISSIONS.map((p) => `\`${p}\``).join(', ')}.`, '')
out.push('## Default rights by role', '', `| Permission | ${roles.map((r) => short[r]).join(' | ')} |`, `|---|${roles.map(() => ':-:').join('|')}|`)
for (const p of ALL_PERMISSIONS) out.push(`| \`${p}\` | ${roles.map((r) => (ROLE_PERMISSIONS[r].includes(p) ? 'yes' : '')).join(' | ')} |`)
out.push('', `## API routes (${routes.length})`, '', 'Auth = needs a signed-in user. Open = no sign-in needed.', '', '| Method | Route | Access | Required permission |', '|---|---|---|---|')
for (const r of routes) out.push(`| ${r.method} | \`${r.url}\` | ${r.authenticated ? 'Auth' : 'Open'} | ${r.permissions.length ? r.permissions.map((p) => `\`${p}\``).join(', ') : (r.authenticated ? 'any signed-in user' : '')} |`)
out.push('')
writeFileSync(resolve(process.cwd(), '../docs/PERMISSION_MATRIX.md'), out.join('\n'))
console.log(`Wrote docs/PERMISSION_MATRIX.md (${routes.length} routes, ${ALL_PERMISSIONS.length} permissions)`)
