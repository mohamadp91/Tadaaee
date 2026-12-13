import { resolve } from 'node:path'
import { sql } from 'drizzle-orm'

import type { DatabaseConfig } from '@/common/config'
import { createDatabase, type DatabaseConnection } from '@/common/database'
import { captureLogs } from './capture-logs'
import { postgres, postgresConfig, postgresTls } from './services'

export const FIXTURE_MIGRATIONS = resolve(import.meta.dir, '../fixtures/migrations')

export interface EngineUnderTest {
  readonly name: string
  readonly config: DatabaseConfig
}

/** PGlite always; real PostgreSQL too when the test environment provides one. */
export function enginesUnderTest(): EngineUnderTest[] {
  const engines: EngineUnderTest[] = [
    { name: 'pglite', config: { engine: 'pglite', dataDir: undefined } },
  ]
  if (postgres.available) {
    const ssl = postgresTls
      ? {
          mode: 'verify-full' as const,
          caPath: postgres.caPath,
          certPath: undefined,
          keyPath: undefined,
        }
      : { mode: 'disable' as const, caPath: undefined, certPath: undefined, keyPath: undefined }
    engines.push({ name: 'postgres', config: postgresConfig({ ssl }) })
  }
  return engines
}

export interface TestDatabase {
  readonly connection: DatabaseConnection
  /** Empties the test tables so each test starts from the same state. */
  reset(): Promise<void>
}

/** Opens a connection, applies the test migration, and returns it with a reset helper. */
export async function openTestDatabase(config: DatabaseConfig): Promise<TestDatabase> {
  const connection = createDatabase(config, {
    logger: captureLogs().logger,
    allowMigrations: true,
  })
  await connection.migrate(FIXTURE_MIGRATIONS)

  return {
    connection,
    reset: async () => {
      await connection.db.execute(sql`TRUNCATE TABLE items, counters`)
    },
  }
}
