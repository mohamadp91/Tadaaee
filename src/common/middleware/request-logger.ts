import type { MiddlewareHandler } from 'hono'
import { matchedRoutes } from 'hono/route'

import type { AppEnv } from '@/common/http'
import type { Logger } from '@/common/logger'

function levelFor(status: number): 'info' | 'warn' | 'error' {
  if (status >= 500) return 'error'
  if (status >= 400) return 'warn'
  return 'info'
}


export function requestLogger(logger: Logger): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const requestLog = logger.child({ requestId: c.var.requestId })
    c.set('logger', requestLog)

    const started = performance.now()
    await next()
    const durationMs = Math.round((performance.now() - started) * 100) / 100

    const route = matchedRoutes(c)
      .filter((matched) => matched.method !== 'ALL')
      .at(-1)?.path
    const status = c.res.status

    requestLog[levelFor(status)](
      {
        event: 'request.completed',
        method: c.req.method,
        path: c.req.path,
        ...(route === undefined ? {} : { route }),
        status,
        durationMs,
      },
      'Request completed',
    )
  }
}
