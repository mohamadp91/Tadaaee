import { afterEach, describe, expect, it } from 'bun:test'

import { type Envelope, readJson } from '@test/helpers/http'
import { postgres, postgresEnv, postgresTls, redis } from '@test/helpers/services'
import { type RunningServer, runServerToExit, startServer } from '@test/helpers/spawn-server'

const base = { NODE_ENV: 'development', HOST: '127.0.0.1', PORT: '0', LOG_LEVEL: 'info' }
const running: RunningServer[] = []

async function start(env: Record<string, string>): Promise<RunningServer> {
  const server = await startServer({ ...base, ...env })
  running.push(server)
  return server
}

afterEach(async () => {
  await Promise.all(running.splice(0).map((server) => server.stop().catch(() => 0)))
})

const events = (server: RunningServer) =>
  server.lines().map((line) => JSON.parse(line) as Record<string, unknown>)

const readyStatus = async (server: RunningServer) =>
  (await fetch(`${server.baseUrl}/api/v1/health/ready`)).status

describe('startup with the embedded database', () => {
  it('reports which dependencies are in use', async () => {
    const server = await start({ DB_ENGINE: 'pglite' })
    const listening = events(server).find((line) => line.event === 'server.listening')

    expect(listening).toMatchObject({ database: 'pglite', cache: false, storage: 'local' })
    expect(await readyStatus(server)).toBe(200)
  })
})

describe('startup when the database is unreachable', () => {
  const unreachable = {
    DB_ENGINE: 'postgres',
    DB_HOST: '127.0.0.1',
    DB_PORT: '1',
    DB_NAME: 'tadaee',
    DB_APP_USERNAME: 'tadaee_app',
    DB_PASSWORD: 'hunter2-sentinel-password',
  }

  it('refuses to start, says why in the logs, and never prints the password', async () => {
    const result = await runServerToExit({ ...base, ...unreachable })

    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain('startup.dependencyUnavailable')
    expect(result.stdout).not.toContain('server.listening')
    expect(result.stdout + result.stderr).not.toContain('hunter2-sentinel-password')
  })

  it('accepts a complete production configuration and fails only at the dependency check', async () => {
    const result = await runServerToExit({
      ...base,
      ...unreachable,
      NODE_ENV: 'production',
      DB_SSL_MODE: 'verify-full',
      REDIS_URL: 'rediss://:another-sentinel@127.0.0.1:1',
      AUTH_JWT_SECRET: 'jwt-secret-sentinel-with-more-than-32-characters',
      AUTH_CSRF_SECRET: 'csrf-secret-sentinel-with-more-than-32-characters',
    })

    expect(result.stderr).not.toContain('Invalid configuration')
    expect(result.stdout).toContain('startup.dependencyUnavailable')
    expect(result.stdout + result.stderr).not.toContain('another-sentinel')
  })
})

describe('startup with the cache', () => {
  it('starts even if Redis is configured but down, because the cache is optional', async () => {
    const server = await start({ DB_ENGINE: 'pglite', REDIS_URL: 'redis://127.0.0.1:1' })
    const listening = events(server).find((line) => line.event === 'server.listening')

    expect(listening?.cache).toBe(true)
    expect(await readyStatus(server)).toBe(200)
  })

  it.skipIf(redis.plainUrl === undefined)('starts with a live Redis', async () => {
    const server = await start({ DB_ENGINE: 'pglite', REDIS_URL: redis.plainUrl ?? '' })
    expect(await readyStatus(server)).toBe(200)
  })
})

describe.skipIf(!postgres.available)('startup against real PostgreSQL', () => {
  it('connects without TLS when configured to', async () => {
    const server = await start(postgresEnv({ DB_SSL_MODE: 'disable' }))
    const body = await readJson<Envelope>(await fetch(`${server.baseUrl}/api/v1/health/ready`))

    expect(body.code).toBe('SERVICE_READY')
  })

  it('connects over TLS without verification in require mode', async () => {
    const server = await start(postgresEnv({ DB_SSL_MODE: 'require' }))
    expect(await readyStatus(server)).toBe(200)
  })

  it.skipIf(!postgresTls)('connects over verified TLS with the right CA', async () => {
    const server = await start(
      postgresEnv({ DB_SSL_MODE: 'verify-full', POSTGRES_CA_PATH: postgres.caPath ?? '' }),
    )
    expect(await readyStatus(server)).toBe(200)
  })

  it.skipIf(!postgresTls || postgres.otherCaPath === undefined)(
    'refuses to start when the server certificate is not signed by the trusted CA',
    async () => {
      const result = await runServerToExit({
        ...base,
        ...postgresEnv({
          DB_SSL_MODE: 'verify-full',
          POSTGRES_CA_PATH: postgres.otherCaPath ?? '',
        }),
      })

      expect(result.exitCode).toBe(1)
      expect(result.stdout).toContain('startup.dependencyUnavailable')
    },
  )

  it('refuses to start with a wrong password and never prints it', async () => {
    const result = await runServerToExit({
      ...base,
      ...postgresEnv({ DB_PASSWORD: 'wrong-sentinel-password' }),
    })

    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain('startup.dependencyUnavailable')
    expect(result.stdout + result.stderr).not.toContain('wrong-sentinel-password')
  })
})
