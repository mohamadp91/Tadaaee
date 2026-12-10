import type { Hono } from 'hono'

import type { AppEnv } from './app-env'

export interface ApiModule {
  readonly basePath: string
  readonly routes: Hono<AppEnv>
}
