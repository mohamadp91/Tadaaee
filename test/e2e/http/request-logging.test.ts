import { describe, expect, it } from 'bun:test'

import { buildTestApp, TEST_PREFIX } from '@test/helpers/build-test-app'
import { jsonBody } from '@test/helpers/http'

const LIVE = '/api/v1/health/live'

describe('request logging', () => {
  it('writes exactly one completion line per request with the key fields', async () => {
    const app = buildTestApp()
    const response = await app.request(LIVE)
    const lines = app.logs.find('request.completed')

    expect(lines).toHaveLength(1)
    const [line] = lines
    expect(line?.method).toBe('GET')
    expect(line?.path).toBe(LIVE)
    expect(line?.route).toBe(LIVE)
    expect(line?.status).toBe(200)
    expect(typeof line?.durationMs).toBe('number')
    expect(line?.durationMs as number).toBeGreaterThanOrEqual(0)
    expect(line?.requestId).toBe(response.headers.get('x-request-id'))
    expect(line?.msg).toBe('Request completed')
  })

  it('logs the route template for parameterized routes, not the concrete path', async () => {
    const app = buildTestApp()
    await app.request(`${TEST_PREFIX}/errors/forbidden`)

    expect(app.logs.find('request.completed')[0]?.route).toBe(`${TEST_PREFIX}/errors/:kind`)
  })

  it('uses a level that matches the outcome', async () => {
    const app = buildTestApp()
    await app.request(LIVE)
    await app.request('/api/v1/nowhere')
    await app.request(`${TEST_PREFIX}/boom`)

    const levels = app.logs.find('request.completed').map((line) => line.level)
    expect(levels).toEqual(['info', 'warn', 'error'])
  })

  it('omits the route for a request that matched none', async () => {
    const app = buildTestApp()
    await app.request('/api/v1/nowhere')

    const [line] = app.logs.find('request.completed')
    expect(line?.status).toBe(404)
    expect(line).not.toHaveProperty('route')
  })

  it('logs a request blocked by a middleware, such as an oversized body', async () => {
    const app = buildTestApp({ env: { BODY_LIMIT_BYTES: '10' } })
    await app.request(`${TEST_PREFIX}/echo-size`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'a'.repeat(50),
    })

    expect(app.logs.find('request.completed')[0]?.status).toBe(413)
  })

  it('never logs query strings', async () => {
    const app = buildTestApp()
    await app.request(`${LIVE}?token=query-secret-123&email=a@b.co`)

    expect(app.logs.text()).not.toContain('query-secret-123')
    expect(app.logs.text()).not.toContain('a@b.co')
    expect(app.logs.find('request.completed')[0]?.path).toBe(LIVE)
  })

  it('never logs request bodies or credentials', async () => {
    const app = buildTestApp()
    await app.request(`${TEST_PREFIX}/validate`, {
      ...jsonBody({ email: 'body-secret@example.com', name: 'Body Secret', age: 30 }),
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer header-secret-token',
        cookie: 'session=cookie-secret-value',
      },
    })

    for (const secret of [
      'body-secret',
      'Body Secret',
      'header-secret-token',
      'cookie-secret-value',
    ]) {
      expect(app.logs.text()).not.toContain(secret)
    }
  })
})
