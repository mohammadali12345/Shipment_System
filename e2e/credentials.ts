/**
 * Credentials for the browser tests come from the environment only.
 * Use the accounts of the ISOLATED test database. Never put real passwords in files.
 */
export function e2ePassword(): string {
  const value = process.env.E2E_OWNER_PASSWORD
  if (!value) {
    throw new Error('Set E2E_OWNER_PASSWORD to the password of the isolated test database account (never a real password).')
  }
  return value
}

/** Signs in through the screens' own address and returns the session token, for tests that call the API directly. */
export async function apiToken(page: import('@playwright/test').Page, email = process.env.E2E_OWNER_EMAIL ?? 'owner@dev.shiperp.local'): Promise<string> {
  const base = (process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5175').replace(/\/$/, '')
  const res = await page.request.post(`${base}/api/auth/login`, { data: { email, password: e2ePassword() }, headers: { origin: base } })
  if (!res.ok()) throw new Error(`apiToken: sign-in failed (${res.status()})`)
  return ((await res.json()) as { token: string }).token
}
