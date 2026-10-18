export interface ProxyEnv {
  /** Address of the API, https only, no trailing slash. */
  API_ORIGIN?: string
}

/** Sends the request on to the API unchanged (method, headers, cookies, body) and returns its answer unchanged. */
export async function proxyToApi(request: Request, env: ProxyEnv): Promise<Response> {
  const origin = (env.API_ORIGIN ?? '').trim().replace(/\/$/, '')
  if (!/^https:\/\//i.test(origin)) {
    return new Response(JSON.stringify({ error: { code: 'API_NOT_CONFIGURED', message: 'The staging API address is not set.', details: {} } }), {
      status: 503,
      headers: { 'content-type': 'application/json' },
    })
  }
  const incoming = new URL(request.url)
  const target = new URL(incoming.pathname + incoming.search, origin)
  const forwarded = new Request(target.toString(), request)
  forwarded.headers.set('x-forwarded-host', incoming.host)
  try {
    return await fetch(forwarded, { redirect: 'manual' })
  } catch {
    return new Response(JSON.stringify({ error: { code: 'API_UNREACHABLE', message: 'The staging API is not answering (it may be waking up; try again in a minute).', details: {} } }), {
      status: 502,
      headers: { 'content-type': 'application/json' },
    })
  }
}
