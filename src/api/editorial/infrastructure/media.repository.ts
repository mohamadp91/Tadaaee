import { and, eq, inArray, or, sql } from 'drizzle-orm'

import { type Database, keysetCondition, keysetOrder } from '@/common/database'
import type { CursorKey } from '@/common/pagination'

import { authors, content, media } from './editorial.model'

export function createMediaRepository(db: Database) {
  return {
    async insert(values: typeof media.$inferInsert) {
      const [row] = await db.insert(media).values(values).returning()
      if (!row) throw new Error('Insert returned no row')
      return row
    },
    async find(id: string) {
      const [row] = await db.select().from(media).where(eq(media.id, id)).limit(1)
      return row
    },
    async countExisting(ids: string[]) {
      if (ids.length === 0) return 0
      const rows = await db.select({ id: media.id }).from(media).where(inArray(media.id, ids))
      return rows.length
    },

    async findMany(ids: string[]) {
      if (ids.length === 0) return []
      return db
        .select()
        .from(media)
        .where(and(inArray(media.id, ids), eq(media.status, 'ready')))
    },

    list(createdBy: string | undefined, limit: number, cursor: CursorKey | undefined) {
      return db
        .select()
        .from(media)
        .where(
          and(
            createdBy ? eq(media.createdBy, createdBy) : undefined,
            keysetCondition(media, 'desc', cursor),
          ),
        )
        .orderBy(...keysetOrder(media, 'desc'))
        .limit(limit + 1)
    },
    async isUsed(id: string, onlyPublished: boolean) {
      const [portrait] = await db
        .select({ id: authors.id })
        .from(authors)
        .where(eq(authors.portraitMediaId, id))
        .limit(1)
      if (portrait) return true
      const inBody = JSON.stringify({ blocks: [{ type: 'image', mediaId: id }] })
      const [row] = await db
        .select({ id: content.id })
        .from(content)
        .where(
          and(
            or(eq(content.coverMediaId, id), sql`${content.body} @> ${inBody}::jsonb`),
            onlyPublished ? eq(content.status, 'published') : undefined,
          ),
        )
        .limit(1)
      return row !== undefined
    },
    async setAlt(id: string, alt: string) {
      const [row] = await db.update(media).set({ alt }).where(eq(media.id, id)).returning()
      return row
    },
    async update(id: string, values: Partial<typeof media.$inferInsert>) {
      const [row] = await db.update(media).set(values).where(eq(media.id, id)).returning()
      return row
    },
    async remove(id: string) {
      await db.delete(media).where(eq(media.id, id))
    },
  }
}

export type MediaRepository = ReturnType<typeof createMediaRepository>
