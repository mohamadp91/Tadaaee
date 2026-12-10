import { z } from 'zod'

import { APP_ENVIRONMENTS, type AppConfig, LOG_LEVELS } from './config.types'

const wholeNumber = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d{1,10}$/, 'must be a whole number')
    .transform(Number)
    .pipe(z.number().min(min, `must be at least ${min}`).max(max, `must be at most ${max}`))

const booleanFlag = z
  .string()
  .refine((value) => value === 'true' || value === 'false', 'must be "true" or "false"')
  .transform((value) => value === 'true')

const ORIGIN_LIST_MESSAGE =
  'must be a comma-separated list of exact origins such as https://example.com (no wildcard, path, or trailing slash)'

function parseOrigin(entry: string): string | undefined {
  try {
    const url = new URL(entry)
    const isHttp = url.protocol === 'http:' || url.protocol === 'https:'
    return isHttp && url.origin === entry ? url.origin : undefined
  } catch {
    return undefined
  }
}

const originList = z.string().transform((raw, ctx) => {
  const origins: string[] = []
  for (const entry of raw.split(',').map((item) => item.trim())) {
    if (entry.length === 0) continue
    const origin = parseOrigin(entry)
    if (origin === undefined) {
      ctx.addIssue({ code: 'custom', message: ORIGIN_LIST_MESSAGE })
      return z.NEVER
    }
    if (!origins.includes(origin)) origins.push(origin)
  }
  return origins
})

const LOCALE_PATTERN = /^[a-z]{2,3}$/

const localeTag = z.string().regex(LOCALE_PATTERN, 'must be two or three lowercase letters')

const localeList = z.string().transform((raw, ctx) => {
  const locales: string[] = []
  for (const entry of raw.split(',').map((item) => item.trim())) {
    if (entry.length === 0) continue
    if (!LOCALE_PATTERN.test(entry)) {
      ctx.addIssue({
        code: 'custom',
        message: 'must be a comma-separated list of two or three lowercase letters, such as fa,en',
      })
      return z.NEVER
    }
    if (!locales.includes(entry)) locales.push(entry)
  }
  if (locales.length === 0) {
    ctx.addIssue({ code: 'custom', message: 'must contain at least one locale' })
    return z.NEVER
  }
  return locales
})

const MIB = 1024 * 1024

export const envShape = z.object({
  NODE_ENV: z.enum(APP_ENVIRONMENTS),
  HOST: z.string().min(1).max(255).default('127.0.0.1'),
  PORT: wholeNumber(0, 65_535).default(3000),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  CORS_ALLOWED_ORIGINS: originList.default([]),
  BODY_LIMIT_BYTES: wholeNumber(1, 100 * MIB).default(MIB),
  TRUST_INCOMING_REQUEST_ID: booleanFlag.default(false),
  HEALTH_CHECK_TIMEOUT_MS: wholeNumber(100, 30_000).default(2_000),
  SHUTDOWN_TIMEOUT_MS: wholeNumber(1_000, 120_000).default(10_000),
  I18N_LOCALES: localeList.default(['fa', 'en']),
  I18N_DEFAULT_LOCALE: localeTag.default('fa'),
})

export const CONFIG_ENV_NAMES: readonly string[] = Object.keys(envShape.shape)

export const envSchema = envShape
  .superRefine((env, ctx) => {
    if (!env.I18N_LOCALES.includes(env.I18N_DEFAULT_LOCALE)) {
      ctx.addIssue({
        code: 'custom',
        path: ['I18N_DEFAULT_LOCALE'],
        message: 'must be one of the locales listed in I18N_LOCALES',
      })
    }
    if (env.NODE_ENV === 'production') {
      const insecure = env.CORS_ALLOWED_ORIGINS.some((origin) => !origin.startsWith('https://'))
      if (insecure) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ALLOWED_ORIGINS'],
          message: 'must contain only https origins in production',
        })
      }
    }
  })
  .transform(
    (env): AppConfig => ({
      environment: env.NODE_ENV,
      http: {
        host: env.HOST,
        port: env.PORT,
        bodyLimitBytes: env.BODY_LIMIT_BYTES,
        corsAllowedOrigins: env.CORS_ALLOWED_ORIGINS,
        trustIncomingRequestId: env.TRUST_INCOMING_REQUEST_ID,
        healthCheckTimeoutMs: env.HEALTH_CHECK_TIMEOUT_MS,
        shutdownTimeoutMs: env.SHUTDOWN_TIMEOUT_MS,
      },
      logging: { level: env.LOG_LEVEL },
      i18n: { locales: env.I18N_LOCALES, defaultLocale: env.I18N_DEFAULT_LOCALE },
    }),
  )
