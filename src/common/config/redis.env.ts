import { z } from 'zod'

import type { AppEnvironment, RedisConfig } from './config.types'
import { filePath, type ReportIssue, wholeNumber } from './env-parsers'

const redisUrl = z.string().refine((value) => {
  try {
    const url = new URL(value)
    return (url.protocol === 'redis:' || url.protocol === 'rediss:') && url.hostname.length > 0
  } catch {
    return false
  }
}, 'must be a redis:// or rediss:// URL')

export const redisEnvShape = {
  REDIS_URL: redisUrl.optional(),
  REDIS_CA_PATH: filePath.optional(),
  REDIS_KEY_PREFIX: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,32}$/, 'must be 1 to 32 letters, digits, underscores, or hyphens')
    .default('tadaee'),
  REDIS_COMMAND_TIMEOUT_MS: wholeNumber(50, 30_000).default(1_000),
}

export type RedisEnv = z.output<z.ZodObject<typeof redisEnvShape>>

export function refineRedis(
  env: RedisEnv & { NODE_ENV: AppEnvironment },
  report: ReportIssue,
): void {
  const tls = env.REDIS_URL?.startsWith('rediss:') ?? false

  if (env.NODE_ENV === 'production') {
    if (env.REDIS_URL === undefined) report('REDIS_URL', 'is required in production')
    else if (!tls) report('REDIS_URL', 'must use rediss:// (TLS) in production')
  }
  if (env.REDIS_CA_PATH !== undefined && !tls) {
    report('REDIS_CA_PATH', 'requires REDIS_URL to use rediss://')
  }
}

export function buildRedisConfig(env: RedisEnv): RedisConfig | undefined {
  if (env.REDIS_URL === undefined) return undefined
  return {
    url: env.REDIS_URL,
    caPath: env.REDIS_CA_PATH,
    keyPrefix: env.REDIS_KEY_PREFIX,
    commandTimeoutMs: env.REDIS_COMMAND_TIMEOUT_MS,
  }
}
