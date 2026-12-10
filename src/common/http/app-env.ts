import type { Context } from 'hono'

import type { Translator } from '@/common/i18n'
import type { Logger } from '@/common/logger'

export interface AppVariables {
  requestId: string
  locale: string
  t: Translator
  logger: Logger
}

export type AppEnv = { Variables: AppVariables }


export function readVariables(c: Context<AppEnv>): Partial<AppVariables> {
  return c.var
}
