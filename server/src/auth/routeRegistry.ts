import type { RouteOptions } from 'fastify'
import type { Permission } from './permissions.js'

/**
 * The route table: for every API route, whether it needs a signed-in user and which permissions it declares.
 * It is built from the real route definitions (an `onRoute` hook), so it cannot drift from the code. A test
 * uses it to prove each route refuses anyone who lacks the permission, and the permission matrix document
 * is generated from it.
 */
export interface RouteAccess {
  method: string
  url: string
  authenticated: boolean
  permissions: Permission[]
}

type Guard = ((...args: never[]) => unknown) & { requiredPermission?: Permission; isAuthentication?: boolean }

export function describeRoute(options: RouteOptions): RouteAccess[] {
  const handlers = ([] as unknown[]).concat((options.preHandler as unknown) ?? [], (options.onRequest as unknown) ?? []) as Guard[]
  const permissions = handlers.map((h) => h?.requiredPermission).filter((p): p is Permission => Boolean(p))
  const authenticated = handlers.some((h) => h?.isAuthentication === true)
  const methods = ([] as string[]).concat(options.method as string | string[]).filter((m) => m !== 'HEAD' && m !== 'OPTIONS')
  return methods.map((method) => ({ method, url: options.url, authenticated, permissions }))
}
