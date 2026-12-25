import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { sql } from 'drizzle-orm'

import { createAdmin } from '@/api'
import { openAppDatabase } from '@test/helpers/app-database'
import { buildTestApp, type TestApp } from '@test/helpers/build-test-app'
import { enginesUnderTest } from '@test/helpers/test-database'

const ORIGIN = 'https://admin.example.com'
const PASSWORD = 'correct-horse-battery'
const AUTH = '/api/v1/admin/auth'
const USERS = '/api/v1/admin/users'

for (const engine of enginesUnderTest()) {
  describe(`auth on ${engine.name}`, () => {
    let database: Awaited<ReturnType<typeof openAppDatabase>>
    let app: TestApp

    beforeAll(async () => {
      database = await openAppDatabase(engine.config)
      for (const email of ['a@example.com', 'b@example.com', 'c@example.com']) {
        await createAdmin(database.connection.db, {
          email,
          password: PASSWORD,
          displayName: 'Admin',
        })
      }
      app = buildTestApp({
        database: database.connection,
        env: { CORS_ALLOWED_ORIGINS: ORIGIN },
      })
    })
    afterAll(() => database.destroy())

    const signIn = (email: string) =>
      app.request(`${AUTH}/sign-in`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN },
        body: JSON.stringify({ email, password: PASSWORD }),
      })

    async function session(email: string) {
      const response = await signIn(email)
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

    it('lets only one of two concurrent refreshes succeed', async () => {
      const headers = await session('a@example.com')
      const refresh = () => app.request(`${AUTH}/refresh`, { method: 'POST', headers })
      const statuses = (await Promise.all([refresh(), refresh()])).map(
        (response) => response.status,
      )

      expect(statuses.sort()).toEqual([200, 401])
    })

    it('rejects an expired session', async () => {
      const headers = await session('a@example.com')
      await database.connection.db.execute(
        sql`UPDATE sessions SET expires_at = now() - interval '1 second'`,
      )
      expect((await app.request(`${AUTH}/me`, { headers })).status).toBe(401)
    })

    it('rejects a deactivated account session', async () => {
      const headers = await session('c@example.com')
      await database.connection.db.execute(
        sql`UPDATE users SET active = false WHERE email = 'c@example.com'`,
      )
      expect((await app.request(`${AUTH}/me`, { headers })).status).toBe(401)
    })

    it('never lets two admins disable each other', async () => {
      const a = await session('a@example.com')
      const b = await session('b@example.com')
      const idOf = async (email: string) => {
        const response = await app.request(USERS, { headers: a })
        const body = (await response.json()) as {
          data: { items: { id: string; email: string }[] }
        }
        return body.data.items.find((user) => user.email === email)?.id
      }
      const [aId, bId] = [await idOf('a@example.com'), await idOf('b@example.com')]
      const disable = (headers: typeof a, id: string | undefined) =>
        app.request(`${USERS}/${id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ active: false }),
        })

      const statuses = (await Promise.all([disable(a, bId), disable(b, aId)])).map(
        (response) => response.status,
      )

      expect(statuses.filter((status) => status === 200)).toHaveLength(1)
    })
  })
}
