import { describe, expect, it } from 'bun:test'

import { runServerToExit } from '@test/helpers/spawn-server'

const valid = {
  NODE_ENV: 'development',
  HOST: '127.0.0.1',
  PORT: '0',
  LOG_LEVEL: 'info',
  DB_ENGINE: 'pglite',
}

const postgresDev = {
  ...valid,
  DB_ENGINE: 'postgres',
  DB_HOST: 'db.internal',
  DB_NAME: 'tadaee',
  DB_APP_USERNAME: 'tadaee_app',
}

const production = {
  ...postgresDev,
  NODE_ENV: 'production',
  DB_PASSWORD: 'db-password-sentinel',
  DB_SSL_MODE: 'verify-full',
  REDIS_URL: 'rediss://:redis-password-sentinel@cache.internal:6380',
  AUTH_JWT_SECRET: 'jwt-secret-sentinel-with-more-than-32-characters',
  AUTH_CSRF_SECRET: 'csrf-secret-sentinel-with-more-than-32-characters',
}

interface Case {
  readonly name: string
  readonly env: Record<string, string>
  readonly expects: readonly string[]
  readonly neverEchoes?: string
}

const cases: readonly Case[] = [
  { name: 'NODE_ENV is missing', env: { ...valid, NODE_ENV: '' }, expects: ['NODE_ENV'] },
  {
    name: 'NODE_ENV is not a known environment',
    env: { ...valid, NODE_ENV: 'staging' },
    expects: ['NODE_ENV'],
    neverEchoes: 'staging',
  },
  {
    name: 'PORT is out of range',
    env: { ...valid, PORT: '70000' },
    expects: ['PORT', 'at most 65535'],
  },
  {
    name: 'PORT is not a number',
    env: { ...valid, PORT: 'super-secret-value-123' },
    expects: ['PORT', 'must be a whole number'],
    neverEchoes: 'super-secret-value-123',
  },
  {
    name: 'LOG_LEVEL is unknown',
    env: { ...valid, LOG_LEVEL: 'verbose' },
    expects: ['LOG_LEVEL'],
    neverEchoes: 'verbose',
  },
  {
    name: 'a CORS origin is a wildcard',
    env: { ...valid, CORS_ALLOWED_ORIGINS: '*' },
    expects: ['CORS_ALLOWED_ORIGINS', 'no wildcard'],
  },
  {
    name: 'a CORS origin has a trailing slash',
    env: { ...valid, CORS_ALLOWED_ORIGINS: 'https://app.example.com/' },
    expects: ['CORS_ALLOWED_ORIGINS'],
    neverEchoes: 'app.example.com',
  },
  {
    name: 'a CORS origin has a path',
    env: { ...valid, CORS_ALLOWED_ORIGINS: 'https://app.example.com/admin' },
    expects: ['CORS_ALLOWED_ORIGINS'],
  },
  {
    name: 'production allows only https CORS origins',
    env: { ...valid, NODE_ENV: 'production', CORS_ALLOWED_ORIGINS: 'http://app.example.com' },
    expects: ['CORS_ALLOWED_ORIGINS', 'only https origins in production'],
  },
  {
    name: 'BODY_LIMIT_BYTES is zero',
    env: { ...valid, BODY_LIMIT_BYTES: '0' },
    expects: ['BODY_LIMIT_BYTES', 'at least 1'],
  },
  {
    name: 'TRUST_INCOMING_REQUEST_ID is not a boolean',
    env: { ...valid, TRUST_INCOMING_REQUEST_ID: 'yes' },
    expects: ['TRUST_INCOMING_REQUEST_ID', '"true" or "false"'],
  },
  {
    name: 'the default locale is not among the supported locales',
    env: { ...valid, I18N_DEFAULT_LOCALE: 'de' },
    expects: ['I18N_DEFAULT_LOCALE', 'I18N_LOCALES'],
  },
  {
    name: 'a locale has an invalid format',
    env: { ...valid, I18N_LOCALES: 'fa,../etc' },
    expects: ['I18N_LOCALES'],
    neverEchoes: '../etc',
  },
  {
    name: 'a configured locale has no translation catalog',
    env: { ...valid, I18N_LOCALES: 'fa,xx' },
    expects: ['No translation catalog', '"xx"'],
  },
  { name: 'DB_ENGINE is missing', env: { ...valid, DB_ENGINE: '' }, expects: ['DB_ENGINE'] },
  {
    name: 'DB_ENGINE is unknown',
    env: { ...valid, DB_ENGINE: 'sqlite' },
    expects: ['DB_ENGINE'],
    neverEchoes: 'sqlite',
  },
  {
    name: 'postgres is chosen without a host, name, or user',
    env: { ...valid, DB_ENGINE: 'postgres', DB_PASSWORD: 'db-password-sentinel' },
    expects: ['DB_HOST', 'DB_NAME', 'DB_APP_USERNAME', 'is required when DB_ENGINE is postgres'],
    neverEchoes: 'db-password-sentinel',
  },
  {
    name: 'DB_SSL_MODE is unknown',
    env: { ...postgresDev, DB_SSL_MODE: 'prefer' },
    expects: ['DB_SSL_MODE'],
  },
  {
    name: 'DB_PORT is zero',
    env: { ...postgresDev, DB_PORT: '0' },
    expects: ['DB_PORT', 'at least 1'],
  },
  {
    name: 'a CA file is given while TLS is disabled',
    env: { ...postgresDev, POSTGRES_CA_PATH: '/certs/ca.pem' },
    expects: ['POSTGRES_CA_PATH', 'requires DB_SSL_MODE'],
  },
  {
    name: 'a CA file is given in require mode, which would not verify it',
    env: { ...postgresDev, DB_SSL_MODE: 'require', POSTGRES_CA_PATH: '/certs/ca.pem' },
    expects: ['POSTGRES_CA_PATH', 'only used with DB_SSL_MODE=verify-full'],
  },
  {
    name: 'a client certificate is given without its key',
    env: { ...postgresDev, DB_SSL_MODE: 'verify-full', POSTGRES_APP_CERT_PATH: '/certs/app.pem' },
    expects: ['POSTGRES_APP_KEY_PATH', 'together'],
  },
  {
    name: 'production uses the embedded database',
    env: { ...production, DB_ENGINE: 'pglite' },
    expects: ['DB_ENGINE', 'pglite is for development'],
  },
  {
    name: 'production disables TLS to the database',
    env: { ...production, DB_SSL_MODE: 'disable' },
    expects: ['DB_SSL_MODE', 'production'],
    neverEchoes: 'db-password-sentinel',
  },
  {
    name: 'production has neither a password nor a client certificate',
    env: { ...production, DB_PASSWORD: '' },
    expects: ['DB_PASSWORD', 'required in production'],
  },
  {
    name: 'REDIS_URL is not a redis URL',
    env: { ...valid, REDIS_URL: 'ftp://:redis-password-sentinel@cache.internal' },
    expects: ['REDIS_URL', 'redis:// or rediss://'],
    neverEchoes: 'redis-password-sentinel',
  },
  {
    name: 'production has no Redis URL',
    env: { ...production, REDIS_URL: '' },
    expects: ['REDIS_URL', 'required in production'],
  },
  {
    name: 'production uses Redis without TLS',
    env: { ...production, REDIS_URL: 'redis://:redis-password-sentinel@cache.internal:6379' },
    expects: ['REDIS_URL', 'rediss://'],
    neverEchoes: 'redis-password-sentinel',
  },
  {
    name: 'a Redis CA file is given for a non-TLS URL',
    env: { ...valid, REDIS_URL: 'redis://cache.internal', REDIS_CA_PATH: '/certs/ca.pem' },
    expects: ['REDIS_CA_PATH', 'rediss://'],
  },
  {
    name: 'the Redis key prefix has unsafe characters',
    env: { ...valid, REDIS_KEY_PREFIX: 'bad prefix!' },
    expects: ['REDIS_KEY_PREFIX'],
    neverEchoes: 'bad prefix!',
  },
  {
    name: 'STORAGE_DRIVER is unknown',
    env: { ...valid, STORAGE_DRIVER: 'ftp' },
    expects: ['STORAGE_DRIVER'],
    neverEchoes: 'ftp',
  },
  {
    name: 's3 is chosen without its settings',
    env: { ...valid, STORAGE_DRIVER: 's3', S3_SECRET_ACCESS_KEY: 's3-secret-sentinel' },
    expects: [
      'S3_ENDPOINT',
      'S3_BUCKET',
      'S3_ACCESS_KEY_ID',
      'is required when STORAGE_DRIVER is s3',
    ],
    neverEchoes: 's3-secret-sentinel',
  },
  {
    name: 'the S3 bucket name is invalid',
    env: { ...valid, STORAGE_DRIVER: 's3', S3_BUCKET: 'Bad_Bucket' },
    expects: ['S3_BUCKET', 'valid bucket name'],
  },
  {
    name: 'production uses an http S3 endpoint',
    env: {
      ...production,
      STORAGE_DRIVER: 's3',
      S3_ENDPOINT: 'http://s3.example.com',
      S3_BUCKET: 'tadaee-media',
      S3_ACCESS_KEY_ID: 'key',
      S3_SECRET_ACCESS_KEY: 's3-secret-sentinel',
    },
    expects: ['S3_ENDPOINT', 'https in production'],
    neverEchoes: 's3-secret-sentinel',
  },
]

describe('startup with invalid configuration', () => {
  it.each(cases)('refuses to start when $name', async ({ env, expects, neverEchoes }) => {
    const result = await runServerToExit(env)

    expect(result.exitCode).toBe(1)
    for (const text of expects) expect(result.stderr).toContain(text)
    expect(result.stdout).not.toContain('server.listening')
    if (neverEchoes !== undefined) {
      expect(result.stderr).not.toContain(neverEchoes)
      expect(result.stdout).not.toContain(neverEchoes)
    }
  })

  it('never prints any secret, even when several settings are wrong at once', async () => {
    const result = await runServerToExit({
      ...production,
      DB_SSL_MODE: 'disable',
      REDIS_URL: 'redis://:redis-password-sentinel@cache.internal:6379',
      STORAGE_DRIVER: 's3',
      S3_ENDPOINT: 'http://s3.example.com',
      S3_SECRET_ACCESS_KEY: 's3-secret-sentinel',
    })

    expect(result.exitCode).toBe(1)
    for (const secret of [
      'db-password-sentinel',
      'redis-password-sentinel',
      's3-secret-sentinel',
    ]) {
      expect(result.stdout + result.stderr).not.toContain(secret)
    }
  })

  it('reports every problem at once, not only the first', async () => {
    const result = await runServerToExit({
      ...valid,
      PORT: 'abc',
      LOG_LEVEL: 'loud',
    })

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('2 problem(s)')
    expect(result.stderr).toContain('PORT')
    expect(result.stderr).toContain('LOG_LEVEL')
  })

  it('does not print a stack trace for a configuration error', async () => {
    const result = await runServerToExit({ ...valid, PORT: 'abc' })

    expect(result.stderr).not.toContain('    at ')
  })
})
