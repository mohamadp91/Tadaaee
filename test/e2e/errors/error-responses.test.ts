import { describe, expect, it } from 'bun:test'

import { builtInCatalogs } from '@/common/i18n'
import { buildTestApp, TEST_PREFIX } from '@test/helpers/build-test-app'
import { type Envelope, jsonBody, readJson } from '@test/helpers/http'

const errors = (kind: string) => `${TEST_PREFIX}/errors/${kind}`

describe('application errors', () => {
  it.each([
    ['unauthenticated', 401, 'UNAUTHENTICATED'],
    ['forbidden', 403, 'FORBIDDEN'],
    ['not-found', 404, 'USER_NOT_FOUND'],
    ['conflict', 409, 'EMAIL_ALREADY_EXISTS'],
    ['rate-limited', 429, 'RATE_LIMITED'],
    ['unavailable', 503, 'SERVICE_UNAVAILABLE'],
    ['malformed', 400, 'MALFORMED_REQUEST'],
    ['payload-too-large', 413, 'PAYLOAD_TOO_LARGE'],
    ['unsupported-media', 415, 'UNSUPPORTED_MEDIA_TYPE'],
  ])('maps %s to status %i with the stable code %s', async (kind, status, code) => {
    const { request } = buildTestApp()
    const response = await request(errors(kind))
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(status)
    expect(body.status).toBe(status)
    expect(body.code).toBe(code)
    expect(body.path).toBe(errors(kind))
    expect(typeof body.message).toBe('string')
    expect(body.message.length).toBeGreaterThan(0)
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false)
    expect(response.headers.get('content-type')).toContain('application/json')
  })

  it('never exposes a stack trace, cause, or error class name', async () => {
    const { request } = buildTestApp()
    const text = await (await request(errors('conflict'))).text()

    expect(text).not.toContain('stack')
    expect(text).not.toContain('ConflictError')
    expect(text).not.toContain('cause')
  })

  it('does not log client errors as server failures', async () => {
    const app = buildTestApp()
    await app.request(errors('forbidden'))
    await app.request(errors('not-found'))

    expect(app.logs.find('request.failed')).toHaveLength(0)
  })

  it('logs a server-class application error once, with its code', async () => {
    const app = buildTestApp()
    await app.request(errors('unavailable'))

    const failures = app.logs.find('request.failed')
    expect(failures).toHaveLength(1)
    expect(failures[0]?.errorCode).toBe('SERVICE_UNAVAILABLE')
    expect(failures[0]?.level).toBe('error')
  })
})

describe('unexpected errors', () => {
  it('answers a generic 500 and keeps internals out of the response', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/boom`)
    const text = await response.text()
    const body = JSON.parse(text) as Envelope

    expect(response.status).toBe(500)
    expect(body.code).toBe('INTERNAL_ERROR')
    expect(body.message).toBe(builtInCatalogs.fa.errors.internalError)
    expect(text).not.toContain('hunter2')
    expect(text).not.toContain('database password')
    expect(text).not.toContain('at ')
  })

  it('logs the original error once, in English, with request context', async () => {
    const app = buildTestApp()
    const response = await app.request(`${TEST_PREFIX}/boom`)
    const failures = app.logs.find('request.failed')

    expect(failures).toHaveLength(1)
    const [record] = failures
    const err = record?.err as { message: string; stack: string }
    expect(record?.msg).toBe('Request failed with a server error')
    expect(record?.requestId).toBe(response.headers.get('x-request-id'))
    expect(record?.method).toBe('GET')
    expect(record?.path).toBe(`${TEST_PREFIX}/boom`)
    expect(record?.errorCode).toBe('INTERNAL_ERROR')
    expect(err.message).toContain('database password is hunter2')
    expect(typeof err.stack).toBe('string')
  })

  it('stays English in logs even when the client asked for Persian', async () => {
    const app = buildTestApp()
    await app.request(`${TEST_PREFIX}/boom`, { headers: { 'accept-language': 'fa' } })

    expect(app.logs.find('request.failed')[0]?.msg).toBe('Request failed with a server error')
  })

  it('handles a thrown non-Error value', async () => {
    const app = buildTestApp()
    const response = await app.request(`${TEST_PREFIX}/boom-string`)
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(500)
    expect(body.code).toBe('INTERNAL_ERROR')
    expect(app.logs.text()).toContain('plain string failure')
  })

  it('lets a registered translator present an infrastructure error safely', async () => {
    const app = buildTestApp()
    const response = await app.request(`${TEST_PREFIX}/vendor-failure`)
    const text = await response.text()

    expect(response.status).toBe(503)
    expect(JSON.parse(text).code).toBe('SERVICE_UNAVAILABLE')
    expect(text).not.toContain('hunter2')
    expect(text).not.toContain('postgres://')
    expect(app.logs.text()).toContain('postgres://')
    expect(app.logs.find('request.failed')).toHaveLength(1)
  })

  it('keeps the request ID, security headers, and CORS headers on a 500', async () => {
    const { request } = buildTestApp({ env: { CORS_ALLOWED_ORIGINS: 'https://app.example.com' } })
    const { headers } = await request(`${TEST_PREFIX}/boom`, {
      headers: { origin: 'https://app.example.com' },
    })

    expect(headers.get('x-request-id')).not.toBeNull()
    expect(headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(headers.get('access-control-allow-origin')).toBe('https://app.example.com')
    expect(headers.get('content-language')).toBe('fa')
  })
})

describe('HTTP exceptions', () => {
  it('maps a known status to its stable code and hides the exception message', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/http-exception/403`)
    const text = await response.text()

    expect(response.status).toBe(403)
    expect(JSON.parse(text).code).toBe('FORBIDDEN')
    expect(text).not.toContain('internal detail')
  })

  it('preserves headers set on the exception response', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/http-exception/401`)

    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toBe('Bearer realm="tadaee"')
    expect((await readJson<Envelope>(response)).code).toBe('UNAUTHENTICATED')
  })

  it('preserves an unmapped client status with a generic code', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/http-exception/422`)
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(422)
    expect(body.code).toBe('REQUEST_REJECTED')
  })

  it('maps a server status with a stable code and keeps it, such as 503', async () => {
    const app = buildTestApp()
    const response = await app.request(`${TEST_PREFIX}/http-exception/503`)
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(503)
    expect(body.code).toBe('SERVICE_UNAVAILABLE')
    expect(app.logs.find('request.failed')).toHaveLength(1)
  })

  it('preserves an unmapped server status but never exposes its message', async () => {
    const app = buildTestApp()
    const response = await app.request(`${TEST_PREFIX}/http-exception/502`)
    const text = await response.text()

    expect(response.status).toBe(502)
    expect(JSON.parse(text).code).toBe('INTERNAL_ERROR')
    expect(text).not.toContain('internal detail')
    expect(app.logs.find('request.failed')).toHaveLength(1)
  })
})

describe('validation errors', () => {
  const valid = { email: 'ada@example.com', name: 'Ada', age: 30 }

  it('accepts valid input and returns the parsed data', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/validate`, jsonBody(valid))
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(200)
    expect(body.data).toEqual(valid)
  })

  it('reports every invalid field with a code and a localized message', async () => {
    const { request } = buildTestApp()
    const response = await request(
      `${TEST_PREFIX}/validate`,
      jsonBody({ email: 'not-an-email', name: 'A', age: 5 }),
    )
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(400)
    expect(body.code).toBe('VALIDATION_ERROR')
    expect(body.message).toBe(builtInCatalogs.fa.errors.validationFailed)

    const byField = Object.fromEntries((body.details ?? []).map((detail) => [detail.field, detail]))
    expect(Object.keys(byField).sort()).toEqual(['age', 'email', 'name'])
    expect(byField.email?.code).toBe('invalid_format')
    expect(byField.name?.code).toBe('too_small')
    expect(byField.age?.code).toBe('too_small')
    expect(byField.age?.message).toContain('18')
    expect(byField.email?.message).toBe(builtInCatalogs.fa.errors.validationInvalidFormat)
  })

  it('localizes field messages for the requested language', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/validate`, {
      ...jsonBody({ ...valid, age: 5 }),
      headers: { 'content-type': 'application/json', 'accept-language': 'en' },
    })
    const body = await readJson<Envelope>(response)

    expect(body.message).toBe('The submitted data is invalid.')
    expect(body.details?.[0]?.message).toBe('The value is below the allowed limit (minimum: 18).')
  })

  it('returns no raw Zod wording and never echoes submitted values', async () => {
    const { request } = buildTestApp()
    const response = await request(
      `${TEST_PREFIX}/validate`,
      jsonBody({ email: 'echo-me-SECRETVALUE', name: 'Ada', age: 30 }),
    )
    const text = await response.text()

    expect(response.status).toBe(400)
    expect(text).not.toContain('SECRETVALUE')
    expect(text).not.toContain('Invalid input')
    expect(text).not.toContain('expected')
  })

  it('rejects unknown fields', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/validate`, jsonBody({ ...valid, isAdmin: true }))
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(400)
    expect(body.details?.some((detail) => detail.code === 'unrecognized_keys')).toBe(true)
  })

  it('rejects a wrong type', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/validate`, jsonBody({ ...valid, age: '30' }))
    const body = await readJson<Envelope>(response)

    expect(body.details?.[0]).toMatchObject({ field: 'age', code: 'invalid_type' })
  })

  it('rejects malformed JSON as a malformed request', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"email": ',
    })
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(400)
    expect(body.code).toBe('MALFORMED_REQUEST')
  })

  it('validates query parameters', async () => {
    const { request } = buildTestApp()
    const good = await request(`${TEST_PREFIX}/query?limit=10`)
    const bad = await request(`${TEST_PREFIX}/query?limit=0`)
    const text = await request(`${TEST_PREFIX}/query?limit=abc`)

    expect(good.status).toBe(200)
    expect((await readJson<Envelope>(good)).data).toEqual({ limit: 10 })
    expect(bad.status).toBe(400)
    expect((await readJson<Envelope>(bad)).details?.[0]).toMatchObject({
      field: 'limit',
      code: 'too_small',
    })
    expect(text.status).toBe(400)
  })

  it('rejects an unknown query parameter', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/query?limit=10&admin=true`)

    expect(response.status).toBe(400)
  })
})

describe('not found', () => {
  it('answers an unmatched API route with the error envelope', async () => {
    const { request } = buildTestApp()
    const response = await request('/api/v1/nowhere')
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(404)
    expect(body.code).toBe('ROUTE_NOT_FOUND')
    expect(body.message).toBe(builtInCatalogs.fa.errors.routeNotFound)
    expect(body.path).toBe('/api/v1/nowhere')
  })

  it('answers an unmatched route outside the API the same way', async () => {
    const { request } = buildTestApp()
    const response = await request('/')

    expect(response.status).toBe(404)
    expect((await readJson<Envelope>(response)).code).toBe('ROUTE_NOT_FOUND')
  })
})

describe('success helpers', () => {
  it('created answers 201 with the standard envelope', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/created`, { method: 'POST' })
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(201)
    expect(body.status).toBe(201)
    expect(body.message).toBe(builtInCatalogs.fa.common.created)
    expect(body.data).toEqual({ id: 1 })
  })

  it('paginated answers the cursor page shape', async () => {
    const { request } = buildTestApp()
    const body = await readJson<Envelope>(await request(`${TEST_PREFIX}/page`))

    expect(body.data).toEqual({ items: [1, 2], nextCursor: 'opaque', hasNextPage: true })
  })

  it('noContent answers 204 with no body', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/empty`, { method: 'DELETE' })

    expect(response.status).toBe(204)
    expect(await response.text()).toBe('')
  })
})
