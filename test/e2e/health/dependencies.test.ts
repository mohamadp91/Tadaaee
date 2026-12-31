import { describe, expect, it } from 'bun:test'

import { createDatabase } from '@/common/database'
import { buildTestApp } from '@test/helpers/build-test-app'
import { captureLogs } from '@test/helpers/capture-logs'
import { createFakeDatabase } from '@test/helpers/fake-database'
import { type Envelope, readJson } from '@test/helpers/http'

const READY = '/api/v1/health/ready'

describe('readiness reflects the database', () => {
  it('is ready while the database answers', async () => {
    const app = buildTestApp({ database: createFakeDatabase({ healthy: true }) })
    expect((await app.request(READY)).status).toBe(200)
  })

  it('answers 503 when the database does not answer, without naming it', async () => {
    const app = buildTestApp({ database: createFakeDatabase({ healthy: false }) })
    const response = await app.request(READY)
    const text = await response.text()

    expect(response.status).toBe(503)
    expect(JSON.parse(text).code).toBe('SERVICE_UNAVAILABLE')
    expect(text).not.toContain('database')
    expect(app.logs.find('readiness.failed')[0]?.check).toBe('database')
  })

  it('goes from ready to not ready when a real connection is closed', async () => {
    const databaseLogs = captureLogs()
    const connection = createDatabase(
      { engine: 'pglite', dataDir: undefined },
      { logger: databaseLogs.logger },
    )
    const app = buildTestApp({ database: connection, env: { HEALTH_CHECK_TIMEOUT_MS: '10000' } })

    expect((await app.request(READY)).status).toBe(200)
    await connection.close()

    const response = await app.request(READY)
    expect(response.status).toBe(503)
    expect((await readJson<Envelope>(response)).code).toBe('SERVICE_UNAVAILABLE')
    expect(databaseLogs.find('db.connectionCheckFailed')).toHaveLength(1)
    expect(app.logs.find('readiness.failed')[0]?.check).toBe('database')
  })

  it('reports dependencies through the application for the server to act on', async () => {
    const down = buildTestApp({ database: createFakeDatabase({ healthy: false }) })
    const up = buildTestApp({ database: createFakeDatabase({ healthy: true }) })

    expect(await down.checkDependencies()).toBe(false)
    expect(await up.checkDependencies()).toBe(true)
  })
})
