import type { Database, DatabaseConnection } from '@/common/database'

/**
 * A database for tests that never touch the database (headers, CORS, errors, ...). It
 * reports healthy, and any attempt to run a query fails loudly, so a test that needs a
 * real database cannot silently pass against this one.
 */
export function createFakeDatabase(options: { healthy?: boolean } = {}): DatabaseConnection {
  const healthy = options.healthy ?? true

  const refuse = (): never => {
    throw new Error(
      'This test uses the fake database; build the app with a real connection instead',
    )
  }

  return {
    db: new Proxy({}, { get: refuse }) as unknown as Database,
    engine: 'pglite',
    check: async () => healthy,
    migrate: async () => refuse(),
    close: async () => {},
  }
}
