import { afterEach, describe, expect, it } from 'bun:test'

import { builtInCatalogs } from '@/common/i18n'
import { type Envelope, readJson } from '@test/helpers/http'
import { type RunningServer, startServer } from '@test/helpers/spawn-server'

const baseEnv = {
  NODE_ENV: 'development',
  HOST: '127.0.0.1',
  PORT: '0',
  LOG_LEVEL: 'info',
  DB_ENGINE: 'pglite',
}
const running: RunningServer[] = []

async function start(env: Record<string, string> = {}): Promise<RunningServer> {
  const server = await startServer({ ...baseEnv, ...env })
  running.push(server)
  return server
}

afterEach(async () => {
  await Promise.all(running.splice(0).map((server) => server.stop().catch(() => 0)))
})

function parsed(server: RunningServer): Array<Record<string, unknown>> {
  return server.lines().map((line) => JSON.parse(line) as Record<string, unknown>)
}

describe('server startup', () => {
  it('boots, reports where it is listening, and serves liveness', async () => {
    const server = await start()
    const response = await fetch(`${server.baseUrl}/api/v1/health/live`)
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(200)
    expect(body.code).toBe('SERVICE_ALIVE')
    expect(response.headers.get('x-request-id')).not.toBeNull()

    const listening = parsed(server).find((line) => line.event === 'server.listening')
    expect(listening?.host).toBe('127.0.0.1')
    expect(listening?.port).toBe(server.port)
    expect(listening?.environment).toBe('development')
  })

  it('writes only valid JSON log lines to stdout', async () => {
    const server = await start()
    await fetch(`${server.baseUrl}/api/v1/health/live`)
    await fetch(`${server.baseUrl}/api/v1/nowhere`)

    expect(server.lines().length).toBeGreaterThanOrEqual(3)
    for (const line of server.lines()) expect(() => JSON.parse(line)).not.toThrow()
  })

  it('treats empty environment values as unset', async () => {
    const server = await start({ LOG_LEVEL: '', BODY_LIMIT_BYTES: '' })
    expect((await fetch(`${server.baseUrl}/api/v1/health/live`)).status).toBe(200)
  })

  it('answers in the default locale over real HTTP', async () => {
    const server = await start()
    const response = await fetch(`${server.baseUrl}/api/v1/nowhere`)
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(404)
    expect(body.message).toBe(builtInCatalogs.fa.errors.routeNotFound)
  })
})

describe('request handling over real HTTP', () => {
  it('rejects a body of an unsupported type with 415, and lets a bodiless POST through', async () => {
    const server = await start()
    const url = `${server.baseUrl}/api/v1/health/live`

    const withBody = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'payload',
    })
    const bodiless = await fetch(url, { method: 'POST' })

    expect(withBody.status).toBe(415)
    expect((await readJson<Envelope>(withBody)).code).toBe('UNSUPPORTED_MEDIA_TYPE')
    // No body, so the content-type guard passes it on; there is simply no POST route here.
    expect(bodiless.status).toBe(404)
  })

  it('rejects an oversized body with the 413 envelope, and an absurd one before the app sees it', async () => {
    const server = await start({ BODY_LIMIT_BYTES: '100' })
    const url = `${server.baseUrl}/api/v1/health/live`
    const headers = { 'content-type': 'application/json' }

    const slightlyOver = await fetch(url, { method: 'POST', headers, body: 'a'.repeat(150) })
    const absurd = await fetch(url, { method: 'POST', headers, body: 'a'.repeat(200_000) })

    expect(slightlyOver.status).toBe(413)
    expect((await readJson<Envelope>(slightlyOver)).code).toBe('PAYLOAD_TOO_LARGE')
    expect(absurd.status).toBe(413)
  })

  it('honors CORS over real HTTP', async () => {
    const server = await start({ CORS_ALLOWED_ORIGINS: 'https://app.example.com' })
    const url = `${server.baseUrl}/api/v1/health/live`

    const allowed = await fetch(url, { headers: { origin: 'https://app.example.com' } })
    const denied = await fetch(url, { headers: { origin: 'https://evil.example.com' } })

    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://app.example.com')
    expect(denied.headers.get('access-control-allow-origin')).toBeNull()
    expect(denied.headers.get('access-control-allow-credentials')).toBeNull()
  })
})

describe('graceful shutdown', () => {
  it.each([['SIGTERM' as const], ['SIGINT' as const]])(
    'exits 0 and logs the sequence on %s',
    async (signal) => {
      const server = await start()
      await fetch(`${server.baseUrl}/api/v1/health/live`)

      const exitCode = await server.stop(signal)
      const events = parsed(server).map((line) => line.event)

      expect(exitCode).toBe(0)
      expect(events).toContain('server.shutdownStarted')
      expect(events).toContain('server.shutdownCompleted')
      expect(events.indexOf('server.shutdownStarted')).toBeLessThan(
        events.indexOf('server.shutdownCompleted'),
      )
      expect(parsed(server).find((line) => line.event === 'server.shutdownStarted')?.signal).toBe(
        signal,
      )
    },
  )

  it('stops accepting connections after shutdown', async () => {
    const server = await start()
    await server.stop()

    await expect(fetch(`${server.baseUrl}/api/v1/health/live`)).rejects.toThrow()
  })
})
