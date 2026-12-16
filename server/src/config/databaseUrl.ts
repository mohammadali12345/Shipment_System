/**
 * Connection settings for a database that is far away or behind a connection pooler (the staging system: Render ->
 * Supabase session pooler). Added to the address only when it does not already set them, and only for staging and
 * production, so local development and the tests keep the plain defaults.
 *
 *  - connection_limit: Prisma opens up to this many connections. Left at its default (several per CPU) the dashboard,
 *    which asks many questions at once, makes the pooler refuse the surplus ("can't reach database server").
 *  - pool_timeout: how long a request waits for a free connection before giving up.
 *  - connect_timeout: how long opening one connection may take (the pooler adds several round trips on a far database).
 *  - statement_timeout (sent as a start-up option): the longest one database statement may run, so a runaway report
 *    cannot hold a connection for ever. Added to any options the address already has; 0 leaves it out.
 *
 * The default of 6 connections leaves room on a small pooler for a second instance during a deploy (old and new
 * instances run side by side for a moment).
 */
export const DEFAULT_CONNECTION_LIMIT = 6
// Off unless DB_STATEMENT_TIMEOUT_MS is set: a connection pooler (Supabase) may refuse start-up options and the
// server would then not start. Switch it on only after checking the pooler accepts it.
export const DEFAULT_STATEMENT_TIMEOUT_MS = 0

export function tunedDatabaseUrl(
  raw: string,
  appEnv: string,
  overrides: { connectionLimit?: number; statementTimeoutMs?: number } = {},
): string {
  if (appEnv !== 'staging' && appEnv !== 'production') return raw
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return raw
  }
  const set = (key: string, value: string) => {
    if (!url.searchParams.has(key)) url.searchParams.set(key, value)
  }
  set('connection_limit', String(overrides.connectionLimit ?? DEFAULT_CONNECTION_LIMIT))
  set('pool_timeout', '60')
  set('connect_timeout', '30')
  const statementMs = overrides.statementTimeoutMs ?? DEFAULT_STATEMENT_TIMEOUT_MS
  const options = url.searchParams.get('options') ?? ''
  if (statementMs > 0 && !/statement_timeout/.test(options)) {
    url.searchParams.set('options', `${options} -c statement_timeout=${statementMs}`.trim())
  }
  return url.toString()
}
