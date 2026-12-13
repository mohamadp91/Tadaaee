import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'

import { createDatabase } from '@/common/database'
import { buildTestApp, type TestApp } from '@test/helpers/build-test-app'
import { createDbTestModule } from '@test/helpers/db-test-routes'
import { type Envelope, jsonBody, readJson } from '@test/helpers/http'
import { postgres, postgresConfig } from '@test/helpers/services'
import { openTestDatabase, type TestDatabase } from '@test/helpers/test-database'

const BASE = '/api/v1/__db'

describe.skipIf(!postgres.available)('concurrency on real PostgreSQL', () => {
  let database: TestDatabase
  let app: TestApp

  beforeAll(async () => {
    database = await openTestDatabase(postgresConfig())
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

  const increment = (name: string, retries?: number) =>
    app.request(
      `${BASE}/counter/${name}/increment${retries === undefined ? '' : `?retries=${retries}`}`,
      {
        method: 'POST',
      },
    )

  const counter = async (name: string) =>
    (await readJson<Envelope<{ value: number }>>(await app.request(`${BASE}/counter/${name}`))).data
      ?.value

  it('retries serialization failures, so concurrent read-modify-write updates are all applied', async () => {
    const responses = await Promise.all(Array.from({ length: 6 }, () => increment('hits', 12)))

    expect(responses.map((response) => response.status)).toEqual(Array(6).fill(200))
    expect(await counter('hits')).toBe(6)
  })

  it('without retries, a serialization failure surfaces as 503 and no update is lost or doubled', async () => {
    const responses = await Promise.all(Array.from({ length: 4 }, () => increment('strict', 0)))
    const statuses = responses.map((response) => response.status)
    const succeeded = statuses.filter((status) => status === 200).length

    expect(statuses.some((status) => status === 503)).toBe(true)
    expect(statuses.every((status) => status === 200 || status === 503)).toBe(true)
    expect(await counter('strict')).toBe(succeeded)

    const failed = responses.find((response) => response.status === 503)
    expect((await readJson<Envelope>(failed as Response)).code).toBe('SERVICE_UNAVAILABLE')
  })

  it('lets exactly one of many racing inserts win a unique constraint', async () => {
    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        app.request(`${BASE}/items`, jsonBody({ name: 'only-one' })),
      ),
    )
    const statuses = responses.map((response) => response.status).sort()

    expect(statuses.filter((status) => status === 201)).toHaveLength(1)
    expect(statuses.filter((status) => status === 409)).toHaveLength(9)
    expect(
      (await readJson<Envelope<{ total: number }>>(await app.request(`${BASE}/count`))).data?.total,
    ).toBe(1)
  })

  it('cancels a query that exceeds the statement timeout, answers 503, and stays usable', async () => {
    const quick = createDatabase(postgresConfig({ statementTimeoutMs: 300 }), {
      logger: app.logs.logger,
    })
    const quickApp = buildTestApp({ database: quick, modules: [createDbTestModule(quick)] })

    try {
      const started = performance.now()
      const slow = await quickApp.request(`${BASE}/sleep?ms=5000`)

      expect(slow.status).toBe(503)
      expect(performance.now() - started).toBeLessThan(2_500)
      expect((await readJson<Envelope>(slow)).code).toBe('SERVICE_UNAVAILABLE')

      const after = await quickApp.request(`${BASE}/count`)
      expect(after.status).toBe(200)
    } finally {
      await quick.close()
    }
  })
})
