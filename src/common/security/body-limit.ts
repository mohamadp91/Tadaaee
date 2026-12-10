import type { MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { PayloadTooLargeError } from '@/common/errors'
import { type AppEnv, buildErrorResponse } from '@/common/http'

export interface BodyLimitOptions {
  readonly maxBytes: number
}

export function requestBodyLimit(options: BodyLimitOptions): MiddlewareHandler<AppEnv> {
  return bodyLimit({
    maxSize: options.maxBytes,
    onError: (c) => buildErrorResponse(c, new PayloadTooLargeError()),
  })
}
