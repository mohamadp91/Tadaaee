import { describe, expect, it } from 'bun:test'

import { buildTestApp } from '@test/helpers/build-test-app'
import { productionEnv } from '@test/helpers/test-env'

const LIVE = '/api/v1/health/live'

describe('security headers', () => {
  it('forbids loading or framing anything from an API response', async () => {
    const { request } = buildTestApp()
    const { headers } = await request(LIVE)
    const csp = headers.get('content-security-policy') ?? ''

    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("base-uri 'none'")
    expect(headers.get('x-content-type-options')).toBe('nosniff')
    expect(headers.get('x-frame-options')).toBe('DENY')
    expect(headers.get('referrer-policy')).toBe('no-referrer')
  })

  it('does not advertise the framework', async () => {
    const { request } = buildTestApp()
    expect((await request(LIVE)).headers.get('x-powered-by')).toBeNull()
  })

  it('marks API responses as not cacheable by default', async () => {
    const { request } = buildTestApp()
    expect((await request(LIVE)).headers.get('cache-control')).toBe('no-store')
  })

  it('sends HSTS only in production', async () => {
    const development = buildTestApp({ env: { NODE_ENV: 'development' } })
    const production = buildTestApp({ env: productionEnv() })

    expect((await development.request(LIVE)).headers.get('strict-transport-security')).toBeNull()
    expect((await production.request(LIVE)).headers.get('strict-transport-security')).toContain(
      'max-age=31536000',
    )
  })

  it('is applied to error responses as well', async () => {
    const { request } = buildTestApp()

    for (const path of ['/api/v1/nowhere', '/api/v1/__test/boom']) {
      const { headers } = await request(path)
      expect(headers.get('content-security-policy')).toContain("default-src 'none'")
      expect(headers.get('x-content-type-options')).toBe('nosniff')
    }
  })
})
