import { RedisClient } from 'bun'
import { afterEach, describe, expect, it } from 'bun:test'
import { z } from 'zod'

import { type Cache, createDisabledCache, createRedisCache } from '@/common/cache'
import { captureLogs } from '@test/helpers/capture-logs'
import { eventually } from '@test/helpers/eventually'
import { redis, redisConfig } from '@test/helpers/services'

const closers: Array<() => Promise<void> | void> = []
afterEach(async () => {
  for (const close of closers.splice(0)) await close()
})

function cacheFor(url: string, overrides: Parameters<typeof redisConfig>[1] = {}) {
  const logs = captureLogs()
  const cache = createRedisCache({ config: redisConfig(url, overrides), logger: logs.logger })
  closers.push(() => cache.close())
  return { cache, logs }
}

const profile = z.object({ id: z.number(), name: z.string() })
const KEY = 'profile:1'

describe('disabled cache', () => {
  it('reports unavailable for reads and false for writes, and never throws', async () => {
    const cache = createDisabledCache()

    expect(cache.enabled).toBe(false)
    expect(await cache.get(KEY, profile)).toEqual({ status: 'unavailable' })
    expect(await cache.set(KEY, { id: 1 }, 60)).toBe(false)
    expect(await cache.delete(KEY)).toBe(false)
  })
})

describe('Redis outage (nothing listens on the port)', () => {
  const down = 'redis://127.0.0.1:1'

  it('never throws: reads are unavailable, writes and deletes report false', async () => {
    const { cache } = cacheFor(down, { commandTimeoutMs: 300 })

    expect(await cache.get(KEY, profile)).toEqual({ status: 'unavailable' })
    expect(await cache.set(KEY, { id: 1, name: 'a' }, 60)).toBe(false)
    expect(await cache.delete(KEY)).toBe(false)
  })

  it('opens the breaker and then answers at once instead of waiting on a dead server', async () => {
    const { cache, logs } = cacheFor(down, { commandTimeoutMs: 300 })
    for (let i = 0; i < 5; i++) await cache.get(KEY, profile)

    const started = performance.now()
    const results = await Promise.all(Array.from({ length: 20 }, () => cache.get(KEY, profile)))

    expect(performance.now() - started).toBeLessThan(100)
    expect(results.every((result) => result.status === 'unavailable')).toBe(true)
    expect(logs.find('breaker.opened')).toHaveLength(1)
  })

  it('warns once, not once per failed call', async () => {
    const { cache, logs } = cacheFor(down, { commandTimeoutMs: 300 })
    for (let i = 0; i < 15; i++) await cache.get(KEY, profile)

    const warnings = logs.find('cache.unavailable')
    expect(warnings).toHaveLength(1)
    expect(warnings[0]?.level).toBe('warn')
  })

  it('never puts the connection URL or password in the logs', async () => {
    const { cache, logs } = cacheFor('redis://:url-sentinel-secret@127.0.0.1:1', {
      commandTimeoutMs: 300,
    })
    await cache.get(KEY, profile)

    expect(logs.text()).not.toContain('url-sentinel-secret')
  })

  it('still rejects an invalid key, because that is a programming error, not an outage', async () => {
    const { cache } = cacheFor(down)
    await expect(cache.get('bad key!', profile)).rejects.toThrow('Cache keys')
  })
})

describe.skipIf(redis.plainUrl === undefined)('live Redis', () => {
  const url = redis.plainUrl ?? ''
  const raw = () => {
    const client = new RedisClient(url)
    closers.push(() => client.close())
    return client
  }

  it('stores a value and returns it as a hit', async () => {
    const { cache } = cacheFor(url)
    expect(await cache.set(KEY, { id: 1, name: 'Ada' }, 60)).toBe(true)

    expect(await cache.get(KEY, profile)).toEqual({ status: 'hit', value: { id: 1, name: 'Ada' } })
  })

  it('reports a miss for a key that is not there', async () => {
    const { cache } = cacheFor(url)
    expect(await cache.get('profile:never-set', profile)).toEqual({ status: 'miss' })
  })

  it('round-trips Persian text and nested JSON', async () => {
    const { cache } = cacheFor(url)
    const value = { id: 7, name: 'تداعی', tags: ['شعر', 'داستان'] }
    await cache.set('persian:1', value, 60)

    const result = await cache.get(
      'persian:1',
      z.object({ id: z.number(), name: z.string(), tags: z.array(z.string()) }),
    )
    expect(result).toEqual({ status: 'hit', value })
  })

  it('expires after the TTL', async () => {
    const { cache } = cacheFor(url)
    await cache.set('short:1', { id: 1, name: 'x' }, 1)

    expect(
      await eventually(async () => (await cache.get('short:1', profile)).status === 'miss', 4_000),
    ).toBe(true)
  })

  it('deletes keys, and deleting a missing key is not a failure', async () => {
    const { cache } = cacheFor(url)
    await cache.set('del:1', { id: 1, name: 'a' }, 60)
    await cache.set('del:2', { id: 2, name: 'b' }, 60)

    expect(await cache.delete('del:1', 'del:2', 'del:never')).toBe(true)
    expect(await cache.get('del:1', profile)).toEqual({ status: 'miss' })
    expect(await cache.get('del:2', profile)).toEqual({ status: 'miss' })
  })

  it('namespaces every key under the configured prefix', async () => {
    const { cache } = cacheFor(url, { keyPrefix: 'ns-test' })
    await cache.set('scoped:1', { id: 1, name: 'a' }, 60)

    expect(await raw().get('ns-test:scoped:1')).toBe('{"id":1,"name":"a"}')
    expect(await raw().get('scoped:1')).toBeNull()
  })

  it('treats a value of the wrong shape as a miss and removes it', async () => {
    const { cache } = cacheFor(url)
    await cache.set('shape:1', { id: 'not-a-number' }, 60)

    expect(await cache.get('shape:1', profile)).toEqual({ status: 'miss' })
    expect(await raw().get('tadaee-test:shape:1')).toBeNull()
  })

  it('treats a value that is not JSON as a miss', async () => {
    const { cache } = cacheFor(url)
    await raw().set('tadaee-test:garbage:1', '{not json')

    expect(await cache.get('garbage:1', profile)).toEqual({ status: 'miss' })
  })

  it.each([
    ['an empty key', ''],
    ['spaces', 'a b'],
    ['a newline', 'a\nb'],
    ['a glob character', 'a*'],
    ['a key over 200 characters', 'k'.repeat(201)],
  ])('rejects %s', async (_label, key) => {
    const { cache } = cacheFor(url)
    await expect(cache.get(key, profile)).rejects.toThrow()
    await expect(cache.set(key, { id: 1 }, 60)).rejects.toThrow()
  })

  it.each([[0], [-1], [1.5], [8 * 24 * 3600]])('rejects a TTL of %p', async (ttl) => {
    const { cache } = cacheFor(url)
    await expect(cache.set(KEY, { id: 1 }, ttl)).rejects.toThrow('TTL')
  })

  it('rejects values that cannot be stored', async () => {
    const { cache } = cacheFor(url)

    await expect(cache.set(KEY, undefined, 60)).rejects.toThrow('JSON')
    await expect(cache.set(KEY, 'x'.repeat(300 * 1024), 60)).rejects.toThrow('limited')
  })

  it('reports unavailable for a wrong password instead of throwing', async () => {
    const { cache } = cacheFor('redis://:wrong-password@127.0.0.1:6479', { commandTimeoutMs: 500 })
    expect(await cache.get(KEY, profile)).toEqual({ status: 'unavailable' })
  })
})

describe.skipIf(redis.tlsUrl === undefined || redis.caPath === undefined)('Redis over TLS', () => {
  const url = redis.tlsUrl ?? ''

  const works = async (cache: Cache) =>
    (await cache.set('tls:1', { id: 1, name: 'x' }, 30)) === true

  it('connects when the server certificate is signed by the trusted CA', async () => {
    const { cache } = cacheFor(url, { caPath: redis.caPath })

    expect(await works(cache)).toBe(true)
    expect(await cache.get('tls:1', profile)).toMatchObject({ status: 'hit' })
  })

  it('reports unavailable when the CA did not sign the server certificate', async () => {
    const { cache } = cacheFor(url, { caPath: redis.otherCaPath, commandTimeoutMs: 500 })
    expect(await works(cache)).toBe(false)
  })

  it('reports unavailable when no CA is supplied for a self-signed server', async () => {
    const { cache } = cacheFor(url, { commandTimeoutMs: 500 })
    expect(await works(cache)).toBe(false)
  })
})
