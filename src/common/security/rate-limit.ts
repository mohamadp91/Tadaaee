import type { Context, MiddlewareHandler } from 'hono'

import { RateLimitedError } from '@/common/errors'
import type { AppEnv } from '@/common/http'

const MAX_KEYS = 10_000

interface Server {
  requestIP?(request: Request): { address: string } | null
}

function clientIp(c: Context<AppEnv>, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim()
    if (forwarded) return forwarded
  }
  const server = c.env as Server | undefined
  return server?.requestIP?.(c.req.raw)?.address ?? 'unknown'
}

/** Fixed window per client, held in memory: one process only. */
export function rateLimit(options: {
  max: number
  windowMs: number
  trustProxy: boolean
}): MiddlewareHandler<AppEnv> {
  const entries = new Map<string, { count: number; resetAt: number }>()

  return async (c, next) => {
    const key = clientIp(c, options.trustProxy)
    const now = Date.now()
    let entry = entries.get(key)
    if (!entry || entry.resetAt <= now) {
      entries.delete(key)
      const oldest = entries.keys().next().value
      if (entries.size >= MAX_KEYS && oldest !== undefined) entries.delete(oldest)
      entry = { count: 0, resetAt: now + options.windowMs }
      entries.set(key, entry)
    }
    entry.count += 1
    if (entry.count > options.max) {
      c.header('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)))
      throw new RateLimitedError()
    }
    await next()
  }
}
