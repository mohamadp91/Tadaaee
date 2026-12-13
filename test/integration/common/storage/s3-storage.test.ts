import { afterAll, beforeAll, describe, expect, it } from 'bun:test'

import type { S3StorageConfig } from '@/common/config'
import { ServiceUnavailableError } from '@/common/errors'
import { createS3FileStorage, generateStorageKey } from '@/common/storage'
import { captureLogs } from '@test/helpers/capture-logs'
import { s3 } from '@test/helpers/services'

import { defineStorageContract } from './storage-contract'

function s3Config(overrides: Partial<S3StorageConfig> = {}): S3StorageConfig {
  return {
    driver: 's3',
    endpoint: s3.endpoint ?? 'http://127.0.0.1:1',
    region: 'us-east-1',
    bucket: s3.bucket,
    accessKeyId: s3.accessKeyId,
    secretAccessKey: s3.secretAccessKey,
    pathStyle: true,
    timeoutMs: 2_000,
    signedUrlTtlSeconds: 60,
    ...overrides,
  }
}

describe.skipIf(s3.endpoint === undefined)('S3-compatible storage (emulator)', () => {
  beforeAll(async () => {
    // Creating the bucket is provisioning, not something the application does.
    await fetch(`${s3.endpoint}/${s3.bucket}`, { method: 'PUT' })
  })

  defineStorageContract('S3', async () => ({
    storage: createS3FileStorage({ config: s3Config(), logger: captureLogs().logger }),
    cleanup: async () => {},
  }))

  it('creates a temporary download URL that serves the stored bytes', async () => {
    const storage = createS3FileStorage({ config: s3Config(), logger: captureLogs().logger })
    const key = generateStorageKey({ prefix: 'media', extension: 'png' })
    await storage.put({ key, body: new Uint8Array([9, 8, 7]), contentType: 'image/png' })

    const url = await storage.createDownloadUrl(key, { expiresInSeconds: 30 })
    expect(url).toContain('X-Amz-Signature=')
    expect(url).toContain('X-Amz-Expires=30')

    const response = await fetch(url ?? '')
    expect(response.status).toBe(200)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([9, 8, 7]))
    expect(response.headers.get('content-type')).toContain('image/png')
    await storage.close()
  })

  it('uses the configured default lifetime for download URLs', async () => {
    const storage = createS3FileStorage({
      config: s3Config({ signedUrlTtlSeconds: 90 }),
      logger: captureLogs().logger,
    })
    const key = generateStorageKey({ prefix: 'media', extension: 'png' })

    expect(await storage.createDownloadUrl(key)).toContain('X-Amz-Expires=90')
    await storage.close()
  })

  it('does not treat a missing object as a provider failure, however often it is asked for', async () => {
    const logs = captureLogs()
    const storage = createS3FileStorage({ config: s3Config(), logger: logs.logger })
    const key = generateStorageKey({ prefix: 'media', extension: 'png' })

    for (let i = 0; i < 12; i++) expect(await storage.head(key)).toBeUndefined()

    expect(logs.find('breaker.opened')).toHaveLength(0)
    await storage.put({ key, body: new Uint8Array([1]), contentType: 'image/png' })
    expect(await storage.exists(key)).toBe(true)
    await storage.close()
  })

  afterAll(async () => {})
})

describe('S3-compatible storage when the provider is unreachable', () => {
  const key = generateStorageKey({ prefix: 'media', extension: 'png' })
  const body = new Uint8Array([1])
  const dead = (overrides: Partial<S3StorageConfig> = {}) =>
    s3Config({ endpoint: 'http://127.0.0.1:1', ...overrides })

  it('reports ServiceUnavailableError, never a raw provider error', async () => {
    const storage = createS3FileStorage({
      config: dead({ timeoutMs: 500 }),
      logger: captureLogs().logger,
    })

    await expect(storage.put({ key, body, contentType: 'image/png' })).rejects.toBeInstanceOf(
      ServiceUnavailableError,
    )
    await expect(storage.head(key)).rejects.toBeInstanceOf(ServiceUnavailableError)
    await expect(storage.read(key)).rejects.toBeInstanceOf(ServiceUnavailableError)
    await expect(storage.delete(key)).rejects.toBeInstanceOf(ServiceUnavailableError)
    await storage.close()
  })

  it('opens the circuit and then fails at once instead of waiting on a dead provider', async () => {
    const logs = captureLogs()
    const storage = createS3FileStorage({
      config: dead({ timeoutMs: 500 }),
      logger: logs.logger,
    })
    for (let i = 0; i < 5; i++) await storage.exists(key).catch(() => {})

    const started = performance.now()
    const outcomes = await Promise.allSettled(Array.from({ length: 20 }, () => storage.exists(key)))

    expect(performance.now() - started).toBeLessThan(150)
    expect(outcomes.every((outcome) => outcome.status === 'rejected')).toBe(true)
    expect(logs.find('breaker.opened')).toHaveLength(1)
    await storage.close()
  })

  it('still creates download URLs, because signing is local and needs no provider', async () => {
    const storage = createS3FileStorage({ config: dead(), logger: captureLogs().logger })

    expect(await storage.createDownloadUrl(key)).toContain('X-Amz-Signature=')
    await storage.close()
  })

  it('never puts credentials in the logs', async () => {
    const logs = captureLogs()
    const storage = createS3FileStorage({
      config: dead({ secretAccessKey: 'secret-sentinel-value', timeoutMs: 300 }),
      logger: logs.logger,
    })
    for (let i = 0; i < 6; i++) await storage.exists(key).catch(() => {})

    expect(logs.text()).not.toContain('secret-sentinel-value')
    await storage.close()
  })
})
