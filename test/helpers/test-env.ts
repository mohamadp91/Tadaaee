export type TestEnv = Record<string, string | undefined>

/** A valid, quiet configuration for in-process tests. Override per test. */
export function testEnv(overrides: TestEnv = {}): TestEnv {
  return { NODE_ENV: 'test', LOG_LEVEL: 'silent', DB_ENGINE: 'pglite', ...overrides }
}

/**
 * A complete, valid production configuration. Production demands TLS to PostgreSQL and
 * Redis, so tests that need `NODE_ENV=production` start from this instead of `testEnv`.
 */
export function productionEnv(overrides: TestEnv = {}): TestEnv {
  return testEnv({
    NODE_ENV: 'production',
    DB_ENGINE: 'postgres',
    DB_HOST: 'db.example.com',
    DB_NAME: 'tadaee',
    DB_APP_USERNAME: 'tadaee_app',
    DB_PASSWORD: 'not-a-real-password',
    DB_SSL_MODE: 'verify-full',
    REDIS_URL: 'rediss://:not-a-real-password@cache.example.com:6380',
    AUTH_JWT_SECRET: 'not-a-real-jwt-secret-with-at-least-32-chars',
    AUTH_CSRF_SECRET: 'not-a-real-csrf-secret-with-at-least-32-chars',
    ...overrides,
  })
}
