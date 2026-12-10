import { describe, expect, it } from 'bun:test'

import type { ReadinessCheck } from '@/api'
import { builtInCatalogs } from '@/common/i18n'
import { buildTestApp } from '@test/helpers/build-test-app'
import { type Envelope, readJson } from '@test/helpers/http'

const healthy: ReadinessCheck = { name: 'database', check: async () => true }
const failing: ReadinessCheck = { name: 'database', check: async () => false }
const throwing: ReadinessCheck = {
  name: 'cache',
  check: async () => {
    throw new Error('connect ECONNREFUSED 10.0.0.5:6379')
  },
}
const hanging: ReadinessCheck = { name: 'storage', check: () => new Promise<boolean>(() => {}) }

describe('GET /api/v1/health/live', () => {
  it('reports the process as alive with the standard envelope', async () => {
    const { request } = buildTestApp()
    const response = await request('/api/v1/health/live')
    const body = await readJson<Envelope<{ status: string }>>(response)

    expect(response.status).toBe(200)
    expect(body.status).toBe(200)
    expect(body.code).toBe('SERVICE_ALIVE')
    expect(body.message).toBe(builtInCatalogs.fa.common.serviceAlive)
    expect(body.path).toBe('/api/v1/health/live')
    expect(body.data).toEqual({ status: 'up' })
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false)
  })

  it('stays alive even when a dependency is down', async () => {
    const { request } = buildTestApp({ readinessChecks: [failing] })
    expect((await request('/api/v1/health/live')).status).toBe(200)
  })

  it('is only served under /api/v1', async () => {
    const { request } = buildTestApp()
    const response = await request('/health/live')
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(404)
    expect(body.code).toBe('ROUTE_NOT_FOUND')
  })
})

describe('GET /api/v1/health/ready', () => {
  it('is ready when no dependencies are registered', async () => {
    const { request } = buildTestApp()
    const response = await request('/api/v1/health/ready')
    const body = await readJson<Envelope<{ status: string }>>(response)

    expect(response.status).toBe(200)
    expect(body.code).toBe('SERVICE_READY')
    expect(body.data).toEqual({ status: 'ready' })
  })

  it('is ready when every dependency is healthy', async () => {
    const { request } = buildTestApp({ readinessChecks: [healthy, healthy] })
    expect((await request('/api/v1/health/ready')).status).toBe(200)
  })

  it('answers 503 when a dependency fails, without naming it to the client', async () => {
    const app = buildTestApp({ readinessChecks: [healthy, failing] })
    const response = await app.request('/api/v1/health/ready')
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(503)
    expect(body.code).toBe('SERVICE_UNAVAILABLE')
    expect(JSON.stringify(body)).not.toContain('database')
    expect(body.details).toBeUndefined()

    const [record] = app.logs.find('readiness.failed')
    expect(record?.check).toBe('database')
    expect(record?.level).toBe('warn')
  })

  it('answers 503 when a check throws, and keeps the vendor error out of the response', async () => {
    const app = buildTestApp({ readinessChecks: [throwing] })
    const response = await app.request('/api/v1/health/ready')

    expect(response.status).toBe(503)
    expect(await response.text()).not.toContain('ECONNREFUSED')
    expect(app.logs.find('readiness.error')).toHaveLength(1)
  })

  it('answers 503 when a check hangs, within the configured timeout', async () => {
    const app = buildTestApp({
      env: { HEALTH_CHECK_TIMEOUT_MS: '100' },
      readinessChecks: [hanging],
    })
    const started = performance.now()
    const response = await app.request('/api/v1/health/ready')

    expect(response.status).toBe(503)
    expect(performance.now() - started).toBeLessThan(2_000)
    expect(app.logs.find('readiness.timeout')[0]?.timeoutMs).toBe(100)
  })

  it('runs checks concurrently, so one slow check does not delay a failure beyond the timeout', async () => {
    const app = buildTestApp({
      env: { HEALTH_CHECK_TIMEOUT_MS: '200' },
      readinessChecks: [hanging, hanging, hanging],
    })
    const started = performance.now()
    await app.request('/api/v1/health/ready')

    expect(performance.now() - started).toBeLessThan(600)
  })
})
