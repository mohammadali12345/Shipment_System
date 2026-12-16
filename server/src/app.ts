import { portalAdminRoutes, portalRoutes } from './routes/portal.js'
import { goodsMoneyHidden, hideGoodsMoney } from './auth/moneyVisibility.js'
import { randomUUID } from 'node:crypto'

import Fastify from 'fastify'

import cors from '@fastify/cors'

import helmet from '@fastify/helmet'

import jwt from '@fastify/jwt'

import cookie from '@fastify/cookie'

import rateLimit from '@fastify/rate-limit'

import { PrismaClient } from '@prisma/client'

import { env } from './config/env.js'
import { tunedDatabaseUrl } from './config/databaseUrl.js'
import { clientIp } from './middleware/clientIp.js'
import { clearSummaryCache } from './utils/responseCache.js'
import { registerStagingGate } from './auth/stagingGate.js'

import { AppError, errorResponse } from './utils/errors.js'

import { authenticate } from './middleware/auth.js'

import { authRoutes } from './routes/auth.js'

import { customerRoutes } from './routes/customers.js'

import { masterDataRoutes } from './routes/masterData.js'

import { receivingRoutes } from './routes/receivings.js'

import { operationsFlowRoutes } from './routes/operationsFlow.js'
import { shipmentRoutes, loadRoutes } from './routes/shipments.js'

import { deliveryRoutes } from './routes/deliveries.js'

import { driverRoutes } from './routes/drivers.js'

import { employeeRoutes } from './routes/employees.js'

import { merchantRoutes } from './routes/merchants.js'

import { dashboardRoutes } from './routes/dashboard.js'
import { workRoutes } from './routes/work.js'

import { reportRoutes } from './routes/reports.js'

import { settingsRoutes } from './routes/settings.js'
import { userRoutes } from './routes/users.js'

import { financeRoutes } from './routes/finance.js'
import { cashControlRoutes } from './routes/cashControl.js'
import { auditRoutes } from './routes/audit.js'
import { driverMoneyRoutes } from './routes/driverMoney.js'
import { moneyRoutes } from './routes/money.js'
import { searchRoutes } from './routes/search.js'

import { exportRoutes } from './routes/exports.js'

import { documentRoutes } from './routes/documents.js'
import { invoiceRoutes } from './routes/invoices.js'

import { importRoutes } from './routes/imports.js'
import { customerOrderRoutes } from './routes/customerOrders.js'
import { webhookRoutes } from './routes/webhooks.js'
import { whatsappNotificationRoutes } from './routes/whatsappNotifications.js'

import multipart from '@fastify/multipart'
import { describeRoute, type RouteAccess } from './auth/routeRegistry.js'



declare module 'fastify' {

  interface FastifyInstance {

    prisma: PrismaClient

    authenticate: typeof authenticate
    routeAccess: RouteAccess[]

  }

  interface FastifyRequest {

    _requestStartedAt?: number

  }

}



export async function buildApp() {

  const isProd = env.NODE_ENV === 'production'

  const app = Fastify({

    // Only trust forwarded addresses from the proxy we name, so visitors cannot fake their address.
    trustProxy: env.trustProxy,

    logger: {

      level: env.LOG_LEVEL ?? (isProd ? 'info' : 'debug'),

      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]', 'req.headers["x-api-key"]'],

    },

    bodyLimit: 1024 * 1024,

    // A request must arrive in full within a minute, and an idle connection is closed after two (slow-sender protection).
    requestTimeout: 60_000,

    connectionTimeout: 120_000,

    requestIdHeader: 'x-request-id',

    genReqId: (request) => {

      const header = request.headers['x-request-id']

      if (typeof header === 'string' && header.length > 0) return header

      if (Array.isArray(header) && header[0]) return header[0]

      return randomUUID()

    },

  })

  // Every transaction (not only the money ones) gets the same, configurable time limit: Prisma's own default is 5 seconds,
  // which a far database (staging: Render -> Supabase in Tokyo) can exceed for an ordinary "create customer".
  const prisma = new PrismaClient({
    datasources: { db: { url: tunedDatabaseUrl(env.DATABASE_URL, env.APP_ENV, { connectionLimit: env.DB_CONNECTION_LIMIT, statementTimeoutMs: env.DB_STATEMENT_TIMEOUT_MS }) } },
    transactionOptions: { maxWait: 10_000, timeout: env.DB_TRANSACTION_TIMEOUT_MS },
  })



  app.decorate('prisma', prisma)

  app.decorate('authenticate', authenticate)
  app.decorate('routeAccess', [] as RouteAccess[])
  app.addHook('onRoute', (options) => {
    app.routeAccess.push(...describeRoute(options))
  })



  app.addHook('onRequest', async (request) => {

    request._requestStartedAt = Date.now()

  })



  app.addHook('onResponse', async (request, reply) => {

    const startedAt = request._requestStartedAt

    const durationMs = startedAt === undefined ? undefined : Date.now() - startedAt

    request.log.info(

      {

        method: request.method,

        url: request.url,

        statusCode: reply.statusCode,

        durationMs,

        userId: request.authUser?.id,

      },

      'request completed',

    )

  })



  await app.register(helmet, {

    contentSecurityPolicy: false,

    crossOriginResourcePolicy: { policy: 'cross-origin' },

  })

  const devOrigins = ['http://127.0.0.1:5173', 'http://localhost:5173']

  await app.register(cors, {

    origin: env.NODE_ENV === 'development' ? devOrigins : env.CORS_ORIGIN,

    credentials: true,

  })

  // Anything saved through the API empties the short-lived summary cache, so the person who just saved always sees it.
  app.addHook('onResponse', async (request, reply) => {
    // Delivery reports from WhatsApp change no business figure, and they arrive often: they leave the cache alone.
    if (request.url.startsWith('/api/webhooks')) return
    if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS' && reply.statusCode < 400) clearSummaryCache()
  })

  // Depot and Lebanon staff never receive goods costs, merchant money, commission or profit, whatever the endpoint.
  app.addHook('preSerialization', async (request, _reply, payload) => (request.authUser && goodsMoneyHidden(request.authUser.permissions) ? hideGoodsMoney(payload) : payload))

  // Answers from the API are never stored by browsers or shared caches (they may hold private data).
  app.addHook('onSend', async (request, reply) => {
    if (request.url.startsWith('/api')) reply.header('Cache-Control', 'no-store')
  })

  await app.register(cookie)

  // Staging only: the shared gate password is checked by the API itself before any /api route answers.
  await registerStagingGate(app, { enabled: env.isStaging, passwordHash: env.STAGING_GATE_PASSWORD_HASH, secret: env.JWT_SECRET, secureCookie: env.cookieSecure })

  await app.register(jwt, { secret: env.JWT_SECRET, cookie: { cookieName: 'token', signed: false } })

  await app.register(rateLimit, {
    global: true,
    // RATE_LIMIT_MAX is for tests only (the malformed-request test sends thousands of requests in a minute).
    max: env.NODE_ENV !== 'production' && Number(process.env.RATE_LIMIT_MAX) > 0 ? Number(process.env.RATE_LIMIT_MAX) : env.NODE_ENV === 'production' ? 600 : 3000,
    timeWindow: '1 minute',
    // Counted per real visitor address (see clientIp): a made-up X-Forwarded-For does not get a fresh allowance.
    keyGenerator: (request) => clientIp(request),
  })

  if ((env.APP_ENV === 'staging' || env.APP_ENV === 'production') && !env.PROXY_SHARED_SECRET) {
    app.log.warn('PROXY_SHARED_SECRET is not set: visitor addresses come from X-Forwarded-For as sent, so rate limits can be dodged by faking it')
  }

  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1 } })



  app.setErrorHandler((error, _request, reply) => {

    if (error instanceof AppError) {

      const { statusCode, body } = errorResponse(error)

      return reply.status(statusCode).send(body)

    }

    // Errors Fastify itself raises for a bad request (broken JSON, too large, wrong type, too many requests).
    const httpStatus = error && typeof error === 'object' && 'statusCode' in error ? Number((error as { statusCode?: number }).statusCode) : 0
    if (httpStatus >= 400 && httpStatus < 500 && !(error instanceof AppError)) {
      const code = httpStatus === 429 ? 'TOO_MANY_REQUESTS' : httpStatus === 413 ? 'REQUEST_TOO_LARGE' : 'BAD_REQUEST'
      const message = httpStatus === 429 ? 'Too many requests. Wait a moment and try again.' : httpStatus === 413 ? 'The request is too large.' : 'The request could not be read. Check what was sent and try again.'
      return reply.status(httpStatus).send({ error: { code, message, details: {} } })
    }

    if (error && typeof error === 'object' && 'issues' in error) {

      return reply.status(400).send({

        error: { code: 'VALIDATION_ERROR', message: 'Validation failed.', details: error },

      })

    }

    const prismaCode = error && typeof error === 'object' && 'code' in error
      ? String((error as { code: string }).code)
      : ''
    if (prismaCode === 'P2023' || prismaCode === 'P2025') {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Record not found.', details: {} },
      })
    }
    if (prismaCode === 'P2002') {
      // The database refused a second copy (same number, same key, or a second posting of the same event).
      const p2002Fields = error && typeof error === 'object' && 'meta' in error
        ? String((error as { meta?: { target?: unknown } }).meta?.target ?? '')
        : ''
      if (p2002Fields.includes('package_bag_number') || p2002Fields.includes('packageBagNumber')) {
        return reply.status(409).send({
          error: { code: 'DUPLICATE_BAG_NUMBER', message: 'That bag / barcode number is already recorded on another parcel. Each parcel must have a unique number.', details: {} },
        })
      }
      return reply.status(409).send({
        error: { code: 'DUPLICATE_OR_CONFLICT', message: 'This was already recorded, or someone else just recorded it. Refresh the page and check before trying again.', details: {} },
      })
    }
    if (prismaCode === 'P2003') {
      return reply.status(422).send({
        error: { code: 'RELATED_RECORD_NOT_FOUND', message: 'One of the selected records does not exist any more. Refresh the page and choose again.', details: {} },
      })
    }
    const message = error instanceof Error ? error.message : ''
    // A filter or value of the wrong kind that reached the database layer is the caller's mistake, not a crash.
    if (error instanceof Error && (error.name === 'PrismaClientValidationError' || /DecimalError|Invalid argument/i.test(message) && /\[DecimalError\]/.test(message))) {
      return reply.status(400).send({
        error: { code: 'INVALID_INPUT', message: 'One of the values sent is not valid. Check the filters and fields and try again.', details: {} },
      })
    }
    if (/invalid.*uuid/i.test(message) || /error creating uuid/i.test(message)) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Record not found.', details: {} },
      })
    }

    if (/violates check constraint/i.test(message)) {
      // A database safety rule stopped an impossible value (for example a negative amount).
      return reply.status(422).send({
        error: { code: 'VALUE_NOT_ALLOWED', message: 'That value is not allowed. Check the amounts and try again.', details: {} },
      })
    }

    app.log.error(error)

    const { statusCode, body } = errorResponse(error as Error)
    // Only while testing: say what failed, so a crash found by the fuzz test can be traced. Never in real use.
    if (process.env.NODE_ENV === 'test') (body.error.details as Record<string, unknown>).debug = String((error as Error)?.message ?? error).slice(0, 300)

    return reply.status(statusCode).send(body)

  })



  app.get('/health', async () => ({ ok: true, service: 'ship-erp-api', environment: env.APP_ENV }))



  app.get('/ready', async (_request, reply) => {

    try {

      await prisma.$queryRaw`SELECT 1`

      return { ok: true }

    } catch {

      return reply.status(503).send({ ok: false, error: 'database_unavailable' })

    }

  })



  await app.register(async (api) => {

    await api.register(authRoutes, { prefix: '/auth' })

    await api.register(customerRoutes, { prefix: '/customers' })

    await api.register(masterDataRoutes)

    await api.register(receivingRoutes, { prefix: '/receivings' })

    await api.register(shipmentRoutes, { prefix: '/shipments' })

    await api.register(loadRoutes, { prefix: '/loads' })

    await api.register(deliveryRoutes, { prefix: '/deliveries' })

    await api.register(driverRoutes, { prefix: '/drivers' })

    await api.register(employeeRoutes, { prefix: '/employees' })

    await api.register(merchantRoutes, { prefix: '/merchants' })

    await api.register(dashboardRoutes, { prefix: '/dashboard' })
    await api.register(workRoutes, { prefix: '/work' })

    await api.register(reportRoutes, { prefix: '/reports' })

    await api.register(settingsRoutes, { prefix: '/settings' })
    await api.register(userRoutes, { prefix: '/users' })

    await api.register(financeRoutes)

    await api.register(cashControlRoutes)

    await api.register(auditRoutes, { prefix: '/audit' })

    await api.register(driverMoneyRoutes)

    await api.register(moneyRoutes, { prefix: '/money' })

    await api.register(searchRoutes, { prefix: '/search' })

    await api.register(exportRoutes, { prefix: '/exports' })

    await api.register(documentRoutes, { prefix: '/documents' })
    await api.register(invoiceRoutes, { prefix: '/invoices' })

    await api.register(importRoutes, { prefix: '/imports' })

    await api.register(customerOrderRoutes, { prefix: '/customer-orders' })
    await api.register(portalRoutes, { prefix: '/portal' })
    await api.register(portalAdminRoutes)
    await api.register(operationsFlowRoutes)

    await api.register(webhookRoutes, { prefix: '/webhooks' })
    await api.register(whatsappNotificationRoutes, { prefix: '/whatsapp-notifications' })

  }, { prefix: '/api' })



  app.addHook('onClose', async () => {

    await prisma.$disconnect()

  })



  return app

}

