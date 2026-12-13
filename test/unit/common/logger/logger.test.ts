import { describe, expect, it } from 'bun:test'
import { DrizzleQueryError } from 'drizzle-orm'
import { HTTPException } from 'hono/http-exception'

import { createLogger, REDACTED } from '@/common/logger'
import { captureLogs } from '@test/helpers/capture-logs'

describe('createLogger', () => {
  it('writes one JSON object per line with a readable level, an ISO time, and the service name', () => {
    const logs = captureLogs('info')
    logs.logger.info({ event: 'demo' }, 'Hello')

    const [record] = logs.records
    expect(record?.level).toBe('info')
    expect(record?.msg).toBe('Hello')
    expect(record?.event).toBe('demo')
    expect(record?.service).toBe('tadaee-api')
    expect(Number.isNaN(Date.parse(String(record?.time)))).toBe(false)
  })

  it('honors the configured level', () => {
    const logs = captureLogs('warn')
    logs.logger.debug({}, 'hidden')
    logs.logger.info({}, 'hidden')
    logs.logger.warn({}, 'shown')
    logs.logger.error({}, 'shown')

    expect(logs.records.map((record) => record.level)).toEqual(['warn', 'error'])
  })

  it('writes nothing at the silent level', () => {
    const logs = captureLogs('silent')
    logs.logger.fatal({}, 'nothing')

    expect(logs.records).toHaveLength(0)
  })

  it('adds child bindings to every line', () => {
    const logs = captureLogs()
    logs.logger.child({ requestId: 'req-1' }).info({ event: 'child' }, 'with binding')

    expect(logs.records[0]?.requestId).toBe('req-1')
  })

  it('accepts extra base fields', () => {
    const records: string[] = []
    const logger = createLogger({
      level: 'info',
      base: { region: 'eu' },
      destination: { write: (line: string) => void records.push(line) },
    })
    logger.info({}, 'x')

    expect(JSON.parse(records[0] ?? '{}').region).toBe('eu')
  })
})

describe('redaction', () => {
  it('censors credentials at the top level and nested', () => {
    const logs = captureLogs()
    logs.logger.info(
      {
        password: 'p1',
        token: 't1',
        otp: '123456',
        refreshToken: 'r1',
        user: { password: 'p2', profile: { secret: 's1', apiKey: 'k1' } },
        keep: 'visible',
      },
      'sensitive',
    )

    const text = logs.text()
    for (const secret of ['p1', 't1', '123456', 'r1', 'p2', 's1', 'k1']) {
      expect(text).not.toContain(`"${secret}"`)
    }
    expect(logs.records[0]?.password).toBe(REDACTED)
    expect(logs.records[0]?.keep).toBe('visible')
  })

  it('censors authorization and cookie headers', () => {
    const logs = captureLogs()
    logs.logger.info(
      {
        req: { headers: { authorization: 'Bearer abc', cookie: 'sid=xyz', accept: 'json' } },
        res: { headers: { 'set-cookie': 'sid=new' } },
      },
      'headers',
    )

    const text = logs.text()
    expect(text).not.toContain('Bearer abc')
    expect(text).not.toContain('sid=xyz')
    expect(text).not.toContain('sid=new')
    expect(text).toContain('json')
  })
})

describe('error serialization', () => {
  it('logs type, message, and stack for an Error', () => {
    const logs = captureLogs()
    logs.logger.error({ err: new TypeError('boom') }, 'failed')

    const err = logs.records[0]?.err as { type: string; message: string; stack: string }
    expect(err.type).toBe('TypeError')
    expect(err.message).toBe('boom')
    expect(err.stack).toContain('boom')
  })

  it('keeps a string error code and a bounded cause chain', () => {
    const logs = captureLogs()
    const root = Object.assign(new Error('socket closed'), { code: 'ECONNRESET' })
    logs.logger.error({ err: new Error('query failed', { cause: root }) }, 'failed')

    const err = logs.records[0]?.err as { cause: { message: string; code: string } }
    expect(err.cause.message).toBe('socket closed')
    expect(err.cause.code).toBe('ECONNRESET')
  })

  it('stops following a cyclic cause chain', () => {
    const logs = captureLogs()
    const a = new Error('a')
    const b = new Error('b', { cause: a })
    Object.assign(a, { cause: b })
    logs.logger.error({ err: a }, 'cyclic')

    expect(logs.records).toHaveLength(1)
  })

  it('does not throw for an error that carries a live Response (HTTPException)', () => {
    // Regression: Pino's redaction walked into `exception.res` and threw inside the logger.
    const logs = captureLogs()
    const exception = new HTTPException(503, {
      message: 'upstream down',
      res: new Response(null, { headers: { 'x-upstream': 'edge' } }),
    })

    expect(() => logs.logger.error({ err: exception }, 'failed')).not.toThrow()
    const err = logs.records[0]?.err as Record<string, unknown>
    expect(err.message).toBe('upstream down')
    expect(err).not.toHaveProperty('res')
  })

  it('logs a failed Drizzle query without its bound parameters', () => {
    // Regression: Drizzle puts every parameter value in the error message and the stack.
    const logs = captureLogs()
    const cause = Object.assign(
      new Error('null value in column "updated_at" violates not-null constraint'),
      {
        code: '23502',
      },
    )
    const failure = new DrizzleQueryError(
      'insert into "items" ("id", "name") values ($1, $2)',
      ['0194e5c0-0000-7000-8000-000000000000', 'param-sentinel@example.com'],
      cause,
    )

    logs.logger.error({ err: failure }, 'failed')

    const err = logs.records[0]?.err as {
      type: string
      message: string
      query: string
      cause: { message: string; code: string }
    }
    expect(logs.text()).not.toContain('param-sentinel@example.com')
    expect(logs.text()).not.toContain('params:')
    expect(err.type).toBe('DatabaseQueryError')
    expect(err.message).toBe('Database query failed')
    expect(err.query).toBe('insert into "items" ("id", "name") values ($1, $2)')
    expect(err.cause.code).toBe('23502')
    expect(err.cause.message).toContain('not-null')
  })

  it('passes a non-Error value through unchanged', () => {
    const logs = captureLogs()
    logs.logger.error({ err: 'plain string' }, 'failed')

    expect(logs.records[0]?.err).toBe('plain string')
  })
})
