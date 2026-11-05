/**
 * Safety check that runs before ANY browser test. The browser tests create and change records, so they may only talk
 * to the isolated test stack. They refuse to start against the real application.
 *
 *  1. The address must not be the real screen (port 5173) or the real API (port 3001).
 *  2. The password given must belong to a seeded account of the ISOLATED database: the sign-in has to succeed there
 *     (a real database does not know the test password, so a wrong target is refused here).
 *  3. If DATABASE_URL is set, it must be the isolated database (name ending _test, port 5433).
 */
import type { FullConfig } from '@playwright/test'

export default async function globalSetup(config: FullConfig) {
  const baseURL = String(config.projects[0]?.use?.baseURL ?? process.env.E2E_BASE_URL ?? '')
  const url = new URL(baseURL)
  // CI starts its own throw-away database on the usual ports, so the port rule only applies on a developer machine.
  if (process.env.CI !== 'true' && (url.port === '5173' || url.port === '3001' || url.port === '')) {
    throw new Error(`Refused: ${baseURL} looks like the real application (ports 5173 and 3001 are the real one). Start the isolated stack (scripts/start-isolated-stack.ps1) and use http://127.0.0.1:5175.`)
  }
  const dbUrl = process.env.DATABASE_URL
  // CI starts its own throw-away database on the usual port 5432, so the port rule only applies on a developer machine.
  if (dbUrl && process.env.CI !== 'true') {
    const m = /@[^:/]+:(\d+)\/([^?]+)/.exec(dbUrl)
    if (!m || m[1] !== '5433' || !m[2].endsWith('_test')) throw new Error('Refused: DATABASE_URL is not the isolated test database (port 5433, name ending _test).')
  }
  const password = process.env.E2E_OWNER_PASSWORD
  if (!password) throw new Error('Set E2E_OWNER_PASSWORD to the password of the isolated test accounts.')
  const res = await fetch(`${baseURL.replace(/\/$/, '')}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: baseURL.replace(/\/$/, '') },
    body: JSON.stringify({ email: 'owner@dev.shiperp.local', password }),
  }).catch(() => null)
  if (!res || !res.ok) {
    throw new Error('Refused: could not sign in with the test account at the address given. Is the isolated stack running and freshly seeded (scripts/reset-isolated-test-db.ps1)?')
  }
}
