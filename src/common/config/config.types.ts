export const APP_ENVIRONMENTS = ['development', 'test', 'production'] as const
export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const

export type AppEnvironment = (typeof APP_ENVIRONMENTS)[number]
export type LogLevel = (typeof LOG_LEVELS)[number]

export interface HttpConfig {
  readonly host: string
  readonly port: number
  readonly bodyLimitBytes: number
  readonly corsAllowedOrigins: readonly string[]
  readonly trustIncomingRequestId: boolean
  readonly healthCheckTimeoutMs: number
  readonly shutdownTimeoutMs: number
}

export interface LoggingConfig {
  readonly level: LogLevel
}

export interface I18nConfig {
  readonly locales: readonly string[]
  readonly defaultLocale: string
}

export interface AppConfig {
  readonly environment: AppEnvironment
  readonly http: HttpConfig
  readonly logging: LoggingConfig
  readonly i18n: I18nConfig
}
