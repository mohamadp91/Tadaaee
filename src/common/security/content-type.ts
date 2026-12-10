import type { Context, MiddlewareHandler } from 'hono'

import { UnsupportedMediaTypeError } from '@/common/errors'
import type { AppEnv } from '@/common/http'

const METHODS_WITH_BODY = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function hasBody(c: Context<AppEnv>): boolean {
  if (c.req.raw.body !== null) return true
  const length = c.req.header('content-length')
  if (length !== undefined && length !== '0') return true
  return c.req.header('transfer-encoding') !== undefined
}

export function requireContentType(allowed: readonly string[]): MiddlewareHandler<AppEnv> {
  const accepted = new Set(allowed.map((type) => type.toLowerCase()))

  return async (c, next) => {
    if (METHODS_WITH_BODY.has(c.req.method) && hasBody(c)) {
      const mediaType =
        (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
      if (!accepted.has(mediaType)) throw new UnsupportedMediaTypeError()
    }
    await next()
  }
}
