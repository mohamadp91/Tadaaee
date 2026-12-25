import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { sql } from 'drizzle-orm'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator'
import { drizzle as drizzlePg } from 'drizzle-orm/postgres-js'
import { migrate as migratePostgres } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'

import type { DatabaseConfig, PostgresConfig } from '@/common/config'
import type { Logger } from '@/common/logger'

export const DEFAULT_MIGRATIONS_FOLDER = './drizzle/migrations'

/**
 * The Drizzle surface shared by both engines. Table definitions live with their feature
 * (`*.model.ts`), so queries name tables directly and no schema generic is needed.
 */
export type Database<TSchema extends Record<string, unknown> = Record<string, never>> = PgDatabase<
  PgQueryResultHKT,
  TSchema
>

export interface DatabaseOptions {
  readonly logger: Logger
  /**
   * Allows `migrate()`. Only the migration command and automated tests set this. The
   * running application never does, so it cannot change the schema.
   */
  readonly allowMigrations?: boolean
}

export interface DatabaseConnection {
  readonly db: Database
  readonly engine: DatabaseConfig['engine']
  /** True if a trivial query succeeds. Never throws; failures are logged. */
  check(): Promise<boolean>
  migrate(migrationsFolder?: string): Promise<void>
  close(): Promise<void>
}

interface EngineOperations {
  migrate(migrationsFolder: string): Promise<void>
  close(): Promise<void>
}

function clientCertificate(ssl: PostgresConfig['ssl']) {
  if (ssl.certPath === undefined || ssl.keyPath === undefined) return {}
  return { cert: readFileSync(ssl.certPath, 'utf8'), key: readFileSync(ssl.keyPath, 'utf8') }
}

/**
 * `disable`     no TLS
 * `require`     encrypted, but the server certificate is not verified (protects against
 *               eavesdropping, not against an impostor)
 * `verify-full` encrypted, certificate chain and host name verified against `caPath`
 *               or the system trust store
 */
function postgresSsl(ssl: PostgresConfig['ssl']) {
  switch (ssl.mode) {
    case 'disable':
      return false
    case 'require':
      return { rejectUnauthorized: false, ...clientCertificate(ssl) }
    case 'verify-full':
      return {
        rejectUnauthorized: true,
        ...(ssl.caPath === undefined ? {} : { ca: readFileSync(ssl.caPath, 'utf8') }),
        ...clientCertificate(ssl),
      }
  }
}

// The switch is exhaustive: adding an engine to the config union is a compile error here
// until the new engine is handled. Creating a connection opens nothing; the first query
// (or `check()`) does.
export function createDatabase(
  config: DatabaseConfig,
  options: DatabaseOptions,
): DatabaseConnection {
  switch (config.engine) {
    case 'postgres': {
      const client = postgres({
        host: config.host,
        port: config.port,
        database: config.name,
        username: config.username,
        password: config.password,
        ssl: postgresSsl(config.ssl),
        max: config.poolMax,
        idle_timeout: 20,
        connect_timeout: 10,
        connection: {
          application_name: 'tadaee-api',
          statement_timeout: config.statementTimeoutMs,
        },
        onnotice: () => {},
      })
      const db = drizzlePg(client, { casing: 'snake_case' })

      return connectionFor(config, options, db, {
        migrate: (migrationsFolder) => migratePostgres(db, { migrationsFolder }),
        close: () => client.end({ timeout: 5 }),
      })
    }

    case 'pglite': {
      const clientPromise = PGlite.create(config.dataDir, { extensions: { pg_trgm } })
      const client = new Proxy({} as PGlite, {
        get(_target, property) {
          if (property === 'then') return undefined
          return (...args: unknown[]) =>
            clientPromise.then((instance) => {
              const value = Reflect.get(instance, property, instance) as unknown
              return typeof value === 'function' ? value.apply(instance, args) : value
            })
        },
      })
      const db = drizzlePglite(client, { casing: 'snake_case' })

      return connectionFor(config, options, db, {
        migrate: (migrationsFolder) => migratePglite(db, { migrationsFolder }),
        close: () => client.close(),
      })
    }
  }
}

function connectionFor(
  config: DatabaseConfig,
  { logger, allowMigrations = false }: DatabaseOptions,
  db: Database,
  operations: EngineOperations,
): DatabaseConnection {
  return {
    db,
    engine: config.engine,

    async check() {
      try {
        await db.execute(sql`SELECT 1`)
        return true
      } catch (err) {
        logger.error(
          { event: 'db.connectionCheckFailed', engine: config.engine, err },
          'Database connection check failed',
        )
        return false
      }
    },

    async migrate(migrationsFolder = DEFAULT_MIGRATIONS_FOLDER) {
      if (!allowMigrations) {
        throw new Error('Migrations are not allowed on this connection')
      }

      const started = Date.now()
      try {
        await operations.migrate(migrationsFolder)
        logger.info(
          {
            event: 'db.migrationCompleted',
            engine: config.engine,
            durationMs: Date.now() - started,
          },
          'Database migrations completed',
        )
      } catch (err) {
        logger.error(
          { event: 'db.migrationFailed', engine: config.engine, err },
          'Database migration failed',
        )
        throw err
      }
    },

    close: operations.close,
  }
}
