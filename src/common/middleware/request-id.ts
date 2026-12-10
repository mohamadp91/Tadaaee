import type { MiddlewareHandler } from 'hono'

import type { AppEnv } from '@/common/http'

export const REQUEST_ID_HEADER = 'X-Request-Id'

const VALID_REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/

export interface RequestIdOptions {
  readonly trustIncoming: boolean
}

export function requestId(options: RequestIdOptions): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const incoming = options.trustIncoming ? c.req.header(REQUEST_ID_HEADER) : undefined
    const id =
      incoming !== undefined && VALID_REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID()

    c.set('requestId', id)
    c.header(REQUEST_ID_HEADER, id)
    await next()
  }
}
