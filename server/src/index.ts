import { buildApp } from './app.js'
import { env } from './config/env.js'
import { DEFAULT_CONNECTION_LIMIT } from './config/databaseUrl.js'
import { startWhatsappRetryWorker } from './services/notifications/whatsapp.js'

const app = await buildApp()

try {
  await app.listen({ port: env.PORT, host: env.HOST })
  app.log.info(`API (${env.APP_ENV}) listening on http://${env.HOST}:${env.PORT}`)
} catch (err) {
  app.log.error(err)
  process.exit(1)
}

// A far database (staging: Render -> Supabase) makes opening a connection slow (several round trips). Open the pool's
// connections right away and keep them alive, so the first screens after a quiet period are not the slow ones.
if (env.APP_ENV === 'staging' || env.APP_ENV === 'production') {
  const warm = () => {
    // Half the pool at most: keeps connections warm without taking every one the pooler allows.
    const n = Math.max(1, Math.floor((env.DB_CONNECTION_LIMIT ?? DEFAULT_CONNECTION_LIMIT) / 2))
    void Promise.all(Array.from({ length: n }, () => app.prisma.$queryRaw`SELECT 1`)).catch((err) => app.log.warn({ err }, 'database warm-up failed'))
  }
  warm()
  setInterval(warm, 120_000).unref()
}

// WhatsApp messages that failed for a passing reason are sent again by themselves (does nothing while WhatsApp is off).
const stopWhatsappRetries = startWhatsappRetryWorker(app.prisma, app.log)

// Stop cleanly: finish the requests in progress (money changes are transactions), then close the database.
let stopping = false
async function shutdown(signal: string) {
  if (stopping) return
  stopping = true
  app.log.info(`${signal} received, shutting down`)
  const forced = setTimeout(() => {
    app.log.error('shutdown took too long, forcing exit')
    process.exit(1)
  }, 25_000)
  forced.unref()
  stopWhatsappRetries()
  try {
    await app.close()
    process.exit(0)
  } catch (err) {
    app.log.error(err)
    process.exit(1)
  }
}
process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('unhandledRejection', (reason) => app.log.error({ err: reason }, 'unhandled promise rejection'))
// A programming error nobody caught leaves the process in an unknown state: record it and stop, so the host restarts a
// clean copy (money changes are transactions, so nothing half-written is kept).
process.on('uncaughtException', (err) => {
  app.log.fatal({ err }, 'uncaught exception, stopping')
  setTimeout(() => process.exit(1), 200).unref()
})
