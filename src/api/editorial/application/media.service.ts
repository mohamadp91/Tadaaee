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

const LARGE = {
  audio: { contentType: 'audio/mpeg', extension: 'mp3', maxBytes: 30 * 1024 * 1024 },
  video: { contentType: 'video/mp4', extension: 'mp4', maxBytes: 200 * 1024 * 1024 },
  pdf: { contentType: 'application/pdf', extension: 'pdf', maxBytes: 20 * 1024 * 1024 },
}
export type LargeKind = keyof typeof LARGE

const ascii = (bytes: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...bytes.subarray(from, to))

const SIGNATURES: Record<string, (head: Uint8Array) => boolean> = {
  'audio/mpeg': (h) => ascii(h, 0, 3) === 'ID3' || (h[0] === 0xff && ((h[1] ?? 0) & 0xe0) === 0xe0),
  'video/mp4': (h) => ascii(h, 4, 8) === 'ftyp',
  'application/pdf': (h) => ascii(h, 0, 5) === '%PDF-',
}

export function createMediaService(
  repository: MediaRepository,
  storage: FileStorage,
  isSiteMedia?: (id: string) => Promise<boolean>,
) {
  async function owned(actor: Principal, id: string) {
    const item = await repository.find(id)
    if (!item || (item.createdBy !== actor.userId && !can(actor.role, 'content.update.any'))) {
      throw new NotFoundError()
    }
    return item
  }

  async function file(item: { storageKey: string; contentType: string; status: string }) {
    if (item.status !== 'ready') throw new NotFoundError()
    // Large files are served by the storage provider, which handles seeking.
    if (!item.contentType.startsWith('image/')) {
      const url = await storage.createDownloadUrl(item.storageKey)
      if (url) return { url }
    }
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
      const isUsed =
        (await repository.isUsed(id, false)) || (await (isSiteMedia ?? (async () => false))(id))
      if (isUsed) throw new ConflictError({ code: 'MEDIA_IN_USE' })
      await repository.remove(id)
      await storage.delete(item.storageKey)
    },

    preview: async (actor: Principal, id: string) => file(await owned(actor, id)),

    /** Public only while published content or the site uses it. */
    async publicFile(id: string) {
      const item = await repository.find(id)
      const isUsed =
        (await repository.isUsed(id, true)) || (await (isSiteMedia ?? (async () => false))(id))
      if (!item || !isUsed) throw new NotFoundError()
      return file(item)
    },

    async startUpload(actor: Principal, kind: LargeKind, size: number) {
      const type = LARGE[kind]
      if (size > type.maxBytes) throw new ConflictError({ code: 'MEDIA_TOO_LARGE' })

      const key = generateStorageKey({ prefix: 'media', extension: type.extension })
      const uploadUrl = await storage.createUploadUrl(key, type.contentType)
      if (!uploadUrl) throw new ConflictError({ code: 'DIRECT_UPLOAD_UNAVAILABLE' })

      const item = await repository.insert({
        storageKey: key,
        contentType: type.contentType,
        size,
        status: 'pending',
        createdBy: actor.userId,
      })
      return { id: item.id, uploadUrl, headers: { 'Content-Type': type.contentType } }
    },

    async completeUpload(actor: Principal, id: string) {
      const item = await owned(actor, id)
      if (item.status === 'ready') return { id, size: item.size }

      const stored = await storage.head(item.storageKey)
      if (!stored) throw new ConflictError({ code: 'UPLOAD_MISSING' })

      const type = Object.values(LARGE).find((entry) => entry.contentType === item.contentType)
      const head = await storage.readStart(item.storageKey, 16)
      const valid =
        type && head && stored.size <= type.maxBytes && SIGNATURES[item.contentType]?.(head)
      if (!valid) {
        await storage.delete(item.storageKey)
        await repository.remove(id)
        throw new UnsupportedMediaTypeError()
      }

      await repository.update(id, { status: 'ready', size: stored.size })
      return { id, size: stored.size }
    },

    async setDetails(
      actor: Principal,
      id: string,
      details: {
        alt?: string
        caption?: string | null
        credit?: string | null
        durationSec?: number | null
        pages?: number | null
        posterId?: string | null
        transcript?: string | null
      },
    ) {
      await owned(actor, id)
      if (details.posterId) {
        const [poster] = await repository.findMany([details.posterId])
        if (!poster?.contentType.startsWith('image/')) {
          throw new NotFoundError({ code: 'MEDIA_NOT_FOUND' })
        }
      }
      return repository.update(id, details)
    },
  }
}

export type MediaService = ReturnType<typeof createMediaService>
