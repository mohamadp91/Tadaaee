import type { MiddlewareHandler } from 'hono'
import { cors } from 'hono/cors'

export interface CorsOptions {
  readonly allowedOrigins: readonly string[]
}

export function corsPolicy(options: CorsOptions): MiddlewareHandler {
  const allowed = new Set(options.allowedOrigins)

  const policy = cors({
    origin: (origin) => (allowed.has(origin) ? origin : null),
    allowMethods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Accept', 'Accept-Language', 'X-CSRF-Token', 'X-Request-Id'],
    exposeHeaders: ['X-Request-Id'],
    maxAge: 600,
  })

  return async (c, next) => {
    c.header('Vary', 'Origin', { append: true })

    const origin = c.req.header('origin')
    if (origin === undefined || !allowed.has(origin)) return next()

    c.header('Access-Control-Allow-Credentials', 'true')
    return policy(c, next)
  }
}
