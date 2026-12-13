import { z } from 'zod'

import type { AppEnvironment, StorageConfig } from './config.types'
import { booleanFlag, filePath, type ReportIssue, wholeNumber } from './env-parsers'

export const STORAGE_DRIVERS = ['local', 's3'] as const

const httpUrl = z.string().refine((value) => {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}, 'must be an http:// or https:// URL')

export const storageEnvShape = {
  STORAGE_DRIVER: z.enum(STORAGE_DRIVERS).default('local'),
  STORAGE_LOCAL_DIR: filePath.default('./var/storage'),
  STORAGE_SIGNED_URL_TTL_SECONDS: wholeNumber(10, 604_800).default(300),
  S3_ENDPOINT: httpUrl.optional(),
  S3_REGION: z.string().min(1).max(64).default('us-east-1'),
  S3_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, 'must be a valid bucket name')
    .optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).max(256).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).max(1024).optional(),
  S3_PATH_STYLE: booleanFlag.default(true),
  S3_TIMEOUT_MS: wholeNumber(500, 120_000).default(10_000),
}

export type StorageEnv = z.output<z.ZodObject<typeof storageEnvShape>>

export function refineStorage(
  env: StorageEnv & { NODE_ENV: AppEnvironment },
  report: ReportIssue,
): void {
  if (env.STORAGE_DRIVER !== 's3') return

  for (const [variable, value] of [
    ['S3_ENDPOINT', env.S3_ENDPOINT],
    ['S3_BUCKET', env.S3_BUCKET],
    ['S3_ACCESS_KEY_ID', env.S3_ACCESS_KEY_ID],
    ['S3_SECRET_ACCESS_KEY', env.S3_SECRET_ACCESS_KEY],
  ] as const) {
    if (value === undefined) report(variable, 'is required when STORAGE_DRIVER is s3')
  }

  if (env.NODE_ENV === 'production' && env.S3_ENDPOINT?.startsWith('http://')) {
    report('S3_ENDPOINT', 'must use https in production')
  }
}

export function buildStorageConfig(env: StorageEnv): StorageConfig {
  if (env.STORAGE_DRIVER === 'local') {
    return {
      driver: 'local',
      directory: env.STORAGE_LOCAL_DIR,
      signedUrlTtlSeconds: env.STORAGE_SIGNED_URL_TTL_SECONDS,
    }
  }

  return {
    driver: 's3',
    endpoint: env.S3_ENDPOINT ?? '',
    region: env.S3_REGION,
    bucket: env.S3_BUCKET ?? '',
    accessKeyId: env.S3_ACCESS_KEY_ID ?? '',
    secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? '',
    pathStyle: env.S3_PATH_STYLE,
    timeoutMs: env.S3_TIMEOUT_MS,
    signedUrlTtlSeconds: env.STORAGE_SIGNED_URL_TTL_SECONDS,
  }
}
