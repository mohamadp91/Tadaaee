import { S3Client } from 'bun'

import type { S3StorageConfig } from '@/common/config'
import { ServiceUnavailableError } from '@/common/errors'
import type { Logger } from '@/common/logger'
import { createCircuitBreaker } from '@/common/resilience'

import type { DownloadUrlOptions, FileStorage, PutObjectInput, StoredObject } from './file-storage'
import { assertSafeKey } from './storage-keys'

export interface S3FileStorageOptions {
  readonly config: S3StorageConfig
  readonly logger: Logger
}

function isNotFound(error: unknown): boolean {
  return (error as { code?: unknown }).code === 'NoSuchKey'
}
function mediaType(value: string): string {
  return value.split(';')[0]?.trim() || 'application/octet-stream'
}

export function createS3FileStorage({ config, logger }: S3FileStorageOptions): FileStorage {
  const client = new S3Client({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    endpoint: config.endpoint,
    bucket: config.bucket,
    region: config.region,
    virtualHostedStyle: !config.pathStyle,
  })

  const breaker = createCircuitBreaker({
    name: 's3',
    timeoutMs: config.timeoutMs,
    logger,
    isExpectedError: isNotFound,
  })

  async function remote<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await breaker.execute(operation)
    } catch (error) {
      throw new ServiceUnavailableError({ cause: error })
    }
  }

  async function head(key: string): Promise<StoredObject | undefined> {
    assertSafeKey(key)
    try {
      const info = await remote(() => client.file(key).stat())
      return { key, size: info.size, contentType: mediaType(info.type) }
    } catch (error) {
      if (isNotFound((error as Error).cause)) return undefined
      throw error
    }
  }

  return {
    async put(input: PutObjectInput) {
      assertSafeKey(input.key)
      const size = input.body instanceof Blob ? input.body.size : input.body.byteLength
      await remote(() => client.write(input.key, input.body, { type: input.contentType }))
      return { key: input.key, size, contentType: mediaType(input.contentType) }
    },

    head,

    async exists(key) {
      assertSafeKey(key)
      return remote(() => client.file(key).exists())
    },

    async read(key) {
      assertSafeKey(key)
      try {
        return await remote(() => client.file(key).bytes())
      } catch (error) {
        if (isNotFound((error as Error).cause)) return undefined
        throw error
      }
    },

    async readStart(key: string, length: number) {
      assertSafeKey(key)
      try {
        return await remote(() => client.file(key).slice(0, length).bytes())
      } catch (error) {
        if (isNotFound((error as Error).cause)) return undefined
        throw error
      }
    },

    async delete(key) {
      assertSafeKey(key)
      await remote(() => client.delete(key))
    },

    async createUploadUrl(key: string, contentType: string) {
      assertSafeKey(key)
      return client.file(key).presign({ method: 'PUT', expiresIn: 900, type: contentType })
    },

    async createDownloadUrl(key, options: DownloadUrlOptions = {}) {
      assertSafeKey(key)
      return client.file(key).presign({
        method: 'GET',
        expiresIn: options.expiresInSeconds ?? config.signedUrlTtlSeconds,
      })
    },

    async close() {
      breaker.shutdown()
    },
  }
}
