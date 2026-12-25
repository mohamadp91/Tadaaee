import { ConflictError, NotFoundError, UnsupportedMediaTypeError } from '@/common/errors'
import type { Principal } from '@/common/http'
import { decodeCursor, encodeCursor, toPage } from '@/common/pagination'
import { can } from '@/common/security'
import { type FileStorage, generateStorageKey } from '@/common/storage'

import type { MediaRepository } from '../infrastructure/media.repository'
import { stripMetadata } from '../domain/strip-metadata'

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((value, index) => bytes[offset + index] === value)

/** The file's own signature decides its type, never the client's header. */
function detect(bytes: Uint8Array) {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return { contentType: 'image/jpeg', extension: 'jpg' as const }
  }
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { contentType: 'image/png', extension: 'png' as const }
  }
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return { contentType: 'image/webp', extension: 'webp' as const }
  }
  return undefined
}

export function createMediaService(repository: MediaRepository, storage: FileStorage) {
  async function owned(actor: Principal, id: string) {
    const item = await repository.find(id)
    if (!item || (item.createdBy !== actor.userId && !can(actor.role, 'content.update.any'))) {
      throw new NotFoundError()
    }
    return item
  }

  async function file(item: { storageKey: string; contentType: string }) {
    const bytes = await storage.read(item.storageKey)
    if (!bytes) throw new NotFoundError()
    return { bytes, contentType: item.contentType }
  }

  return {
    async upload(actor: Principal, bytes: Uint8Array) {
      const type = detect(bytes)
      if (!type) throw new UnsupportedMediaTypeError()

      const clean = stripMetadata(bytes, type.extension)
      const key = generateStorageKey({ prefix: 'media', extension: type.extension })
      await storage.put({ key, body: clean, contentType: type.contentType })
      try {
        return await repository.insert({
          storageKey: key,
          contentType: type.contentType,
          size: clean.byteLength,
          createdBy: actor.userId,
        })
      } catch (error) {
        await storage.delete(key)
        throw error
      }
    },

    async list(actor: Principal, limit: number, cursor?: string) {
      const createdBy = can(actor.role, 'content.update.any') ? undefined : actor.userId
      const after = cursor ? decodeCursor(cursor) : undefined
      return toPage(await repository.list(createdBy, limit, after), limit, encodeCursor)
    },

    async setAlt(actor: Principal, id: string, alt: string) {
      await owned(actor, id)
      return repository.setAlt(id, alt)
    },

    async remove(actor: Principal, id: string) {
      const item = await owned(actor, id)
      if (await repository.isUsed(id, false)) throw new ConflictError({ code: 'MEDIA_IN_USE' })
      await repository.remove(id)
      await storage.delete(item.storageKey)
    },

    preview: async (actor: Principal, id: string) => file(await owned(actor, id)),

    /** Public only while published content uses it. */
    async publicFile(id: string) {
      const item = await repository.find(id)
      if (!item || !(await repository.isUsed(id, true))) throw new NotFoundError()
      return file(item)
    },
  }
}

export type MediaService = ReturnType<typeof createMediaService>
