import { afterEach, describe, expect, it } from 'bun:test'
import { sql } from 'drizzle-orm'

import type { DatabaseConfig, PostgresConfig } from '@/common/config'
import { createDatabase, type DatabaseConnection } from '@/common/database'
import { captureLogs } from '@test/helpers/capture-logs'
import { postgres, postgresConfig, postgresTls } from '@test/helpers/services'
import { FIXTURE_MIGRATIONS } from '@test/helpers/test-database'

const open: DatabaseConnection[] = []

function connect(config: DatabaseConfig, allowMigrations = false) {
  const logs = captureLogs()
  const connection = createDatabase(config, { logger: logs.logger, allowMigrations })
  open.push(connection)
  return { connection, logs }
}

afterEach(async () => {
  await Promise.all(open.splice(0).map((connection) => connection.close().catch(() => {})))
})

const ssl = (overrides: Partial<PostgresConfig['ssl']>): PostgresConfig['ssl'] => ({
  mode: 'disable',
  caPath: undefined,
  certPath: undefined,
  keyPath: undefined,
  ...overrides,
})

async function scalar(connection: DatabaseConnection, query: ReturnType<typeof sql>) {
  const rows = (await connection.db.execute(query)) as unknown as Array<Record<string, unknown>>
  return Object.values(rows[0] ?? {})[0]
}

describe('embedded database (PGlite)', () => {
  const memory: DatabaseConfig = { engine: 'pglite', dataDir: undefined }

  it('answers the connection check', async () => {
    expect(await connect(memory).connection.check()).toBe(true)
  })

  it('refuses to migrate unless migrations were explicitly allowed', async () => {
    const { connection } = connect(memory)

    await expect(connection.migrate(FIXTURE_MIGRATIONS)).rejects.toThrow('not allowed')
  })

  it('applies migrations once, and applying them again changes nothing', async () => {
    const { connection, logs } = connect(memory, true)

    await connection.migrate(FIXTURE_MIGRATIONS)
    await connection.migrate(FIXTURE_MIGRATIONS)

    expect(await connection.check()).toBe(true)
    await connection.db.execute(sql`SELECT count(*) FROM items`)
    expect(logs.find('db.migrationCompleted')).toHaveLength(2)
  })

  it('logs and rethrows when a migration cannot be applied', async () => {
    const { connection, logs } = connect(memory, true)

    await expect(connection.migrate('/no/such/migrations')).rejects.toThrow()
    expect(logs.find('db.migrationFailed')).toHaveLength(1)
  })

  it('reports unhealthy after it is closed, and logs why', async () => {
    const { connection, logs } = connect(memory)
    await connection.close()

    expect(await connection.check()).toBe(false)
    expect(logs.find('db.connectionCheckFailed')).toHaveLength(1)
  })
})

describe.skipIf(!postgres.available)('PostgreSQL', () => {
  const tlsInUse = async (config: PostgresConfig) =>
    scalar(
      connect(config).connection,
      sql`SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()`,
    )

  it('connects without TLS when TLS is disabled', async () => {
    expect(await tlsInUse(postgresConfig({ ssl: ssl({ mode: 'disable' }) }))).toBe(false)
  })

  it('connects over TLS in require mode, without verifying the certificate', async () => {
    expect(await tlsInUse(postgresConfig({ ssl: ssl({ mode: 'require' }) }))).toBe(true)
  })

  describe.skipIf(!postgresTls)('verify-full', () => {
    it('connects over TLS when the certificate is signed by the trusted CA', async () => {
      const config = postgresConfig({ ssl: ssl({ mode: 'verify-full', caPath: postgres.caPath }) })
      expect(await tlsInUse(config)).toBe(true)
    })

    it('refuses a server whose certificate the CA did not sign', async () => {
      const { connection, logs } = connect(
        postgresConfig({ ssl: ssl({ mode: 'verify-full', caPath: postgres.otherCaPath }) }),
      )

      expect(await connection.check()).toBe(false)
      expect(logs.find('db.connectionCheckFailed')).toHaveLength(1)
    })

    it('refuses a self-signed server when no CA is supplied, because the system store does not trust it', async () => {
      const { connection } = connect(postgresConfig({ ssl: ssl({ mode: 'verify-full' }) }))
      expect(await connection.check()).toBe(false)
    })
  })

  it('reports unhealthy for a wrong password, without logging the password', async () => {
    const { connection, logs } = connect(postgresConfig({ password: 'wrong-sentinel-password' }))

    expect(await connection.check()).toBe(false)
    expect(logs.text()).not.toContain('wrong-sentinel-password')
  })

  it('reports unhealthy when nothing listens on the port', async () => {
    expect(await connect(postgresConfig({ port: 1 })).connection.check()).toBe(false)
  })

  it('applies the statement timeout and application name to the session', async () => {
    const { connection } = connect(postgresConfig({ statementTimeoutMs: 4_321 }))

    expect(await scalar(connection, sql`SHOW statement_timeout`)).toBe('4321ms')
    expect(await scalar(connection, sql`SHOW application_name`)).toBe('tadaee-api')
  })

  it('migrates only when allowed, and idempotently', async () => {
    const config = postgresConfig()
    await expect(connect(config).connection.migrate(FIXTURE_MIGRATIONS)).rejects.toThrow(
      'not allowed',
    )

    const { connection } = connect(config, true)
    await connection.migrate(FIXTURE_MIGRATIONS)
    await connection.migrate(FIXTURE_MIGRATIONS)
    await connection.db.execute(sql`SELECT count(*) FROM items`)
  })

  it('opens no connection until it is used', async () => {
    const { connection } = connect(postgresConfig({ port: 1 }))
    // Creating the connection to an unreachable server must not throw or hang.
    expect(connection.engine).toBe('postgres')
  })
})
