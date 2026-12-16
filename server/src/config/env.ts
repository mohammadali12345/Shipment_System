import { config as loadDotenv } from 'dotenv'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'

const localEnv = resolve(process.cwd(), '.env')
const rootEnv = resolve(process.cwd(), '../.env')
loadDotenv({ path: existsSync(localEnv) ? localEnv : rootEnv })

const INSECURE_JWT_SECRETS = new Set(['change-me-to-a-long-random-string-at-least-32-chars'])

const booleanFromEnv = z.preprocess((value) => {
  if (value === undefined || value === '') return undefined
  if (typeof value === 'boolean') return value
  const s = String(value).toLowerCase()
  if (s === 'true' || s === '1') return true
  if (s === 'false' || s === '0') return false
  return value
}, z.boolean().optional())

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0'])

/** Where this copy of the system is running. Staging and production get the strictest checks. */
const APP_ENVS = ['development', 'test', 'staging', 'production'] as const

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_ENV: z.enum(APP_ENVS).optional(),
    PORT: z.coerce.number().default(3001),
    HOST: z.string().default('127.0.0.1'),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    JWT_SECRET: z.string().min(1, 'JWT_SECRET is required'),
    JWT_EXPIRES_IN: z.string().default('8h'),
    CORS_ORIGIN: z.string().optional(),
    COOKIE_SECURE: booleanFromEnv,
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).optional(),
    /** "true", "false" or a comma-separated list of proxy addresses whose forwarded headers are trusted. */
    TRUST_PROXY: z.string().optional(),
    SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(24 * 60).default(60),
    SESSION_MAX_HOURS: z.coerce.number().int().min(1).max(24 * 14).default(8),
    LOGIN_MAX_FAILURES: z.coerce.number().int().min(3).max(20).default(5),
    LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(24 * 60).default(15),
    /** Only for rehearsing a production-like setup on one machine. Never set it online. */
    ALLOW_LOCAL_DATABASE: booleanFromEnv,
    /** Staging only: the exact database host that is confirmed to be the staging-only database (see the guard below). */
    STAGING_DATABASE_HOST: z.string().optional(),
    /** Staging only: Argon2 hash of the shared gate password (the first lock); required in staging. */
    STAGING_GATE_PASSWORD_HASH: z.string().optional(),
    /** How many database connections the API may open (staging and production; default 6). */
    DB_CONNECTION_LIMIT: z.coerce.number().int().min(1).max(50).optional(),
    /** How long one money-changing database transaction may run, in milliseconds (default 30000; raise it on a far database). */
    DB_TRANSACTION_TIMEOUT_MS: z.coerce.number().int().min(5000).max(300000).default(30000),
    /** Longest time one database statement may run on staging and production, in milliseconds (not set or 0 = no limit; 30000 suggested once the pooler is checked). */
    DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(0).max(600000).optional(),
    /** Shared secret the hosting proxy (Cloudflare Pages) sends as X-Proxy-Secret. Only with it is X-Client-IP believed. */
    PROXY_SHARED_SECRET: z.string().min(24).optional(),
    /** How many seconds Home and the alerts may be served from a short-lived cache (default: 15 on staging and production, off elsewhere). */
    DASHBOARD_CACHE_SECONDS: z.coerce.number().int().min(0).max(120).optional(),
    /** WhatsApp Business API (Meta Cloud API). All optional; absent = SKIPPED status recorded. */
    WABA_PHONE_NUMBER_ID: z.string().optional(),
    WABA_ACCESS_TOKEN: z.string().optional(),
    WABA_API_VERSION: z.string().default('v19.0'),
    /** Arbitrary secret used to verify Meta's webhook subscription GET request. */
    WABA_WEBHOOK_VERIFY_TOKEN: z.string().optional(),
    /** Meta app secret: delivery reports are accepted only when their X-Hub-Signature-256 matches it. */
    WABA_APP_SECRET: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message })

    if (data.JWT_SECRET.length < 32) issue('JWT_SECRET', 'JWT_SECRET must be at least 32 characters.')
    const appEnv = data.APP_ENV ?? (data.NODE_ENV === 'production' ? 'production' : data.NODE_ENV === 'test' ? 'test' : 'development')
    const online = appEnv === 'staging' || appEnv === 'production'

    if (data.NODE_ENV === 'production' || online) {
      if (INSECURE_JWT_SECRETS.has(data.JWT_SECRET) || /change-?me|example|dev(elopment)?-?secret/i.test(data.JWT_SECRET)) {
        issue('JWT_SECRET', 'JWT_SECRET must not use a known or placeholder value. Use a cryptographically random secret.')
      }
      if (!data.CORS_ORIGIN?.trim()) issue('CORS_ORIGIN', 'CORS_ORIGIN is required (your frontend HTTPS origin).')
    }

    if (online) {
      if (data.NODE_ENV !== 'production') issue('NODE_ENV', 'Staging and production must run with NODE_ENV=production.')
      if (data.JWT_SECRET.length < 48) issue('JWT_SECRET', 'Staging and production need a JWT_SECRET of at least 48 characters.')
      if (new Set(data.JWT_SECRET).size < 16) issue('JWT_SECRET', 'JWT_SECRET looks too predictable. Generate a random one.')
      if (data.COOKIE_SECURE === false) issue('COOKIE_SECURE', 'COOKIE_SECURE must not be false in staging or production.')
      if (data.CORS_ORIGIN && !/^https:\/\//i.test(data.CORS_ORIGIN.trim())) issue('CORS_ORIGIN', 'CORS_ORIGIN must be an https:// address in staging and production.')

      // The online copy must never be connected to a database on the same computer or to the wrong database.
      let host = ''
      let dbName = ''
      try {
        const u = new URL(data.DATABASE_URL)
        host = u.hostname.toLowerCase()
        dbName = decodeURIComponent(u.pathname.replace(/^\//, '')).toLowerCase()
      } catch {
        issue('DATABASE_URL', 'DATABASE_URL could not be read.')
      }
      if (LOCAL_HOSTS.has(host) && data.ALLOW_LOCAL_DATABASE !== true) {
        issue('DATABASE_URL', 'Staging and production must not connect to a database on this computer (localhost). Use the hosting provider\'s database.')
      }
      if (appEnv === 'staging') {
        if (!data.STAGING_GATE_PASSWORD_HASH?.startsWith('$argon2')) issue('STAGING_GATE_PASSWORD_HASH', 'A staging system needs its gate password: set STAGING_GATE_PASSWORD_HASH to an Argon2 hash (scripts/staging/make-gate-hash.mjs).')
        // A hosted database often has a fixed name (Supabase: "postgres"). Then the person setting up staging must confirm,
        // in STAGING_DATABASE_HOST, the exact host of the staging-only database; it can never be a local host.
        const confirmed = (data.STAGING_DATABASE_HOST ?? '').trim().toLowerCase()
        const named = dbName.includes('staging') || host.includes('staging')
        if (!named && !(confirmed && confirmed === host)) {
          issue('DATABASE_URL', 'A staging system must use a database named for staging, or the exact host of the staging-only database must be confirmed in STAGING_DATABASE_HOST.')
        }
      }
      if (appEnv === 'production' && /staging|test|dev|rehearsal/.test(dbName)) issue('DATABASE_URL', 'A production system must not use a database named like staging, test or dev.')
    }
  })

export type AppEnvironment = (typeof APP_ENVS)[number]

function proxyTrust(value: string | undefined): boolean | string[] {
  const v = (value ?? '').trim()
  if (!v || v.toLowerCase() === 'false') return false
  if (v.toLowerCase() === 'true') return true
  return v.split(',').map((s) => s.trim()).filter(Boolean)
}

/** Validates a set of settings and returns the normalised environment. Throws with every problem listed. */
export function validateEnvironment(raw: Record<string, string | undefined>) {
  const parsed = envSchema.parse(raw)
  const appEnv: AppEnvironment = parsed.APP_ENV ?? (parsed.NODE_ENV === 'production' ? 'production' : parsed.NODE_ENV === 'test' ? 'test' : 'development')
  return {
    ...parsed,
    APP_ENV: appEnv,
    CORS_ORIGIN: parsed.CORS_ORIGIN ?? 'http://127.0.0.1:5173',
    cookieSecure: parsed.COOKIE_SECURE ?? parsed.NODE_ENV === 'production',
    isStaging: appEnv === 'staging',
    DASHBOARD_CACHE_SECONDS: parsed.DASHBOARD_CACHE_SECONDS ?? (appEnv === 'staging' || appEnv === 'production' ? 15 : 0),
    trustProxy: proxyTrust(parsed.TRUST_PROXY),
  }
}

export const env = validateEnvironment(process.env)
