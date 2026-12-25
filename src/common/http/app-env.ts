import type { Context } from 'hono'

import type { Translator } from '@/common/i18n'
import type { Logger } from '@/common/logger'

export type Role = 'admin' | 'writer' | 'user'

export interface Principal {
  readonly userId: string
  readonly sessionId: string
  readonly role: Role
}

export interface AppVariables {
  requestId: string
  locale: string
  t: Translator
  logger: Logger
  auth: Principal
}

export type AppEnv = { Variables: AppVariables }

export function readVariables(c: Context<AppEnv>): Partial<AppVariables> {
  return c.var
}
