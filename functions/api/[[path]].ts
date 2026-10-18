/**
 * Cloudflare Pages Function: forwards /api/* to the staging API (Render).
 *
 * The browser only ever talks to the Pages address, so the sign-in cookie (HttpOnly, Secure, SameSite=Strict) stays
 * first-party and no CORS rules are involved. The API address is the plain (non-secret) variable API_ORIGIN, for
 * example https://ship-erp-staging-api.onrender.com
 */
import { proxyToApi, type ProxyEnv } from '../_proxy'

export const onRequest = (context: { request: Request; env: ProxyEnv }) => proxyToApi(context.request, context.env)
