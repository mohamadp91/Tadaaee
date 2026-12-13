import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'

import { buildTestApp, type TestApp } from '@test/helpers/build-test-app'
import { createDbTestModule } from '@test/helpers/db-test-routes'
import { type Envelope, jsonBody, readJson } from '@test/helpers/http'
import { enginesUnderTest, openTestDatabase, type TestDatabase } from '@test/helpers/test-database'

const BASE = '/api/v1/__db'
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

interface Item {
  id: string
  name: string
  createdAt: string
  updatedAt: string
}
interface PageBody {
  items: Item[]
  nextCursor: string | null
  hasNextPage: boolean
}

describe.each(enginesUnderTest())('database through the API ($name)', ({ config }) => {
  let database: TestDatabase
  let app: TestApp

  beforeAll(async () => {
    database = await openTestDatabase(config)
  })

  afterAll(async () => {
    await database.connection.close()
  })

  beforeEach(async () => {
    await database.reset()
    app = buildTestApp({
      database: database.connection,
      modules: [createDbTestModule(database.connection)],
    })
  })

  const post = (path: string, body: unknown) => app.request(`${BASE}${path}`, jsonBody(body))
  const get = (path: string) => app.request(`${BASE}${path}`)

  async function addItems(names: string[]) {
    for (const name of names) expect((await post('/items', { name })).status).toBe(201)
  }

  async function readAllPages(query: string) {
    const pages: PageBody[] = []
    let cursor: string | null = null
    do {
      const suffix: string = cursor === null ? '' : `&cursor=${cursor}`
      const response = await get(`/items?${query}${suffix}`)
      expect(response.status).toBe(200)
      const body = await readJson<Envelope<PageBody>>(response)
      pages.push(body.data as PageBody)
      cursor = body.data?.nextCursor ?? null
    } while (cursor !== null && pages.length < 50)
    return pages
  }

  describe('rows and identifiers', () => {
    it('creates a row with a UUIDv7 id and millisecond timestamps', async () => {
      const response = await post('/items', { name: 'first' })
      const body = await readJson<Envelope<Item>>(response)

      expect(response.status).toBe(201)
      expect(body.data?.id).toMatch(UUID_V7)
      expect(body.data?.createdAt).toMatch(/\.\d{3}Z$/)
      expect(body.data?.updatedAt).toBe(body.data?.createdAt as string)
    })

    it('generates ids that sort in creation order', async () => {
      await addItems(['a', 'b', 'c', 'd'])
      const [page] = await readAllPages('limit=10&direction=asc')

      const ids = page?.items.map((item) => item.id) ?? []
      expect(ids).toEqual([...ids].sort())
    })
  })

  describe('constraint violations', () => {
    it('maps a unique violation to 409 without leaking database details', async () => {
      await addItems(['taken'])
      const response = await post('/items', { name: 'taken' })
      const text = await response.text()

      const body = JSON.parse(text) as Envelope

      expect(response.status).toBe(409)
      expect(body.code).toBe('CONFLICT')
      expect(body.details).toBeUndefined()
      const { path: _path, ...rest } = body
      for (const internal of [
        'items_name_unique',
        'duplicate key',
        'constraint',
        'unique',
        'taken',
      ]) {
        expect(JSON.stringify(rest)).not.toContain(internal)
      }
      expect(app.logs.find('request.failed')).toHaveLength(0)
    })

    it('maps a malformed uuid rejected by the database to 400', async () => {
      const response = await get('/items/not-a-uuid')
      const body = await readJson<Envelope>(response)

      const { path: _path, ...rest } = body

      expect(response.status).toBe(400)
      expect(body.code).toBe('MALFORMED_REQUEST')
      expect(JSON.stringify(rest)).not.toContain('not-a-uuid')
      expect(JSON.stringify(rest)).not.toContain('uuid')
    })

    it('returns null for a well-formed id that does not exist', async () => {
      const response = await get('/items/0194e5c0-0000-7000-8000-000000000000')
      expect((await readJson<Envelope>(response)).data).toBeNull()
    })
  })

  describe('cursor pagination', () => {
    it('walks every row exactly once, newest first, across pages', async () => {
      await addItems(['i1', 'i2', 'i3', 'i4', 'i5', 'i6', 'i7'])
      const pages = await readAllPages('limit=3')

      expect(pages.map((page) => page.items.length)).toEqual([3, 3, 1])
      expect(pages.map((page) => page.hasNextPage)).toEqual([true, true, false])
      expect(pages.at(-1)?.nextCursor).toBeNull()

      const names = pages.flatMap((page) => page.items.map((item) => item.name))
      expect(names).toEqual(['i7', 'i6', 'i5', 'i4', 'i3', 'i2', 'i1'])
    })

    it('walks oldest first when asked', async () => {
      await addItems(['i1', 'i2', 'i3', 'i4', 'i5'])
      const names = (await readAllPages('limit=2&direction=asc')).flatMap((page) =>
        page.items.map((item) => item.name),
      )

      expect(names).toEqual(['i1', 'i2', 'i3', 'i4', 'i5'])
    })

    it('breaks ties between rows with an identical timestamp, so nothing is skipped or repeated', async () => {
      const sameInstant = '2026-01-01T00:00:00.000Z'
      for (const name of ['t1', 't2', 't3', 't4', 't5']) {
        expect((await post('/items', { name, createdAt: sameInstant })).status).toBe(201)
      }

      for (const direction of ['desc', 'asc']) {
        const pages = await readAllPages(`limit=2&direction=${direction}`)
        const names = pages.flatMap((page) => page.items.map((item) => item.name))

        expect(names).toHaveLength(5)
        expect(new Set(names).size).toBe(5)
      }
    })

    it('does not lose rows when many share the same millisecond as the cursor row', async () => {
      const instant = '2026-02-02T02:02:02.002Z'
      await post('/items', { name: 'older', createdAt: '2026-02-02T02:02:02.001Z' })
      for (const name of ['s1', 's2', 's3']) await post('/items', { name, createdAt: instant })
      await post('/items', { name: 'newer', createdAt: '2026-02-02T02:02:02.003Z' })

      const names = (await readAllPages('limit=1')).flatMap((page) =>
        page.items.map((item) => item.name),
      )

      expect(names).toHaveLength(5)
      expect(names[0]).toBe('newer')
      expect(names.at(-1)).toBe('older')
    })

    it('reports no next page when the result exactly fills the page', async () => {
      await addItems(['p1', 'p2', 'p3'])

      const exact = await readJson<Envelope<PageBody>>(await get('/items?limit=3'))
      const short = await readJson<Envelope<PageBody>>(await get('/items?limit=2'))

      expect(exact.data).toMatchObject({ hasNextPage: false, nextCursor: null })
      expect(short.data).toMatchObject({ hasNextPage: true })
      expect(short.data?.nextCursor).not.toBeNull()
    })

    it('returns an empty page for an empty collection', async () => {
      const body = await readJson<Envelope<PageBody>>(await get('/items'))
      expect(body.data).toEqual({ items: [], nextCursor: null, hasNextPage: false })
    })

    it('uses the default page size and rejects sizes outside the allowed range', async () => {
      await addItems(['d1'])
      expect((await get('/items')).status).toBe(200)

      for (const limit of ['0', '101', '-1', 'abc', '1.5']) {
        const response = await get(`/items?limit=${limit}`)
        expect(response.status).toBe(400)
        expect((await readJson<Envelope>(response)).code).toBe('VALIDATION_ERROR')
      }
    })

    const tokenFor = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')

    it.each([
      ['not base64url', 'not a cursor!!'],
      ['valid base64url but not JSON', Buffer.from('hello').toString('base64url')],
      ['an unknown version', tokenFor({ v: 2, t: 1, i: '0194e5c0-0000-7000-8000-000000000000' })],
      ['a non-uuid id', tokenFor({ v: 1, t: 1, i: "1' OR '1'='1" })],
      ['a negative time', tokenFor({ v: 1, t: -5, i: '0194e5c0-0000-7000-8000-000000000000' })],
      ['a fractional time', tokenFor({ v: 1, t: 1.5, i: '0194e5c0-0000-7000-8000-000000000000' })],
      ['an extra field', tokenFor({ v: 1, t: 1, i: '0194e5c0-0000-7000-8000-000000000000', x: 1 })],
      ['an oversized token', 'A'.repeat(500)],
    ])('rejects a cursor that is %s with 400 INVALID_CURSOR', async (_label, cursor) => {
      const response = await get(`/items?cursor=${encodeURIComponent(cursor)}`)
      const body = await readJson<Envelope>(response)

      expect(response.status).toBe(400)
      expect(body.code).toBe(cursor.length > 200 ? 'VALIDATION_ERROR' : 'INVALID_CURSOR')
    })

    it('treats a well-formed cursor that points nowhere as a valid position', async () => {
      await addItems(['x1', 'x2'])
      const farFuture = tokenFor({
        v: 1,
        t: 8_000_000_000_000,
        i: '0194e5c0-0000-7000-8000-000000000000',
      })
      const asc = await readJson<Envelope<PageBody>>(
        await get(`/items?direction=asc&cursor=${farFuture}`),
      )
      const desc = await readJson<Envelope<PageBody>>(
        await get(`/items?direction=desc&cursor=${farFuture}`),
      )

      expect(asc.data?.items).toHaveLength(0)
      expect(desc.data?.items).toHaveLength(2)
    })

    it('localizes the invalid-cursor message', async () => {
      const response = await app.request(`${BASE}/items?cursor=bad!`, {
        headers: { 'accept-language': 'en' },
      })

      expect((await readJson<Envelope>(response)).message).toBe('The pagination cursor is invalid.')
    })
  })

  describe('transactions', () => {
    const count = async () =>
      (await readJson<Envelope<{ total: number }>>(await get('/count'))).data?.total

    it('commits every statement when the work succeeds', async () => {
      const response = await post('/batch', { names: ['b1', 'b2', 'b3'] })

      expect(response.status).toBe(201)
      expect(await count()).toBe(3)
    })

    it('rolls back every statement when the work throws', async () => {
      const response = await post('/batch', { names: ['r1', 'r2'], failAfterInsert: true })

      expect(response.status).toBe(500)
      expect(await count()).toBe(0)
    })

    it('rolls back earlier inserts when a later one violates a constraint', async () => {
      await addItems(['existing'])
      const response = await post('/batch', { names: ['fresh', 'existing'] })

      expect(response.status).toBe(409)
      expect(await count()).toBe(1)
    })
  })

  describe('log hygiene', () => {
    it('answers a generic 500 for an unexpected database error and never logs query parameters', async () => {
      const response = await app.request(`${BASE}/secret-param`, { method: 'POST' })
      const text = await response.text()

      expect(response.status).toBe(500)
      expect(JSON.parse(text).code).toBe('INTERNAL_ERROR')
      expect(text).not.toContain('SENTINEL-NAME-123')

      const failures = app.logs.find('request.failed')
      expect(failures).toHaveLength(1)
      expect(app.logs.text()).not.toContain('SENTINEL-NAME-123')
      expect(app.logs.text()).not.toContain('params:')

      const err = failures[0]?.err as {
        type: string
        message: string
        query: string
        cause: { message: string }
      }
      expect(err.type).toBe('DatabaseQueryError')
      expect(err.message).toBe('Database query failed')
      expect(err.query).toContain('INSERT INTO items')
      expect(err.cause.message).toContain('null value')
    })
  })
})
