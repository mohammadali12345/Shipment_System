import { buildApp } from './app.js'
import { env } from './config/env.js'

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
    const n = env.DB_CONNECTION_LIMIT ?? 10
    void Promise.all(Array.from({ length: n }, () => app.prisma.$queryRaw`SELECT 1`)).catch((err) => app.log.warn({ err }, 'database warm-up failed'))
  }
  warm()
  setInterval(warm, 120_000).unref()
}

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
