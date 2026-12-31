import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'

import { ServiceUnavailableError } from '@/common/errors'
import { generateId } from '@/common/ids'

import type { FileStorage, PutObjectInput, StoredObject } from './file-storage'
import { assertSafeKey } from './storage-keys'

const METADATA_DIRECTORY = '.meta'
const DEFAULT_CONTENT_TYPE = 'application/octet-stream'

export interface LocalFileStorageOptions {
  readonly directory: string
}

function isMissing(error: unknown): boolean {
  return (error as { code?: unknown }).code === 'ENOENT'
}

export function createLocalFileStorage(options: LocalFileStorageOptions): FileStorage {
  const root = resolve(options.directory)

  function locate(key: string): { data: string; meta: string } {
    assertSafeKey(key)
    const segments = key.split('/')
    const data = join(root, ...segments)
    const meta = join(root, METADATA_DIRECTORY, `${key}.json`)
    if (!data.startsWith(root + sep) || !meta.startsWith(join(root, METADATA_DIRECTORY) + sep)) {
      throw new Error('Resolved storage path escaped the storage root')
    }
    return { data, meta }
  }

  async function writeAtomically(path: string, content: Uint8Array | Blob | string) {
    await mkdir(dirname(path), { recursive: true })
    const temporary = `${path}.${generateId()}.tmp`
    try {
      await Bun.write(temporary, content)
      await rename(temporary, path)
    } catch (error) {
      await rm(temporary, { force: true })
      throw error
    }
  }

  async function guard<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work()
    } catch (error) {
      if (error instanceof ServiceUnavailableError) throw error
      if ((error as Error).name === 'InvalidStorageKeyError') throw error
      throw new ServiceUnavailableError({ cause: error })
    }
  }

  async function readContentType(metaPath: string): Promise<string> {
    const file = Bun.file(metaPath)
    if (!(await file.exists())) return DEFAULT_CONTENT_TYPE
    try {
      const parsed = (await file.json()) as { contentType?: unknown }
      return typeof parsed.contentType === 'string' ? parsed.contentType : DEFAULT_CONTENT_TYPE
    } catch {
      return DEFAULT_CONTENT_TYPE
    }
  }

  async function head(key: string): Promise<StoredObject | undefined> {
    const { data, meta } = locate(key)
    try {
      const info = await stat(data)
      if (!info.isFile()) return undefined
      return { key, size: info.size, contentType: await readContentType(meta) }
    } catch (error) {
      if (isMissing(error)) return undefined
      throw error
    }
  }

  return {
    put: (input: PutObjectInput) =>
      guard(async () => {
        const { data, meta } = locate(input.key)
        const size = input.body instanceof Blob ? input.body.size : input.body.byteLength
        await writeAtomically(data, input.body)
        await writeAtomically(meta, JSON.stringify({ contentType: input.contentType, size }))
        return { key: input.key, size, contentType: input.contentType }
      }),

    head: (key) => guard(() => head(key)),

    exists: (key) => guard(async () => (await head(key)) !== undefined),

    readStart: (key, length) =>
      guard(async () => {
        const { data } = locate(key)
        const file = Bun.file(data)
        return (await file.exists()) ? file.slice(0, length).bytes() : undefined
      }),

    createUploadUrl: async (key) => {
      assertSafeKey(key)
      return undefined
    },

    read: (key) =>
      guard(async () => {
        const { data } = locate(key)
        const file = Bun.file(data)
        return (await file.exists()) ? file.bytes() : undefined
      }),

    delete: (key) =>
      guard(async () => {
        const { data, meta } = locate(key)
        await rm(data, { force: true })
        await rm(meta, { force: true })
      }),

    createDownloadUrl: async (key) => {
      assertSafeKey(key)
      return undefined
    },

    close: async () => {},
  }
}
