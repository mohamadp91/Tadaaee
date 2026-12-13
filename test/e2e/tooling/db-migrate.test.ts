import { afterEach, describe, expect, it } from 'bun:test'
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'

import { createDatabase } from '@/common/database'
import { captureLogs } from '@test/helpers/capture-logs'
import { postgres, postgresEnv, postgresConfig } from '@test/helpers/services'
import { runMigrateToExit } from '@test/helpers/spawn-server'
import { FIXTURE_MIGRATIONS } from '@test/helpers/test-database'

const folders: string[] = []
const scratch = () => {
  const folder = mkdtempSync(join(tmpdir(), 'tadaee-migrate-'))
  folders.push(folder)
  return folder
}
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

const base = { NODE_ENV: 'development', LOG_LEVEL: 'info' }
const events = (stdout: string) =>
  stdout
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line) as Record<string, unknown>)

describe('npm run db:migrate (embedded database)', () => {
  const embedded = (dataDir: string) => ({
    ...base,
    DB_ENGINE: 'pglite',
    DB_PGLITE_DATA_DIR: dataDir,
  })

  async function itemsTableExists(dataDir: string) {
    const connection = createDatabase(
      { engine: 'pglite', dataDir },
      { logger: captureLogs().logger },
    )
    try {
      await connection.db.execute(sql`SELECT count(*) FROM items`)
      return true
    } catch {
      return false
    } finally {
      await connection.close()
    }
  }

  it('applies pending migrations and exits 0', async () => {
    const dataDir = join(scratch(), 'db')
    const result = await runMigrateToExit(embedded(dataDir), ['--folder', FIXTURE_MIGRATIONS])

    expect(result.exitCode).toBe(0)
    expect(events(result.stdout).map((event) => event.event)).toContain('db.migrationCompleted')
    expect(await itemsTableExists(dataDir)).toBe(true)
  })

  it('is safe to run again: nothing is applied twice', async () => {
    const dataDir = join(scratch(), 'db')
    const env = embedded(dataDir)

    expect((await runMigrateToExit(env, ['--folder', FIXTURE_MIGRATIONS])).exitCode).toBe(0)
    expect((await runMigrateToExit(env, ['--folder', FIXTURE_MIGRATIONS])).exitCode).toBe(0)
    expect(await itemsTableExists(dataDir)).toBe(true)
  })

  it('exits 0 and says so when there are no migrations yet', async () => {
    const result = await runMigrateToExit(embedded(join(scratch(), 'db')), ['--folder', scratch()])

    expect(result.exitCode).toBe(0)
    expect(events(result.stdout).map((event) => event.event)).toContain('db.noMigrations')
  })

  it('exits 1 with a logged cause when a migration fails', async () => {
    const broken = scratch()
    cpSync(FIXTURE_MIGRATIONS, broken, { recursive: true })
    const sqlFile = readdirSync(broken).find((name) => name.endsWith('.sql')) ?? ''
    writeFileSync(join(broken, sqlFile), 'THIS IS NOT VALID SQL;')

    const result = await runMigrateToExit(embedded(join(scratch(), 'db')), ['--folder', broken])

    expect(result.exitCode).toBe(1)
    expect(events(result.stdout).map((event) => event.event)).toContain('db.migrationFailed')
  })

  it('exits 1 with a clear message when configuration is invalid', async () => {
    const result = await runMigrateToExit({ ...base, DB_ENGINE: 'sqlite' }, [])

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('DB_ENGINE')
  })
})

describe('npm run db:migrate (unreachable PostgreSQL)', () => {
  it('exits 1 and never prints the password', async () => {
    const result = await runMigrateToExit(
      {
        ...base,
        DB_ENGINE: 'postgres',
        DB_HOST: '127.0.0.1',
        DB_PORT: '1',
        DB_NAME: 'tadaee',
        DB_APP_USERNAME: 'tadaee_app',
        DB_PASSWORD: 'migrate-sentinel-password',
      },
      ['--folder', FIXTURE_MIGRATIONS],
    )

    expect(result.exitCode).toBe(1)
    expect(result.stdout + result.stderr).not.toContain('migrate-sentinel-password')
  })
})

describe.skipIf(!postgres.available)('npm run db:migrate (real PostgreSQL)', () => {
  it('applies the migrations over the configured connection, twice without harm', async () => {
    const env = { ...base, ...postgresEnv() }

    expect((await runMigrateToExit(env, ['--folder', FIXTURE_MIGRATIONS])).exitCode).toBe(0)
    expect((await runMigrateToExit(env, ['--folder', FIXTURE_MIGRATIONS])).exitCode).toBe(0)

    const connection = createDatabase(postgresConfig(), { logger: captureLogs().logger })
    try {
      await connection.db.execute(sql`SELECT count(*) FROM items`)
    } finally {
      await connection.close()
    }
  })

  it('exits 1 for a wrong password and never prints it', async () => {
    const result = await runMigrateToExit(
      { ...base, ...postgresEnv({ DB_PASSWORD: 'wrong-migrate-sentinel' }) },
      ['--folder', FIXTURE_MIGRATIONS],
    )

    expect(result.exitCode).toBe(1)
    expect(result.stdout + result.stderr).not.toContain('wrong-migrate-sentinel')
  })
})
