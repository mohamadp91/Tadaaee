import { and, eq, inArray } from 'drizzle-orm'

import { type Database, runInTransaction } from '@/common/database'

import { contentTerms, terms } from './editorial.model'

type Kind = 'category' | 'tag'

export function createTermRepository(db: Database) {
  return {
    list: (kind: Kind) =>
      db
        .select({ id: terms.id, slug: terms.slug, name: terms.name })
        .from(terms)
        .where(eq(terms.kind, kind))
        .orderBy(terms.name),
    async insert(values: { kind: Kind; slug: string; name: string }) {
      const [row] = await db.insert(terms).values(values).returning()
      return row
    },
    async update(kind: Kind, id: string, values: { slug?: string; name?: string }) {
      const [row] = await db
        .update(terms)
        .set(values)
        .where(and(eq(terms.id, id), eq(terms.kind, kind)))
        .returning()
      return row
    },
    async remove(kind: Kind, id: string) {
      await db.delete(terms).where(and(eq(terms.id, id), eq(terms.kind, kind)))
    },
    async countExisting(ids: string[]) {
      if (ids.length === 0) return 0
      const rows = await db.select({ id: terms.id }).from(terms).where(inArray(terms.id, ids))
      return rows.length
    },
    assign(contentId: string, termIds: string[]) {
      return runInTransaction(db, async (tx) => {
        await tx.delete(contentTerms).where(eq(contentTerms.contentId, contentId))
        if (termIds.length > 0) {
          await tx.insert(contentTerms).values(termIds.map((termId) => ({ contentId, termId })))
        }
      })
    },
  }
}

export type TermRepository = ReturnType<typeof createTermRepository>
