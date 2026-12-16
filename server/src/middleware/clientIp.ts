import { timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import type { FastifyRequest } from 'fastify'
import { env } from '../config/env.js'

function sameSecret(sent: string, expected: string): boolean {
  const a = Buffer.from(sent)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function header(request: FastifyRequest, name: string): string {
  const v = request.headers[name]
  return (Array.isArray(v) ? v[0] : v ?? '').trim()
}

/**
 * The visitor's address, for rate limits, sign-in records and sessions. A visitor can write any X-Forwarded-For they
 * like, so it is never believed on its own:
 *  - Through the hosting proxy (Cloudflare Pages), the proxy sends the address Cloudflare saw as X-Client-IP together
 *    with the shared secret. Only when that secret matches is X-Client-IP used.
 *  - With a secret configured but missing or wrong (someone calling the API address directly), the address added by
 *    the nearest proxy (the last X-Forwarded-For entry) is used, or the connection's own address.
 *  - Without a secret configured (local computer, tests, an older setup), Fastify's own answer is kept.
 */
export function clientIp(request: FastifyRequest, secret: string | undefined = env.PROXY_SHARED_SECRET): string {
  if (!secret) return request.ip
  const sent = header(request, 'x-proxy-secret')
  const claimed = header(request, 'x-client-ip')
  if (sent && sameSecret(sent, secret) && isIP(claimed)) return claimed
  const chain = header(request, 'x-forwarded-for').split(',').map((s) => s.trim()).filter(Boolean)
  const nearest = chain[chain.length - 1]
  if (env.trustProxy && nearest && isIP(nearest)) return nearest
  return request.socket?.remoteAddress ?? request.ip
}
