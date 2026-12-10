import { Hono } from 'hono'

import { ServiceUnavailableError } from '@/common/errors'
import { type ApiModule, type AppEnv, ok } from '@/common/http'

import { type ReadinessCheck, runReadinessChecks } from './readiness'

export interface HealthModuleOptions {
  readonly readinessChecks: readonly ReadinessCheck[]
  readonly checkTimeoutMs: number
}

export function createHealthModule(options: HealthModuleOptions): ApiModule {
  const routes = new Hono<AppEnv>()

  routes.get('/live', (c) =>
    ok(c, { status: 'up' }, { code: 'SERVICE_ALIVE', messageKey: 'common.serviceAlive' }),
  )

  routes.get('/ready', async (c) => {
    const ready = await runReadinessChecks(options.readinessChecks, {
      timeoutMs: options.checkTimeoutMs,
      logger: c.var.logger,
    })
    if (!ready) throw new ServiceUnavailableError()

    return ok(c, { status: 'ready' }, { code: 'SERVICE_READY', messageKey: 'common.serviceReady' })
  })

  return { basePath: '/health', routes }
}
