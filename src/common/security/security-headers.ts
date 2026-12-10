import type { MiddlewareHandler } from 'hono'
import { secureHeaders } from 'hono/secure-headers'

import type { AppEnvironment } from '@/common/config'

const HSTS = 'max-age=31536000; includeSubDomains'

export interface SecurityHeadersOptions {
  readonly environment: AppEnvironment
}

export function securityHeaders(options: SecurityHeadersOptions): MiddlewareHandler {
  const apply = secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'none'"],
      frameAncestors: ["'none'"],
    },
    strictTransportSecurity: options.environment === 'production' ? HSTS : false,
    referrerPolicy: 'no-referrer',
    crossOriginResourcePolicy: 'same-site',
    xFrameOptions: 'DENY',
  })

  return async (c, next) => {
    c.header('Cache-Control', 'no-store')
    return apply(c, next)
  }
}
