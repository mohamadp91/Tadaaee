import { and, desc, eq, ilike, inArray, isNotNull, ne, or, sql } from 'drizzle-orm'

import {
  type Database,
  keysetCondition,
  keysetOrder,
  runInTransaction,
  type Transaction,
} from '@/common/database'
import type { CursorKey } from '@/common/pagination'

import type { PostType } from '../domain/post-type'

import { ratings } from './community.model'
import { authors, content, contentTerms, media, terms } from './editorial.model'

type ContentInsert = typeof content.$inferInsert
type AuthorInsert = typeof authors.$inferInsert

const publicFields = {
  id: content.id,
  type: content.type,
  postType: content.postType,
  slug: content.slug,
  title: content.title,
  summary: content.summary,
  coverMediaId: content.coverMediaId,
  publishedAt: content.publishedAt,
  contentAuthor: content.textAuthor,
  authorName: authors.name,
  authorSlug: authors.slug,
}

const publicAuthor = {
  id: authors.id,
  slug: authors.slug,
  name: authors.name,
  bio: authors.bio,
  portraitMediaId: authors.portraitMediaId,
  teamTitle: authors.teamTitle,
}

export function createEditorialRepository(db: Database) {
  const hasTerm = (kind: 'category' | 'tag', slug: string) =>
    inArray(
      content.id,
      db
        .select({ id: contentTerms.contentId })
        .from(contentTerms)
        .innerJoin(terms, eq(terms.id, contentTerms.termId))
        .where(and(eq(terms.kind, kind), eq(terms.slug, slug))),
    )

  const publishedWhere = (
    authorId: string | undefined,
    filter: { postType?: PostType; category?: string; tag?: string; search?: string[] },
  ) =>
    and(
      eq(content.status, 'published'),
      authorId ? eq(content.authorId, authorId) : undefined,
      filter.postType ? eq(content.postType, filter.postType) : undefined,
      filter.category ? hasTerm('category', filter.category) : undefined,
      filter.tag ? hasTerm('tag', filter.tag) : undefined,
      ...(filter.search ?? []).map((token) =>
        ilike(content.searchText, `%${token.replace(/[\\%_]/g, '\\$&')}%`),
      ),
    )

  return {
    transaction<T>(work: (tx: Transaction) => Promise<T>) {
      return runInTransaction(db, work)
    },

    async findAuthor(id: string) {
      const [row] = await db.select().from(authors).where(eq(authors.id, id)).limit(1)
      return row
    },

    async findPublicAuthor(slug: string) {
      const [row] = await db.select(publicAuthor).from(authors).where(eq(authors.slug, slug))
      return row
    },

    listAuthors(limit: number, cursor: CursorKey | undefined) {
      return db
        .select()
        .from(authors)
        .where(keysetCondition(authors, 'desc', cursor))
        .orderBy(...keysetOrder(authors, 'desc'))
        .limit(limit + 1)
    },

    async insertAuthor(values: AuthorInsert) {
      const [row] = await db.insert(authors).values(values).returning()
      return row
    },

    async updateAuthor(id: string, values: Partial<AuthorInsert>) {
      const [row] = await db.update(authors).set(values).where(eq(authors.id, id)).returning()
      return row
    },

    listTeam: () =>
      db
        .select(publicAuthor)
        .from(authors)
        .where(isNotNull(authors.teamTitle))
        .orderBy(authors.teamOrder, authors.name),

    async findTermIds(contentId: string) {
      const rows = await db
        .select({ termId: contentTerms.termId })
        .from(contentTerms)
        .where(eq(contentTerms.contentId, contentId))
      return rows.map((row) => row.termId)
    },

    async findTermsFor(contentIds: string[]) {
      if (contentIds.length === 0) return []
      return db
        .select({
          contentId: contentTerms.contentId,
          id: terms.id,
          kind: terms.kind,
          slug: terms.slug,
          name: terms.name,
        })
        .from(contentTerms)
        .innerJoin(terms, eq(terms.id, contentTerms.termId))
        .where(inArray(contentTerms.contentId, contentIds))
        .orderBy(terms.name)
    },

    async findContent(id: string) {
      const [row] = await db.select().from(content).where(eq(content.id, id)).limit(1)
      return row
    },

    async findBodies(ids: string[]) {
      if (ids.length === 0) return []
      return db
        .select({ id: content.id, body: content.body })
        .from(content)
        .where(and(inArray(content.id, ids), eq(content.status, 'published')))
    },

    listContent(
      filter: {
        createdBy?: string
        status?: 'draft' | 'published' | 'archived'
        postType?: PostType
      },
      limit: number,
      cursor: CursorKey | undefined,
    ) {
      return db
        .select({
          id: content.id,
          type: content.type,
          postType: content.postType,
          status: content.status,
          slug: content.slug,
          title: content.title,
          version: content.version,
          createdAt: content.createdAt,
          updatedAt: content.updatedAt,
        })
        .from(content)
        .where(
          and(
            filter.createdBy ? eq(content.createdBy, filter.createdBy) : undefined,
            filter.status ? eq(content.status, filter.status) : undefined,
            filter.postType ? eq(content.postType, filter.postType) : undefined,
            keysetCondition(content, 'desc', cursor),
          ),
        )
        .orderBy(...keysetOrder(content, 'desc'))
        .limit(limit + 1)
    },

    async insertContent(tx: Transaction, values: ContentInsert) {
      const [row] = await tx.insert(content).values(values).returning()
      if (!row) throw new Error('Insert returned no row')
      return row
    },

    async changeContent(
      tx: Transaction,
      id: string,
      version: number,
      values: Partial<ContentInsert>,
    ) {
      const [row] = await tx
        .update(content)
        .set({ ...values, version: sql`${content.version} + 1` })
        .where(and(eq(content.id, id), eq(content.version, version)))
        .returning()
      return row
    },

    async deleteContent(tx: Transaction, id: string) {
      const rows = await tx
        .delete(content)
        .where(and(eq(content.id, id), ne(content.status, 'published')))
        .returning({ id: content.id })
      return rows.length > 0
    },

    listPublished(
      limit: number,
      cursor: CursorKey | undefined,
      authorId?: string,
      filter: { category?: string; tag?: string; search?: string[]; postType?: PostType } = {},
    ) {
      const order = { createdAt: content.publishedAt, id: content.id }
      return db
        .select(publicFields)
        .from(content)
        .innerJoin(authors, eq(authors.id, content.authorId))
        .where(and(publishedWhere(authorId, filter), keysetCondition(order, 'desc', cursor)))
        .orderBy(...keysetOrder(order, 'desc'))
        .limit(limit + 1)
    },

    listPopular(limit: number, postType?: PostType) {
      const rank = sql`(sum(${ratings.score}) + 15.0) / (count(*) + 5)`
      return db
        .select(publicFields)
        .from(content)
        .innerJoin(authors, eq(authors.id, content.authorId))
        .innerJoin(ratings, eq(ratings.contentId, content.id))
        .where(
          and(
            eq(content.status, 'published'),
            postType ? eq(content.postType, postType) : undefined,
          ),
        )
        .groupBy(content.id, authors.id)
        .orderBy(desc(rank), desc(content.publishedAt), desc(content.id))
        .limit(limit)
    },

    countPublishedByPostType() {
      return db
        .select({ postType: content.postType, count: sql<number>`count(*)`.mapWith(Number) })
        .from(content)
        .where(eq(content.status, 'published'))
        .groupBy(content.postType)
    },

    countByPostType(search: string[]) {
      return db
        .select({ postType: content.postType, count: sql<number>`count(*)`.mapWith(Number) })
        .from(content)
        .where(publishedWhere(undefined, { search }))
        .groupBy(content.postType)
    },

    countByStatus(createdBy: string | undefined) {
      return db
        .select({ status: content.status, count: sql<number>`count(*)`.mapWith(Number) })
        .from(content)
        .where(createdBy ? eq(content.createdBy, createdBy) : undefined)
        .groupBy(content.status)
    },

    async findRatingsFor(ids: string[]) {
      if (ids.length === 0) return []
      return db
        .select({
          contentId: ratings.contentId,
          average: sql<number>`avg(${ratings.score})`.mapWith(Number),
          count: sql<number>`count(*)`.mapWith(Number),
        })
        .from(ratings)
        .where(inArray(ratings.contentId, ids))
        .groupBy(ratings.contentId)
    },

    async findPublished(slug: string) {
      const [row] = await db
        .select({ ...publicFields, body: content.body })
        .from(content)
        .innerJoin(authors, eq(authors.id, content.authorId))
        .where(and(eq(content.slug, slug), eq(content.status, 'published')))
        .limit(1)
      return row
    },

    async isUsed(id: string, onlyPublished: boolean) {
      const usedDirectly = async (mediaId: string) => {
        const [portrait] = await db
          .select({ id: authors.id })
          .from(authors)
          .where(eq(authors.portraitMediaId, mediaId))
          .limit(1)
        if (portrait) return true

        const inBody = JSON.stringify({ blocks: [{ type: 'image', mediaId }] })
        const [row] = await db
          .select({ id: content.id })
          .from(content)
          .where(
            and(
              or(eq(content.coverMediaId, mediaId), sql`${content.body} @> ${inBody}::jsonb`),
              onlyPublished ? eq(content.status, 'published') : undefined,
            ),
          )
          .limit(1)
        return row !== undefined
      }

      if (await usedDirectly(id)) return true
      // A poster is in use when its video is.
      const videos = await db.select({ id: media.id }).from(media).where(eq(media.posterId, id))
      for (const video of videos) if (await usedDirectly(video.id)) return true
      return false
    },
  }
}

export type EditorialRepository = ReturnType<typeof createEditorialRepository>
