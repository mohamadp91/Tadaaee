import { describe, expect, it } from 'bun:test'

import { type FileStorage, generateStorageKey, InvalidStorageKeyError } from '@/common/storage'

export interface StorageUnderTest {
  readonly storage: FileStorage
  cleanup(): Promise<void>
}

const UNSAFE_KEYS = [
  ['parent traversal', '../escape.png'],
  ['embedded traversal', 'a/../b.png'],
  ['an absolute path', '/etc/passwd'],
  ['a doubled slash', 'a//b.png'],
  ['uppercase', 'Media/a.png'],
  ['a space', 'a b.png'],
  ['a backslash', 'a\\b.png'],
  ['a leading dot', '.hidden.png'],
  ['a hidden segment', 'a/.hidden.png'],
  ['the metadata folder', '.meta/a.json'],
  ['a trailing slash', 'media/'],
  ['an empty key', ''],
  ['a null byte', 'a\0b.png'],
  ['an over-long key', `${'a'.repeat(300)}.png`],
] as const

const BYTES = Uint8Array.from({ length: 256 }, (_unused, index) => index)

export function defineStorageContract(label: string, open: () => Promise<StorageUnderTest>) {
  describe(`${label}: storage contract`, () => {
    async function withStorage(run: (storage: FileStorage) => Promise<void>) {
      const { storage, cleanup } = await open()
      try {
        await run(storage)
      } finally {
        await storage.close()
        await cleanup()
      }
    }

    const newKey = (extension = 'bin') => generateStorageKey({ prefix: 'contract', extension })

    it('stores bytes and returns metadata', () =>
      withStorage(async (storage) => {
        const key = newKey('png')
        const stored = await storage.put({ key, body: BYTES, contentType: 'image/png' })

        expect(stored).toEqual({ key, size: 256, contentType: 'image/png' })
      }))

    it('reads back exactly the bytes that were stored, for every byte value', () =>
      withStorage(async (storage) => {
        const key = newKey()
        await storage.put({ key, body: BYTES, contentType: 'application/octet-stream' })

        expect(await storage.read(key)).toEqual(BYTES)
      }))

    it('reports size and media type through head, and existence through exists', () =>
      withStorage(async (storage) => {
        const key = newKey('png')
        await storage.put({ key, body: BYTES, contentType: 'image/png' })

        expect(await storage.head(key)).toEqual({ key, size: 256, contentType: 'image/png' })
        expect(await storage.exists(key)).toBe(true)
      }))

    it('accepts a Blob body', () =>
      withStorage(async (storage) => {
        const key = newKey('txt')
        await storage.put({
          key,
          body: new Blob(['سلام'], { type: 'text/plain' }),
          contentType: 'text/plain',
        })

        expect(new TextDecoder().decode(await storage.read(key))).toBe('سلام')
      }))

    it('replaces an object that is stored again under the same key', () =>
      withStorage(async (storage) => {
        const key = newKey()
        await storage.put({ key, body: BYTES, contentType: 'application/octet-stream' })
        await storage.put({
          key,
          body: new Uint8Array([1, 2, 3]),
          contentType: 'application/octet-stream',
        })

        expect(await storage.read(key)).toEqual(new Uint8Array([1, 2, 3]))
        expect((await storage.head(key))?.size).toBe(3)
      }))

    it('reports a missing object as undefined or false, never as an error', () =>
      withStorage(async (storage) => {
        const key = newKey()

        expect(await storage.head(key)).toBeUndefined()
        expect(await storage.read(key)).toBeUndefined()
        expect(await storage.exists(key)).toBe(false)
      }))

    it('deletes an object, and deleting a missing object succeeds', () =>
      withStorage(async (storage) => {
        const key = newKey()
        await storage.put({ key, body: BYTES, contentType: 'application/octet-stream' })

        await storage.delete(key)
        expect(await storage.exists(key)).toBe(false)
        await expect(storage.delete(key)).resolves.toBeUndefined()
      }))

    it('keeps objects with different keys independent', () =>
      withStorage(async (storage) => {
        const keys = Array.from({ length: 8 }, () => newKey())
        await Promise.all(
          keys.map((key, index) =>
            storage.put({
              key,
              body: new Uint8Array([index]),
              contentType: 'application/octet-stream',
            }),
          ),
        )

        for (const [index, key] of keys.entries()) {
          expect(await storage.read(key)).toEqual(new Uint8Array([index]))
        }
      }))

    describe('keys', () => {
      it.each(UNSAFE_KEYS)('rejects a key with %s in every operation', (_label, key) =>
        withStorage(async (storage) => {
          const body = new Uint8Array([1])
          const attempts = [
            () => storage.put({ key, body, contentType: 'application/octet-stream' }),
            () => storage.head(key),
            () => storage.exists(key),
            () => storage.read(key),
            () => storage.delete(key),
            () => storage.createDownloadUrl(key),
          ]

          for (const attempt of attempts) {
            await expect(attempt()).rejects.toBeInstanceOf(InvalidStorageKeyError)
          }
        }),
      )

      it('generates safe, unique, date-foldered keys that every adapter accepts', () =>
        withStorage(async (storage) => {
          const now = new Date('2026-03-09T12:00:00Z')
          const first = generateStorageKey({ prefix: 'media/original', extension: 'JPG', now })
          const second = generateStorageKey({ prefix: 'media/original', extension: 'jpg', now })

          expect(first).toMatch(/^media\/original\/2026\/03\/[0-9a-f-]{36}\.jpg$/)
          expect(first).not.toBe(second)
          await storage.put({ key: first, body: BYTES, contentType: 'image/jpeg' })
          expect(await storage.exists(first)).toBe(true)
        }))

      it.each([
        ['a traversal prefix', { prefix: '../x', extension: 'png' }],
        ['an absolute prefix', { prefix: '/x', extension: 'png' }],
        ['a prefix with uppercase', { prefix: 'Media', extension: 'png' }],
        ['an empty prefix', { prefix: '', extension: 'png' }],
        ['an extension with a dot', { prefix: 'media', extension: '.png' }],
        ['an extension with a slash', { prefix: 'media', extension: 'p/ng' }],
        ['an empty extension', { prefix: 'media', extension: '' }],
        ['an over-long extension', { prefix: 'media', extension: 'a'.repeat(11) }],
      ])('refuses to generate a key from %s', async (_label, options) => {
        expect(() => generateStorageKey(options)).toThrow(InvalidStorageKeyError)
      })
    })
  })
}
