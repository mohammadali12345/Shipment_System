/**
 * Connection settings for a database that is far away or behind a connection pooler (the staging system: Render ->
 * Supabase session pooler). Added to the address only when it does not already set them, and only for staging and
 * production, so local development and the tests keep the plain defaults.
 *
 *  - connection_limit: Prisma opens up to this many connections. Left at its default (several per CPU) the dashboard,
 *    which asks many questions at once, makes the pooler refuse the surplus ("can't reach database server").
 *  - pool_timeout: how long a request waits for a free connection before giving up.
 *  - connect_timeout: how long opening one connection may take (the pooler adds several round trips on a far database).
 */
export function tunedDatabaseUrl(raw: string, appEnv: string, overrides: { connectionLimit?: number } = {}): string {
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
  set('connection_limit', String(overrides.connectionLimit ?? 10))
  set('pool_timeout', '60')
  set('connect_timeout', '30')
  return url.toString()
}
