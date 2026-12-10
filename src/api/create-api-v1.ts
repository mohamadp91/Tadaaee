import { Hono } from 'hono'

import type { ApiModule, AppEnv } from '@/common/http'

export const API_V1_BASE_PATH = '/api/v1'

export function createApiV1(modules: readonly ApiModule[]): Hono<AppEnv> {
  const api = new Hono<AppEnv>()
  const seen = new Set<string>()

  for (const module of modules) {
    if (seen.has(module.basePath)) {
      throw new Error(`Two API modules use the base path "${module.basePath}"`)
    }
    seen.add(module.basePath)
    api.route(module.basePath, module.routes)
  }

  return api
}
