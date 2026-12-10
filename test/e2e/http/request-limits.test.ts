import { describe, expect, it } from 'bun:test'

import { buildTestApp, TEST_PREFIX } from '@test/helpers/build-test-app'
import { type Envelope, readJson } from '@test/helpers/http'

const ECHO = `${TEST_PREFIX}/echo-size`
const json = { 'content-type': 'application/json' }

function chunkedBody(totalBytes: number): ReadableStream<Uint8Array> {
  let sent = 0
  return new ReadableStream({
    pull(controller) {
      if (sent >= totalBytes) return controller.close()
      const size = Math.min(10, totalBytes - sent)
      controller.enqueue(new Uint8Array(size).fill(97))
      sent += size
    },
  })
}

describe('request body limit', () => {
  const env = { BODY_LIMIT_BYTES: '100' }

  it('accepts a body at the limit', async () => {
    const { request } = buildTestApp({ env })
    const response = await request(ECHO, { method: 'POST', headers: json, body: 'a'.repeat(100) })

    expect(response.status).toBe(200)
  })

  it('rejects a larger body with the 413 error envelope', async () => {
    const { request } = buildTestApp({ env })
    const response = await request(ECHO, { method: 'POST', headers: json, body: 'a'.repeat(101) })
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(413)
    expect(body.code).toBe('PAYLOAD_TOO_LARGE')
    expect(body.status).toBe(413)
    expect(response.headers.get('x-request-id')).not.toBeNull()
  })

  it('rejects an oversized body that declares no length (chunked)', async () => {
    const { request } = buildTestApp({ env })
    const response = await request(ECHO, {
      method: 'POST',
      headers: json,
      body: chunkedBody(500),
      duplex: 'half',
    } as RequestInit)
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(413)
    expect(body.code).toBe('PAYLOAD_TOO_LARGE')
  })

  it('accepts a chunked body within the limit', async () => {
    const { request } = buildTestApp({ env })
    const response = await request(ECHO, {
      method: 'POST',
      headers: json,
      body: chunkedBody(50),
      duplex: 'half',
    } as RequestInit)

    expect(response.status).toBe(200)
  })

  it('localizes the rejection', async () => {
    const { request } = buildTestApp({ env })
    const response = await request(ECHO, {
      method: 'POST',
      headers: { ...json, 'accept-language': 'en' },
      body: 'a'.repeat(200),
    })
    const body = await readJson<Envelope>(response)

    expect(body.message).toBe('The request is larger than the allowed size.')
  })
})

describe('content type', () => {
  it.each([['application/json'], ['application/json; charset=utf-8'], ['Application/JSON']])(
    'accepts a JSON body sent as %s',
    async (contentType) => {
      const { request } = buildTestApp()
      const response = await request(ECHO, {
        method: 'POST',
        headers: { 'content-type': contentType },
        body: '{"a":1}',
      })

      expect(response.status).toBe(200)
    },
  )

  it.each([
    ['text/plain'],
    ['multipart/form-data; boundary=x'],
    ['application/x-www-form-urlencoded'],
    ['application/xml'],
  ])('rejects a body sent as %s with 415', async (contentType) => {
    const { request } = buildTestApp()
    const response = await request(ECHO, {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: 'payload',
    })
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(415)
    expect(body.code).toBe('UNSUPPORTED_MEDIA_TYPE')
  })

  it('rejects a body with no content type', async () => {
    const { request } = buildTestApp()
    const response = await request(ECHO, { method: 'POST', body: new Uint8Array([1, 2, 3]) })

    expect(response.status).toBe(415)
  })

  it('lets a bodiless write request through regardless of content type', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/created`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
    })

    expect(response.status).toBe(201)
  })

  it('does not restrict reads', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/ok`, {
      headers: { 'content-type': 'text/plain' },
    })

    expect(response.status).toBe(200)
  })

  it('checks the content type before the route runs', async () => {
    const { request } = buildTestApp()
    const response = await request(`${TEST_PREFIX}/validate`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '{"email":"a@b.co","name":"Ada","age":30}',
    })

    expect(response.status).toBe(415)
  })
})
