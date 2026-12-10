import { Hono } from 'hono'

import { API_V1_BASE_PATH, createApiV1, createHealthModule, type ReadinessCheck } from '@/api'
import { type AppConfig, type EnvSource, loadConfig, type SecretProvider } from '@/common/config'
import {
  type ApiModule,
  type AppEnv,
  createErrorHandler,
  createNotFoundHandler,
  type ErrorTranslator,
} from '@/common/http'
import { builtInCatalogs, createI18n, type I18n } from '@/common/i18n'
import { createLogger, type Logger } from '@/common/logger'
import { locale, requestId, requestLogger } from '@/common/middleware'
import {
  corsPolicy,
  requestBodyLimit,
  requireContentType,
  securityHeaders,
} from '@/common/security'

export interface BuildApplicationOptions {
  readonly env?: EnvSource
  readonly secretProvider?: SecretProvider
  readonly logger?: Logger
  readonly i18n?: I18n
  readonly readinessChecks?: readonly ReadinessCheck[]
  readonly modules?: readonly ApiModule[]
  readonly errorTranslators?: readonly ErrorTranslator[]
}

export interface Application {
  readonly app: Hono<AppEnv>
  readonly config: AppConfig
  readonly logger: Logger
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

  const app = new Hono<AppEnv>()

  app.use('*', requestId({ trustIncoming: config.http.trustIncomingRequestId }))
  app.use('*', locale(i18n))
  app.use('*', requestLogger(logger))
  app.use('*', securityHeaders({ environment: config.environment }))
  app.use('*', corsPolicy({ allowedOrigins: config.http.corsAllowedOrigins }))
  app.use('*', requestBodyLimit({ maxBytes: config.http.bodyLimitBytes }))
  app.use(`${API_V1_BASE_PATH}/*`, requireContentType(['application/json']))

  app.route(
    API_V1_BASE_PATH,
    createApiV1([
      createHealthModule({
        readinessChecks: options.readinessChecks ?? [],
        checkTimeoutMs: config.http.healthCheckTimeoutMs,
      }),
      ...(options.modules ?? []),
    ]),
  )

  app.onError(createErrorHandler({ logger, i18n, translators: options.errorTranslators ?? [] }))
  app.notFound(createNotFoundHandler({ i18n }))

  const shutdown = async (): Promise<void> => {}

  return { app, config, logger, shutdown }
}
