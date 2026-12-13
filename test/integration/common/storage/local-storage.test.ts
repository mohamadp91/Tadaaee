import { afterEach, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createLocalFileStorage, generateStorageKey } from '@/common/storage'
import { ServiceUnavailableError } from '@/common/errors'

import { defineStorageContract } from './storage-contract'

const folders: string[] = []
const scratch = () => {
  const folder = mkdtempSync(join(tmpdir(), 'tadaee-storage-'))
  folders.push(folder)
  return folder
}

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

function listFiles(directory: string, prefix = ''): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? listFiles(join(directory, entry.name), `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`],
  )
}

defineStorageContract('local disk', async () => {
  const directory = scratch()
  return {
    storage: createLocalFileStorage({ directory: join(directory, 'files') }),
    cleanup: async () => {},
  }
})

describe('local disk specifics', () => {
  const bytes = new Uint8Array([1, 2, 3])

  it('never writes outside its root, whatever the key', async () => {
    const outer = scratch()
    const root = join(outer, 'root')
    mkdirSync(root)
    const storage = createLocalFileStorage({ directory: root })

    for (const key of ['../escape.png', 'a/../../escape.png', '/tmp/escape.png', '....//x.png']) {
      await expect(storage.put({ key, body: bytes, contentType: 'image/png' })).rejects.toThrow()
    }

    expect(readdirSync(outer)).toEqual(['root'])
    expect(readdirSync(root)).toEqual([])
  })

  it('keeps content types in a separate metadata tree that keys cannot address', async () => {
    const root = scratch()
    const storage = createLocalFileStorage({ directory: root })
    const key = generateStorageKey({ prefix: 'media', extension: 'png' })
    await storage.put({ key, body: bytes, contentType: 'image/png' })

    const files = listFiles(root)
    expect(files).toContain(key)
    expect(files).toContain(`.meta/${key}.json`)
    await expect(storage.read(`.meta/${key}.json`)).rejects.toThrow()
  })

  it('leaves no temporary files behind after writes', async () => {
    const root = scratch()
    const storage = createLocalFileStorage({ directory: root })
    for (let i = 0; i < 5; i++) {
      await storage.put({
        key: generateStorageKey({ prefix: 'media', extension: 'bin' }),
        body: bytes,
        contentType: 'application/octet-stream',
      })
    }

    expect(listFiles(root).filter((file) => file.endsWith('.tmp'))).toEqual([])
  })

  it('falls back to a generic content type when the metadata is missing or damaged', async () => {
    const root = scratch()
    const storage = createLocalFileStorage({ directory: root })
    const key = generateStorageKey({ prefix: 'media', extension: 'bin' })
    await storage.put({ key, body: bytes, contentType: 'image/png' })

    writeFileSync(join(root, '.meta', `${key}.json`), '{ damaged')
    expect((await storage.head(key))?.contentType).toBe('application/octet-stream')

    rmSync(join(root, '.meta'), { recursive: true })
    expect((await storage.head(key))?.contentType).toBe('application/octet-stream')
  })

  it('has no direct download URL, because the API serves local files', async () => {
    const storage = createLocalFileStorage({ directory: scratch() })
    const key = generateStorageKey({ prefix: 'media', extension: 'png' })

    expect(await storage.createDownloadUrl(key)).toBeUndefined()
  })

  it('reports a disk failure as ServiceUnavailableError, not a raw filesystem error', async () => {
    const root = scratch()
    writeFileSync(join(root, 'blocker'), 'a file where a directory is needed')
    const storage = createLocalFileStorage({ directory: join(root, 'blocker', 'files') })

    await expect(
      storage.put({
        key: generateStorageKey({ prefix: 'media', extension: 'png' }),
        body: bytes,
        contentType: 'image/png',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableError)
  })
})
