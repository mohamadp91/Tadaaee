import { eq, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'

import {
  created,
  noContent,
  ok,
  type ApiModule,
  type AppEnv,
  paginated,
  validate,
} from '@/common/http'
import {
  type DatabaseConnection,
  keysetCondition,
  keysetOrder,
  runInTransaction,
} from '@/common/database'
import { generateId } from '@/common/ids'
import { decodeCursor, encodeCursor, pageQueryShape, toPage } from '@/common/pagination'

import { counters, items } from './db/items.model'

const createItem = z.strictObject({
  name: z.string().min(1).max(100),
  createdAt: z.iso.datetime().optional(),
})
const listQuery = z.strictObject({
  ...pageQueryShape,
  direction: z.enum(['asc', 'desc']).default('desc'),
})
const batchBody = z.strictObject({
  names: z.array(z.string().min(1).max(100)).min(1).max(20),
  failAfterInsert: z.boolean().default(false),
})
const incrementQuery = z.strictObject({
  retries: z.coerce.number().int().min(0).max(20).default(12),
})

/** Routes that exercise the database layer through HTTP. Mounted at /api/v1/__db. */
export function createDbTestModule(connection: DatabaseConnection): ApiModule {
  const { db } = connection
  const routes = new Hono<AppEnv>()

  routes.post('/items', validate('json', createItem), async (c) => {
    const body = c.req.valid('json')
    const [row] = await db
      .insert(items)
      .values({
        name: body.name,
        ...(body.createdAt === undefined ? {} : { createdAt: new Date(body.createdAt) }),
      })
      .returning()
    return created(c, row)
  })

  routes.get('/items', validate('query', listQuery), async (c) => {
    const { limit, cursor, direction } = c.req.valid('query')
    const condition = keysetCondition(
      items,
      direction,
      cursor === undefined ? undefined : decodeCursor(cursor),
    )

    const rows = await db
      .select()
      .from(items)
      .where(condition)
      .orderBy(...keysetOrder(items, direction))
      .limit(limit + 1)

    return paginated(
      c,
      toPage(rows, limit, (row) => encodeCursor({ createdAt: row.createdAt, id: row.id })),
    )
  })

  // No validation on purpose: the database rejects a malformed id and the error is translated.
  routes.get('/items/:id', async (c) => {
    const [row] = await db
      .select()
      .from(items)
      .where(eq(items.id, c.req.param('id')))
    return ok(c, row ?? null)
  })

  routes.get('/count', async (c) => {
    const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(items)
    return ok(c, { total: row?.total ?? 0 })
  })

  routes.post('/batch', validate('json', batchBody), async (c) => {
    const body = c.req.valid('json')
    await runInTransaction(db, async (tx) => {
      for (const name of body.names) await tx.insert(items).values({ name })
      if (body.failAfterInsert) throw new Error('simulated failure after inserting')
    })
    return created(c, { inserted: body.names.length })
  })

  routes.post('/counter/:name/increment', validate('query', incrementQuery), async (c) => {
    const name = c.req.param('name')
    const { retries } = c.req.valid('query')

    const value = await runInTransaction(
      db,
      async (tx) => {
        await tx.insert(counters).values({ name }).onConflictDoNothing()
        const [row] = await tx.select().from(counters).where(eq(counters.name, name))
        await Bun.sleep(40) // widen the race window between read and write
        const next = (row?.value ?? 0) + 1
        await tx.update(counters).set({ value: next }).where(eq(counters.name, name))
        return next
      },
      { isolationLevel: 'serializable', maxRetries: retries },
    )
    return ok(c, { value })
  })

  routes.get('/counter/:name', async (c) => {
    const [row] = await db
      .select()
      .from(counters)
      .where(eq(counters.name, c.req.param('name')))
    return ok(c, { value: row?.value ?? 0 })
  })

  routes.get('/sleep', async (c) => {
    const ms = Number(c.req.query('ms') ?? 0)
    await db.execute(sql`SELECT pg_sleep(${ms / 1000})`)
    return noContent(c)
  })

  // A query that fails with an unexpected error while carrying a recognizable parameter.
  routes.post('/secret-param', async () => {
    await db.execute(
      sql`INSERT INTO items (id, name, updated_at) VALUES (${generateId()}, ${'SENTINEL-NAME-123'}, ${null})`,
    )
    return new Response(null, { status: 204 })
  })

  return { basePath: '/__db', routes }
}
