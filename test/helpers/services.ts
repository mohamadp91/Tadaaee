import type { PostgresConfig, RedisConfig } from '@/common/config'

/**
 * Real services are optional. Each variable below enables the tests that need it, and the
 * rest are skipped, so `npm test` works on a machine with nothing installed. CI and local
 * runs against Docker services set them (see the README, "Testing against real services").
 */
const env = process.env

export const postgres = {
  available: [
    env.TEST_POSTGRES_HOST,
    env.TEST_POSTGRES_PORT,
    env.TEST_POSTGRES_DB,
    env.TEST_POSTGRES_USER,
    env.TEST_POSTGRES_PASSWORD,
  ].every((value) => value !== undefined && value !== ''),
  /** A CA that signed the server certificate. Enables the TLS tests. */
  caPath: env.TEST_POSTGRES_CA_PATH,
  /** A CA that did not sign it, to prove verification rejects an untrusted server. */
  otherCaPath: env.TEST_POSTGRES_OTHER_CA_PATH,
}

export const postgresTls = postgres.available && postgres.caPath !== undefined

export function postgresConfig(overrides: Partial<PostgresConfig> = {}): PostgresConfig {
  return {
    engine: 'postgres',
    host: env.TEST_POSTGRES_HOST ?? '127.0.0.1',
    port: Number(env.TEST_POSTGRES_PORT ?? 5432),
    name: env.TEST_POSTGRES_DB ?? 'postgres',
    username: env.TEST_POSTGRES_USER ?? 'postgres',
    password: env.TEST_POSTGRES_PASSWORD,
    poolMax: 10,
    statementTimeoutMs: 10_000,
    ssl: { mode: 'disable', caPath: undefined, certPath: undefined, keyPath: undefined },
    ...overrides,
  }
}

/** Environment variables that make the real server process connect to the test database. */
export function postgresEnv(extra: Record<string, string> = {}): Record<string, string> {
  return {
    DB_ENGINE: 'postgres',
    DB_HOST: env.TEST_POSTGRES_HOST ?? '',
    DB_PORT: env.TEST_POSTGRES_PORT ?? '',
    DB_NAME: env.TEST_POSTGRES_DB ?? '',
    DB_APP_USERNAME: env.TEST_POSTGRES_USER ?? '',
    DB_PASSWORD: env.TEST_POSTGRES_PASSWORD ?? '',
    ...extra,
  }
}

export const redis = {
  plainUrl: env.TEST_REDIS_URL,
  tlsUrl: env.TEST_REDIS_TLS_URL,
  caPath: env.TEST_REDIS_CA_PATH,
  otherCaPath: env.TEST_REDIS_OTHER_CA_PATH,
}

export function redisConfig(url: string, overrides: Partial<RedisConfig> = {}): RedisConfig {
  return { url, caPath: undefined, keyPrefix: 'tadaee-test', commandTimeoutMs: 1_000, ...overrides }
}

export const s3 = {
  endpoint: env.TEST_S3_ENDPOINT,
  bucket: env.TEST_S3_BUCKET ?? 'tadaee-test',
  accessKeyId: env.TEST_S3_ACCESS_KEY_ID ?? 'test',
  secretAccessKey: env.TEST_S3_SECRET_ACCESS_KEY ?? 'test',
}
