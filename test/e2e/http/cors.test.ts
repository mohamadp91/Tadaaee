import { describe, expect, it } from 'bun:test'

import { buildTestApp } from '@test/helpers/build-test-app'

const LIVE = '/api/v1/health/live'
const ALLOWED = 'https://app.example.com'
const env = { CORS_ALLOWED_ORIGINS: `${ALLOWED},https://admin.example.com` }

describe('CORS', () => {
  it('allows a listed origin, with credentials, and varies on Origin', async () => {
    const { request } = buildTestApp({ env })
    const { headers } = await request(LIVE, { headers: { origin: ALLOWED } })

    expect(headers.get('access-control-allow-origin')).toBe(ALLOWED)
    expect(headers.get('access-control-allow-credentials')).toBe('true')
    expect(headers.get('vary')).toContain('Origin')
    expect(headers.get('access-control-expose-headers')).toContain('X-Request-Id')
  })

  it('allows every listed origin', async () => {
    const { request } = buildTestApp({ env })
    const { headers } = await request(LIVE, { headers: { origin: 'https://admin.example.com' } })

    expect(headers.get('access-control-allow-origin')).toBe('https://admin.example.com')
  })

  it.each([
    ['an unlisted origin', 'https://evil.example.com'],
    ['a look-alike with a listed prefix', 'https://app.example.com.evil.com'],
    ['the same host over http', 'http://app.example.com'],
    ['a different port', 'https://app.example.com:8443'],
    ['the literal null origin', 'null'],
  ])('gives no Access-Control headers at all to %s', async (_label, origin) => {
    const { request } = buildTestApp({ env })
    const { headers } = await request(LIVE, { headers: { origin } })

    expect([...headers.keys()].filter((name) => name.startsWith('access-control-'))).toEqual([])
    expect(headers.get('vary')).toContain('Origin')
  })

  it('gives no Access-Control headers when there is no Origin header', async () => {
    const { request } = buildTestApp({ env })
    const { headers } = await request(LIVE)

    expect([...headers.keys()].filter((name) => name.startsWith('access-control-'))).toEqual([])
  })

  it('never answers with a wildcard origin', async () => {
    const { request } = buildTestApp({ env })

    for (const origin of [ALLOWED, 'https://evil.example.com', '*']) {
      const value = (await request(LIVE, { headers: { origin } })).headers.get(
        'access-control-allow-origin',
      )
      expect(value).not.toBe('*')
    }
  })

  it('answers a preflight from a listed origin', async () => {
    const { request } = buildTestApp({ env })
    const response = await request('/api/v1/__test/created', {
      method: 'OPTIONS',
      headers: {
        origin: ALLOWED,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-csrf-token',
      },
    })

    expect(response.status).toBe(204)
    expect(response.headers.get('access-control-allow-origin')).toBe(ALLOWED)
    expect(response.headers.get('access-control-allow-methods')).toContain('POST')
    expect(response.headers.get('access-control-allow-headers')).toContain('X-CSRF-Token')
    expect(response.headers.get('access-control-max-age')).toBe('600')
  })

  it('answers a preflight from an unlisted origin without granting anything', async () => {
    const { request } = buildTestApp({ env })
    const response = await request('/api/v1/__test/created', {
      method: 'OPTIONS',
      headers: { origin: 'https://evil.example.com', 'access-control-request-method': 'POST' },
    })

    expect(response.headers.get('access-control-allow-origin')).toBeNull()
    expect(response.headers.get('access-control-allow-methods')).toBeNull()
  })

  it('allows no cross-origin access when no origins are configured', async () => {
    const { request } = buildTestApp()
    const { headers } = await request(LIVE, { headers: { origin: ALLOWED } })

    expect(headers.get('access-control-allow-origin')).toBeNull()
  })

  it('keeps CORS headers on error responses so the browser can read the error', async () => {
    const { request } = buildTestApp({ env })
    const { headers, status } = await request('/api/v1/__test/boom', {
      headers: { origin: ALLOWED },
    })

    expect(status).toBe(500)
    expect(headers.get('access-control-allow-origin')).toBe(ALLOWED)
  })
})
