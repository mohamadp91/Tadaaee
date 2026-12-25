import { afterAll, beforeAll, describe, expect, it } from 'bun:test'

import { type EditorialApp, startEditorialApp } from '@test/helpers/editorial-app'

let t: EditorialApp
beforeAll(async () => {
  t = await startEditorialApp()
})
afterAll(() => t.close())

describe('hardening', () => {
  it('requires a CSRF token on user and profile writes', async () => {
    const { 'x-csrf-token': _, ...headers } = t.admin.headers
    for (const [method, path] of [
      ['POST', '/api/v1/admin/users'],
      ['PATCH', '/api/v1/admin/profile'],
    ] as const) {
      const response = await t.app.request(path, {
        method,
        headers: { ...headers, 'content-type': 'application/json' },
        body: '{}',
      })
      expect(response.status).toBe(403)
    }
  })
  it('allows a same-origin GET and refresh after a reload', async () => {
    const { cookie, origin } = t.admin.headers
    expect((await t.app.request('/api/v1/admin/content', { headers: { cookie } })).status).toBe(200)
    expect(
      (
        await t.app.request('/api/v1/admin/auth/refresh', {
          method: 'POST',
          headers: { cookie, origin },
        })
      ).status,
    ).toBe(200)
  })
  it('limits search', async () => {
    let status = 200
    for (let i = 0; i < 61; i++) status = (await t.visit('/search?q=ab')).status
    expect(status).toBe(429)
  })
})
