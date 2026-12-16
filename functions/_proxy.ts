export interface ProxyEnv {
  /** Address of the API, https only, no trailing slash. */
  API_ORIGIN?: string
  /** Secret shared with the API (its PROXY_SHARED_SECRET). Sent with every request so the API believes X-Client-IP. */
  PROXY_SHARED_SECRET?: string
}

/** Headers a visitor could use to pretend to be someone else; the proxy always sets its own. */
const SPOOFABLE = ['x-forwarded-for', 'x-real-ip', 'x-client-ip', 'x-proxy-secret', 'forwarded', 'true-client-ip']

/**
 * Sends the request on to the API (method, headers, cookies, body) and returns its answer unchanged. Address headers
 * sent by the visitor are dropped and replaced with the address Cloudflare itself saw.
 */
export async function proxyToApi(request: Request, env: ProxyEnv): Promise<Response> {
  const origin = (env.API_ORIGIN ?? '').trim().replace(/\/$/, '')
  if (!/^https:\/\//i.test(origin)) {
    return new Response(JSON.stringify({ error: { code: 'API_NOT_CONFIGURED', message: 'The server address is not set.', details: {} } }), {
      status: 503,
      headers: { 'content-type': 'application/json' },
    })
  }
  const incoming = new URL(request.url)
  const target = new URL(incoming.pathname + incoming.search, origin)
  const forwarded = new Request(target.toString(), request)
  forwarded.headers.set('x-forwarded-host', incoming.host)
  for (const name of SPOOFABLE) forwarded.headers.delete(name)
  const visitor = request.headers.get('cf-connecting-ip')
  if (visitor) {
    forwarded.headers.set('x-forwarded-for', visitor)
    forwarded.headers.set('x-client-ip', visitor)
  }
  const secret = (env.PROXY_SHARED_SECRET ?? '').trim()
  if (secret) forwarded.headers.set('x-proxy-secret', secret)
  try {
    return await fetch(forwarded, { redirect: 'manual' })
  } catch {
    return new Response(JSON.stringify({ error: { code: 'API_UNREACHABLE', message: 'The server is not answering (it may be starting up; try again in a minute).', details: {} } }), {
      status: 502,
      headers: { 'content-type': 'application/json' },
    })
  }
}
