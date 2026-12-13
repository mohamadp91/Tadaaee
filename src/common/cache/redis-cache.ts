import { readFileSync } from 'node:fs'
import { RedisClient } from 'bun'
import type { ZodType } from 'zod'

import type { RedisConfig } from '@/common/config'
import type { Logger } from '@/common/logger'
import { createCircuitBreaker } from '@/common/resilience'

import { assertValidKey, assertValidTtl, type Cache, type CacheRead, serializeValue } from './cache'

const CONNECT_TIMEOUT_MS = 2_000
const WARN_INTERVAL_MS = 30_000

export interface RedisCacheOptions {
  readonly config: RedisConfig
  readonly logger: Logger
}

function createClient(config: RedisConfig): RedisClient {
  const tls = config.url.startsWith('rediss:')
  return new RedisClient(config.url, {
    connectionTimeout: CONNECT_TIMEOUT_MS,
    enableOfflineQueue: false,
    ...(tls
      ? {
          tls:
            config.caPath === undefined
              ? true
              : { ca: readFileSync(config.caPath, 'utf8'), rejectUnauthorized: true },
        }
      : {}),
  })
}

export function createRedisCache({ config, logger }: RedisCacheOptions): Cache {
  const client = createClient(config)
  const prefix = `${config.keyPrefix}:`
  let lastWarnAt = 0

  const breaker = createCircuitBreaker({
    name: 'redis',
    timeoutMs: config.commandTimeoutMs,
    logger,
  })

  async function command<T>(operation: string, run: () => Promise<T>): Promise<T | undefined> {
    try {
      return await breaker.execute(async () => {
        if (!client.connected) await client.connect()
        return run()
      })
    } catch (err) {
      const now = Date.now()
      if (now - lastWarnAt >= WARN_INTERVAL_MS) {
        lastWarnAt = now
        logger.warn(
          { event: 'cache.unavailable', operation, breaker: breaker.state, err },
          'Cache is unavailable; falling back to the source of truth',
        )
      }
      return undefined
    }
  }

  return {
    enabled: true,

    async get<T>(key: string, schema: ZodType<T>): Promise<CacheRead<T>> {
      assertValidKey(key)
      const raw = await command('get', () => client.get(prefix + key))
      if (raw === undefined) return { status: 'unavailable' }
      if (raw === null) return { status: 'miss' }

      try {
        const parsed = schema.safeParse(JSON.parse(raw))
        if (parsed.success) return { status: 'hit', value: parsed.data }
      } catch {}
      await command('delete', () => client.del(prefix + key))
      return { status: 'miss' }
    },

    async set(key, value, ttlSeconds) {
      assertValidKey(key)
      assertValidTtl(ttlSeconds)
      const json = serializeValue(value)
      const reply = await command('set', () =>
        client.send('SET', [prefix + key, json, 'EX', String(ttlSeconds)]),
      )
      return reply === 'OK'
    },

    async delete(...keys) {
      for (const key of keys) assertValidKey(key)
      if (keys.length === 0) return true
      const removed = await command('delete', () => client.del(...keys.map((key) => prefix + key)))
      return removed !== undefined
    },

    async close() {
      breaker.shutdown()
      client.close()
    },
  }
}
