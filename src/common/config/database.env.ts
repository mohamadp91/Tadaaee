import { z } from 'zod'

import type { AppEnvironment, DatabaseConfig } from './config.types'
import { filePath, type ReportIssue, wholeNumber } from './env-parsers'

export const DB_ENGINES = ['postgres', 'pglite'] as const
export const DB_SSL_MODES = ['disable', 'require', 'verify-full'] as const

export const databaseEnvShape = {
  DB_ENGINE: z.enum(DB_ENGINES),
  DB_HOST: z.string().min(1).max(255).optional(),
  DB_PORT: wholeNumber(1, 65_535).default(5432),
  DB_NAME: z.string().min(1).max(63).optional(),
  DB_APP_USERNAME: z.string().min(1).max(63).optional(),
  DB_PASSWORD: z.string().min(1).max(1024).optional(),
  DB_POOL_MAX: wholeNumber(1, 200).default(10),
  DB_STATEMENT_TIMEOUT_MS: wholeNumber(100, 600_000).default(10_000),
  DB_SSL_MODE: z.enum(DB_SSL_MODES).default('disable'),
  POSTGRES_CA_PATH: filePath.optional(),
  POSTGRES_APP_CERT_PATH: filePath.optional(),
  POSTGRES_APP_KEY_PATH: filePath.optional(),
  DB_PGLITE_DATA_DIR: filePath.optional(),
}

export type DatabaseEnv = z.output<z.ZodObject<typeof databaseEnvShape>>

export function refineDatabase(
  env: DatabaseEnv & { NODE_ENV: AppEnvironment },
  report: ReportIssue,
): void {
  const production = env.NODE_ENV === 'production'

  if (env.DB_ENGINE === 'pglite') {
    if (production)
      report('DB_ENGINE', 'pglite is for development and tests; use postgres in production')
    return
  }

  for (const [variable, value] of [
    ['DB_HOST', env.DB_HOST],
    ['DB_NAME', env.DB_NAME],
    ['DB_APP_USERNAME', env.DB_APP_USERNAME],
  ] as const) {
    if (value === undefined) report(variable, 'is required when DB_ENGINE is postgres')
  }

  const tls = env.DB_SSL_MODE !== 'disable'
  const hasCert = env.POSTGRES_APP_CERT_PATH !== undefined
  const hasKey = env.POSTGRES_APP_KEY_PATH !== undefined

  if (hasCert !== hasKey) {
    report(
      hasCert ? 'POSTGRES_APP_KEY_PATH' : 'POSTGRES_APP_CERT_PATH',
      'must be set together with the other client certificate file',
    )
  }
  if (!tls) {
    for (const [variable, value] of [
      ['POSTGRES_CA_PATH', env.POSTGRES_CA_PATH],
      ['POSTGRES_APP_CERT_PATH', env.POSTGRES_APP_CERT_PATH],
    ] as const) {
      if (value !== undefined) report(variable, 'requires DB_SSL_MODE to be require or verify-full')
    }
  }
  if (env.DB_SSL_MODE === 'require' && env.POSTGRES_CA_PATH !== undefined) {
    report('POSTGRES_CA_PATH', 'is only used with DB_SSL_MODE=verify-full')
  }

  if (production) {
    if (!tls)
      report(
        'DB_SSL_MODE',
        'must be require or verify-full in production (verify-full is recommended)',
      )
    if (env.DB_PASSWORD === undefined && !hasCert) {
      report('DB_PASSWORD', 'is required in production unless a client certificate is configured')
    }
  }
}

export function buildDatabaseConfig(env: DatabaseEnv): DatabaseConfig {
  if (env.DB_ENGINE === 'pglite') return { engine: 'pglite', dataDir: env.DB_PGLITE_DATA_DIR }

  return {
    engine: 'postgres',
    host: env.DB_HOST ?? '',
    port: env.DB_PORT,
    name: env.DB_NAME ?? '',
    username: env.DB_APP_USERNAME ?? '',
    password: env.DB_PASSWORD,
    poolMax: env.DB_POOL_MAX,
    statementTimeoutMs: env.DB_STATEMENT_TIMEOUT_MS,
    ssl: {
      mode: env.DB_SSL_MODE,
      caPath: env.POSTGRES_CA_PATH,
      certPath: env.POSTGRES_APP_CERT_PATH,
      keyPath: env.POSTGRES_APP_KEY_PATH,
    },
  }
}
