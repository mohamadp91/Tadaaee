import { type Application, buildApplication } from '@/main'

const BODY_LIMIT_SLACK_BYTES = 64 * 1024
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
const IDLE_TIMEOUT_SECONDS = 30

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

function startApplication(): Application {
  try {
    return buildApplication()
  } catch (err) {
    return fail(err instanceof Error ? err.message : 'Startup failed for an unknown reason')
  }
}

const application = startApplication()
const { app, config, logger } = application

if (!(await application.checkDependencies())) {
  logger.fatal(
    { event: 'startup.dependencyUnavailable', database: config.database.engine },
    'A required dependency is unavailable; refusing to start',
  )
  process.exit(1)
}

const server = Bun.serve({
  hostname: config.http.host,
  port: config.http.port,
  fetch: app.fetch,
  maxRequestBodySize:
    Math.max(config.http.bodyLimitBytes, MAX_UPLOAD_BYTES) + BODY_LIMIT_SLACK_BYTES,
  idleTimeout: IDLE_TIMEOUT_SECONDS,
  error(err) {
    logger.error({ event: 'server.error', err }, 'Unhandled server error')
    return new Response(null, { status: 500 })
  },
})

logger.info(
  {
    event: 'server.listening',
    environment: config.environment,
    host: server.hostname,
    port: server.port,
    database: config.database.engine,
    cache: application.cache.enabled,
    storage: config.storage.driver,
  },
  'Server is listening',
)

let shuttingDown = false

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return
  shuttingDown = true

  logger.info({ event: 'server.shutdownStarted', signal }, 'Shutting down')

  const forceExit = setTimeout(() => {
    logger.error({ event: 'server.shutdownTimeout' }, 'Graceful shutdown timed out')
    process.exit(1)
  }, config.http.shutdownTimeoutMs)

  try {
    await server.stop()
    await application.shutdown()
    clearTimeout(forceExit)
    logger.info({ event: 'server.shutdownCompleted' }, 'Shutdown completed')
    process.exit(0)
  } catch (err) {
    logger.error({ event: 'server.shutdownFailed', err }, 'Shutdown failed')
    process.exit(1)
  }
}

process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))

process.on('unhandledRejection', (reason) => {
  logger.fatal({ event: 'process.unhandledRejection', err: reason }, 'Unhandled promise rejection')
  process.exit(1)
})

process.on('uncaughtException', (err) => {
  logger.fatal({ event: 'process.uncaughtException', err }, 'Uncaught exception')
  process.exit(1)
})
