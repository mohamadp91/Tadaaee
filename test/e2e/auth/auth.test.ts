import { afterAll, beforeAll, describe, expect, it } from 'bun:test'

import { createAdmin } from '@/api'
import { createDatabase, type DatabaseConnection } from '@/common/database'
import { buildTestApp, type TestApp } from '@test/helpers/build-test-app'
import { captureLogs } from '@test/helpers/capture-logs'

const ORIGIN = 'https://admin.example.com'
const EMAIL = 'admin@example.com'
const PASSWORD = 'correct-horse-battery'
const BASE = '/api/v1/admin/auth'

let database: DatabaseConnection
let app: TestApp

beforeAll(async () => {
  database = createDatabase(
    { engine: 'pglite', dataDir: undefined },
    { logger: captureLogs().logger, allowMigrations: true },
  )
  await database.migrate()
  await createAdmin(database.db, { email: EMAIL, password: PASSWORD, displayName: 'Admin' })
  app = buildTestApp({ database, env: { CORS_ALLOWED_ORIGINS: ORIGIN } })
})
afterAll(() => database.close())

const signIn = (password = PASSWORD, email = EMAIL) =>
  app.request(`${BASE}/sign-in`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ email, password }),
  })

async function session() {
  const response = await signIn()
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ')
  const body = (await response.json()) as { data: { csrfToken: string } }
  return { cookie, origin: ORIGIN, 'x-csrf-token': body.data.csrfToken }
}

describe('admin auth', () => {
  it('signs in and reads the current user', async () => {
    const headers = await session()
    expect((await app.request(`${BASE}/me`, { headers })).status).toBe(200)
  })

  it('rejects a wrong password', async () => {
    expect((await signIn('wrong-password')).status).toBe(401)
  })

  it('ends the session on logout', async () => {
    const headers = await session()
    const logout = await app.request(`${BASE}/logout`, { method: 'POST', headers })
    expect(logout.status).toBe(204)
    expect((await app.request(`${BASE}/me`, { headers })).status).toBe(401)
  })

  it('revokes the session when a refresh token is reused', async () => {
    const headers = await session()
    const refresh = () => app.request(`${BASE}/refresh`, { method: 'POST', headers })

    expect((await refresh()).status).toBe(200)
    expect((await refresh()).status).toBe(401)
    expect((await app.request(`${BASE}/me`, { headers })).status).toBe(401)
  })

  it('limits repeated failures for one email', async () => {
    for (let i = 0; i < 5; i++) await signIn('wrong-password', 'other@example.com')
    expect((await signIn('wrong-password', 'other@example.com')).status).toBe(429)
  })
})
