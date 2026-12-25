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
  readonly trustProxy: boolean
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

export type DatabaseSslMode = 'disable' | 'require' | 'verify-full'

export interface PostgresConfig {
  readonly engine: 'postgres'
  readonly host: string
  readonly port: number
  readonly name: string
  readonly username: string
  readonly password: string | undefined
  readonly poolMax: number
  readonly statementTimeoutMs: number
  readonly ssl: {
    readonly mode: DatabaseSslMode
    /** Trusted CA for verify-full. Without it the system trust store is used. */
    readonly caPath: string | undefined
    /** Optional client certificate pair for mutual TLS. */
    readonly certPath: string | undefined
    readonly keyPath: string | undefined
  }
}

export interface PgliteConfig {
  readonly engine: 'pglite'
  readonly dataDir: string | undefined
}

export type DatabaseConfig = PostgresConfig | PgliteConfig

export interface RedisConfig {
  readonly url: string
  readonly caPath: string | undefined
  readonly keyPrefix: string
  readonly commandTimeoutMs: number
}

export interface LocalStorageConfig {
  readonly driver: 'local'
  readonly directory: string
  readonly signedUrlTtlSeconds: number
}

export interface S3StorageConfig {
  readonly driver: 's3'
  readonly endpoint: string
  readonly region: string
  readonly bucket: string
  readonly accessKeyId: string
  readonly secretAccessKey: string
  readonly pathStyle: boolean
  readonly timeoutMs: number
  readonly signedUrlTtlSeconds: number
}

export type StorageConfig = LocalStorageConfig | S3StorageConfig

export interface AuthConfig {
  readonly jwtSecret: string
  readonly csrfSecret: string
}

export interface AppConfig {
  readonly environment: AppEnvironment
  readonly http: HttpConfig
  readonly logging: LoggingConfig
  readonly i18n: I18nConfig
  readonly database: DatabaseConfig
  readonly redis: RedisConfig | undefined
  readonly storage: StorageConfig
  readonly auth: AuthConfig
}
