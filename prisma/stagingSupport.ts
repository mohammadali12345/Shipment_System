import { randomInt } from 'node:crypto'

/** Shared by the staging seeds: refuses to run against anything that is not confirmed as the staging database. */
export function assertStagingDatabase(what: string) {
  if ((process.env.APP_ENV ?? '').toLowerCase() !== 'staging') throw new Error(`${what} refused: APP_ENV must be "staging".`)
  let name = ''
  let host = ''
  try {
    const u = new URL(process.env.DATABASE_URL ?? '')
    name = decodeURIComponent(u.pathname.replace(/^\//, '')).toLowerCase()
    host = u.hostname.toLowerCase()
  } catch {
    throw new Error(`${what} refused: DATABASE_URL is missing or not readable.`)
  }
  // A hosted database often has a fixed name (Supabase: "postgres"): then STAGING_DATABASE_HOST must name its exact host.
  const confirmed = (process.env.STAGING_DATABASE_HOST ?? '').trim().toLowerCase()
  const named = name.includes('staging') || host.includes('staging')
  if (!named && !(confirmed && confirmed === host)) {
    throw new Error(`${what} refused: the database must be named for staging, or STAGING_DATABASE_HOST must be set to its exact host (this one is "${host}", database "${name}").`)
  }
  if (['localhost', '127.0.0.1', '::1', '[::1]'].includes(host) && process.env.ALLOW_LOCAL_DATABASE !== 'true') {
    throw new Error(`${what} refused: this is a database on this computer.`)
  }
}

const LOWER = 'abcdefghijkmnopqrstuvwxyz'
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const DIGITS = '23456789'
const SYMBOLS = '!#$%&*+-=?@^_'

/** 20 characters from a cryptographic source, always with a lower case letter, a capital, a digit and a symbol. */
export function randomPassword(): string {
  const pick = (set: string) => set[randomInt(set.length)]
  const all = LOWER + UPPER + DIGITS + SYMBOLS
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS), pick(SYMBOLS)]
  while (chars.length < 20) chars.push(pick(all))
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}
