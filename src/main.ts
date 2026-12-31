import { Hono } from 'hono'
import type { MiddlewareHandler } from 'hono'

import {
  API_V1_BASE_PATH,
  createApiV1,
  createAuditRecorder,
  createAuthModule,
  createEditorialModules,
  createHealthModule,
  createSiteModules,
  createSiteMediaLookup,
  createCommunityModules,
  type ReadinessCheck,
} from '@/api'
import { type AppConfig, type EnvSource, loadConfig, type SecretProvider } from '@/common/config'
import {
  type ApiModule,
  type AppEnv,
  createErrorHandler,
  createNotFoundHandler,
  type ErrorTranslator,
} from '@/common/http'
import { type Cache, createDisabledCache, createRedisCache } from '@/common/cache'
import {
  createDatabase,
  createPostgresErrorTranslator,
  type DatabaseConnection,
} from '@/common/database'
import { builtInCatalogs, createI18n, type I18n } from '@/common/i18n'
import { createLogger, type Logger } from '@/common/logger'
import { locale, requestId, requestLogger } from '@/common/middleware'
import {
  corsPolicy,
  requestBodyLimit,
  rateLimit,
  requireContentType,
  securityHeaders,
} from '@/common/security'
import { createFileStorage, type FileStorage } from '@/common/storage'

export interface BuildApplicationOptions {
  readonly env?: EnvSource
  readonly secretProvider?: SecretProvider
  readonly logger?: Logger
  readonly i18n?: I18n
  readonly readinessChecks?: readonly ReadinessCheck[]
  readonly modules?: readonly ApiModule[]
  readonly errorTranslators?: readonly ErrorTranslator[]
  readonly database?: DatabaseConnection
  readonly cache?: Cache
  readonly storage?: FileStorage
}

export interface Application {
  readonly app: Hono<AppEnv>
  readonly config: AppConfig
  readonly logger: Logger
  readonly database: DatabaseConnection
  readonly cache: Cache
  readonly storage: FileStorage

  checkDependencies(): Promise<boolean>
  shutdown(): Promise<void>
}

export function buildApplication(options: BuildApplicationOptions = {}): Application {
  const config = loadConfig({
    ...(options.env === undefined ? {} : { env: options.env }),
    ...(options.secretProvider === undefined ? {} : { secretProvider: options.secretProvider }),
  })

  const logger = options.logger ?? createLogger({ level: config.logging.level })

  const i18n =
    options.i18n ??
    createI18n({
      locales: config.i18n.locales,
      defaultLocale: config.i18n.defaultLocale,
      catalogs: builtInCatalogs,
      onMissingTranslation: ({ locale: missingLocale, key }) =>
        logger.warn(
          { event: 'i18n.missingTranslation', locale: missingLocale, key },
          'Translation is missing',
        ),
    })

  const database = options.database ?? createDatabase(config.database, { logger })
  const cache =
    options.cache ??
    (config.redis === undefined
      ? createDisabledCache()
      : createRedisCache({ config: config.redis, logger }))
  const storage = options.storage ?? createFileStorage(config.storage, logger)

  const app = new Hono<AppEnv>()
  const UPLOAD_PATH = `${API_V1_BASE_PATH}/admin/media`
  const exceptUpload =
    (middleware: MiddlewareHandler<AppEnv>): MiddlewareHandler<AppEnv> =>
    (c, next) =>
      c.req.method === 'POST' && c.req.path === UPLOAD_PATH ? next() : middleware(c, next)

  app.use('*', requestId({ trustIncoming: config.http.trustIncomingRequestId }))
  app.use('*', locale(i18n))
  app.use('*', requestLogger(logger))
  app.use('*', securityHeaders({ environment: config.environment }))
  app.use('*', corsPolicy({ allowedOrigins: config.http.corsAllowedOrigins }))
  app.use('*', exceptUpload(requestBodyLimit({ maxBytes: config.http.bodyLimitBytes })))
  app.use(`${API_V1_BASE_PATH}/*`, exceptUpload(requireContentType(['application/json'])))
  const limit = (max: number, minutes: number) =>
    rateLimit({ max, windowMs: minutes * 60_000, trustProxy: config.http.trustProxy })
  const PUBLIC = `${API_V1_BASE_PATH}/public`
  app.on('POST', `${API_V1_BASE_PATH}/admin/auth/sign-in`, limit(30, 15))
  app.on('POST', `${PUBLIC}/content/:slug/comments`, limit(5, 10))
  app.on('PUT', `${PUBLIC}/content/:slug/rating`, limit(30, 10))
  app.on('GET', `${PUBLIC}/search`, limit(60, 1))
  app.on('GET', `${PUBLIC}/search/counts`, limit(60, 1))

  const auth = createAuthModule(database.db, createAuditRecorder(database.db), {
    jwtSecret: config.auth.jwtSecret,
    csrfSecret: config.auth.csrfSecret,
    secureCookies: config.environment === 'production',
    allowedOrigins: config.http.corsAllowedOrigins,
  })

  app.route(
    API_V1_BASE_PATH,
    createApiV1([
      createHealthModule({
        readinessChecks: [
          { name: 'database', check: () => database.check() },
          ...(options.readinessChecks ?? []),
        ],
        checkTimeoutMs: config.http.healthCheckTimeoutMs,
      }),
      auth.module,
      auth.userModule,
      auth.profileModule,
      ...createSiteModules(database.db, createAuditRecorder(database.db), auth),
      ...createCommunityModules(database.db, createAuditRecorder(database.db), auth, {
        secureCookies: config.environment === 'production',
      }),
      ...createEditorialModules(
        database.db,
        createAuditRecorder(database.db),
        storage,
        auth,
        createSiteMediaLookup(database.db),
      ),
      ...(options.modules ?? []),
    ]),
  )

  app.onError(
    createErrorHandler({
      logger,
      i18n,
      translators: [...(options.errorTranslators ?? []), createPostgresErrorTranslator()],
    }),
  )
  app.notFound(createNotFoundHandler({ i18n }))

  const checkDependencies = (): Promise<boolean> => database.check()

  const owned: Array<{ name: string; close: () => Promise<void> }> = []
  if (options.storage === undefined) owned.push({ name: 'storage', close: () => storage.close() })
  if (options.cache === undefined) owned.push({ name: 'cache', close: () => cache.close() })
  if (options.database === undefined)
    owned.push({ name: 'database', close: () => database.close() })

  const shutdown = async (): Promise<void> => {
    const results = await Promise.allSettled(owned.map((resource) => resource.close()))
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        logger.error(
          { event: 'app.closeFailed', resource: owned[index]?.name, err: result.reason },
          'Failed to close a resource during shutdown',
        )
      }
    })
  }

  return { app, config, logger, database, cache, storage, checkDependencies, shutdown }
}
