import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { sql } from 'drizzle-orm'

import { deleteDeadSessions } from '@/api'
import { openAppDatabase } from '@test/helpers/app-database'

let database: Awaited<ReturnType<typeof openAppDatabase>>

beforeAll(async () => {
  database = await openAppDatabase({ engine: 'pglite', dataDir: undefined })
})
afterAll(() => database.destroy())

describe('session cleanup', () => {
  it('removes expired and revoked sessions and keeps live ones', async () => {
    const { db } = database.connection
    await db.execute(sql`
      INSERT INTO users (id, email, password_hash, display_name, role)
      VALUES (gen_random_uuid(), 'a@example.com', 'unused', 'A', 'admin')
    `)
    await db.execute(sql`
      INSERT INTO sessions (id, user_id, expires_at, revoked_at)
      SELECT gen_random_uuid(), id, now() + ttl, revoked
      FROM users,
        (VALUES
          (interval '1 day', NULL::timestamptz),
          (interval '-1 day', NULL),
          (interval '1 day', now())
        ) AS cases (ttl, revoked)
    `)

    expect(await deleteDeadSessions(db)).toBe(2)
    expect(await deleteDeadSessions(db)).toBe(0)
  })
})
