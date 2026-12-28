import { afterAll, beforeAll, describe, expect, it } from 'bun:test'

import { createAdmin } from '@/api'
import { openAppDatabase } from '@test/helpers/app-database'
import { buildTestApp, type TestApp } from '@test/helpers/build-test-app'

const ORIGIN = 'https://admin.example.com'
const PASSWORD = 'correct-horse-battery'

let database: Awaited<ReturnType<typeof openAppDatabase>>
let app: TestApp

beforeAll(async () => {
  database = await openAppDatabase({ engine: 'pglite', dataDir: undefined })
  await createAdmin(database.connection.db, {
    email: 'admin@example.com',
    password: PASSWORD,
    displayName: 'Admin',
  })
  app = buildTestApp({ database: database.connection, env: { CORS_ALLOWED_ORIGINS: ORIGIN } })
})
afterAll(() => database.destroy())

async function signIn() {
  const response = await app.request('/api/v1/admin/auth/sign-in', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ email: 'admin@example.com', password: PASSWORD }),
  })
  const body = (await response.json()) as { data: { csrfToken: string } }
  return {
    'content-type': 'application/json',
    origin: ORIGIN,
    'x-csrf-token': body.data.csrfToken,
    cookie: response.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; '),
  }
}

describe('publishing', () => {
  it('takes a poem from draft to public and back', async () => {
    const headers = await signIn()
    const send = async (method: string, path: string, body?: unknown) => {
      const response = await app.request(`/api/v1/admin${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const json = (await response.json()) as { data?: { id: string } }
      return { status: response.status, id: json.data?.id ?? '' }
    }
    const publicStatus = async () => (await app.request('/api/v1/public/content/چراغ')).status

    const author = await send('POST', '/authors', { slug: 'نویسنده', name: 'نویسنده' })
    const draft = {
      slug: 'چراغ',
      title: 'چراغ',
      authorId: author.id,
      postType: 'shabahang',
      body: { version: 1, type: 'poem', stanzas: [{ lines: ['سطر اول', 'سطر دوم'] }] },
    }
    const item = await send('POST', '/content', draft)
    expect(item.status).toBe(201)
    expect(await publicStatus()).toBe(404)

    expect((await send('POST', `/content/${item.id}/publish`)).status).toBe(200)
    expect(await publicStatus()).toBe(200)

    const stale = await send('PATCH', `/content/${item.id}`, { version: 1, title: 'دیگر' })
    expect(stale.status).toBe(409)

    expect((await send('POST', `/content/${item.id}/unpublish`)).status).toBe(200)
    expect(await publicStatus()).toBe(404)
  })
})
