import { describe, expect, it } from 'bun:test'

import { buildTestApp } from '@test/helpers/build-test-app'
import { UUID_PATTERN } from '@test/helpers/http'

const LIVE = '/api/v1/health/live'

describe('request ID', () => {
  it('generates a UUID when the client sends none', async () => {
    const { request } = buildTestApp()
    const response = await request(LIVE)

    expect(response.headers.get('x-request-id')).toMatch(UUID_PATTERN)
  })

  it('gives every request its own ID', async () => {
    const { request } = buildTestApp()
    const first = (await request(LIVE)).headers.get('x-request-id')
    const second = (await request(LIVE)).headers.get('x-request-id')

    expect(first).not.toBe(second)
  })

  it('ignores an incoming ID unless trusting is enabled', async () => {
    const { request } = buildTestApp()
    const response = await request(LIVE, { headers: { 'x-request-id': 'client-chosen-id-123' } })

    expect(response.headers.get('x-request-id')).not.toBe('client-chosen-id-123')
    expect(response.headers.get('x-request-id')).toMatch(UUID_PATTERN)
  })

  it('accepts a well-formed incoming ID when trusting is enabled', async () => {
    const { request } = buildTestApp({ env: { TRUST_INCOMING_REQUEST_ID: 'true' } })
    const response = await request(LIVE, { headers: { 'x-request-id': 'edge-proxy-id_42' } })

    expect(response.headers.get('x-request-id')).toBe('edge-proxy-id_42')
  })

  it.each([
    ['too short', 'abc'],
    ['too long', 'a'.repeat(65)],
    ['unsafe characters', 'id with spaces & symbols!'],
    ['log-forging characters', 'abc12345","level":"fatal'],
  ])('replaces an incoming ID that is %s', async (_label, incoming) => {
    const { request } = buildTestApp({ env: { TRUST_INCOMING_REQUEST_ID: 'true' } })
    const response = await request(LIVE, { headers: { 'x-request-id': incoming } })

    expect(response.headers.get('x-request-id')).toMatch(UUID_PATTERN)
  })

  it('puts the same ID on the response and in the request log line', async () => {
    const app = buildTestApp()
    const response = await app.request(LIVE)
    const [record] = app.logs.find('request.completed')

    expect(record?.requestId).toBe(response.headers.get('x-request-id'))
  })

  it('is present on error responses too', async () => {
    const { request } = buildTestApp()

    expect((await request('/api/v1/nowhere')).headers.get('x-request-id')).toMatch(UUID_PATTERN)
    expect((await request('/api/v1/__test/boom')).headers.get('x-request-id')).toMatch(UUID_PATTERN)
  })
})
