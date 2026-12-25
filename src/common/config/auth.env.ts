import { randomBytes } from 'node:crypto'
import { z } from 'zod'

import type { AppEnvironment } from './config.types'
import type { ReportIssue } from './env-parsers'

const secret = z.string().min(32, 'must be at least 32 characters').optional()

export const authEnvShape = { AUTH_JWT_SECRET: secret, AUTH_CSRF_SECRET: secret }

type AuthEnv = z.output<z.ZodObject<typeof authEnvShape>>

export function refineAuth(env: AuthEnv & { NODE_ENV: AppEnvironment }, report: ReportIssue) {
  if (env.NODE_ENV !== 'production') return
  if (!env.AUTH_JWT_SECRET) report('AUTH_JWT_SECRET', 'is required in production')
  if (!env.AUTH_CSRF_SECRET) report('AUTH_CSRF_SECRET', 'is required in production')
}

export function buildAuthConfig(env: AuthEnv) {
  const random = () => randomBytes(32).toString('hex')
  return {
    jwtSecret: env.AUTH_JWT_SECRET ?? random(),
    csrfSecret: env.AUTH_CSRF_SECRET ?? random(),
  }
}
