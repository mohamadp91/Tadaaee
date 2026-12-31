import { and, eq, sql } from 'drizzle-orm'

import {
  type Database,
  keysetCondition,
  keysetOrder,
  runInTransaction,
  type Transaction,
} from '@/common/database'
import type { CursorKey } from '@/common/pagination'

import { comments, ratings } from './community.model'
import { content } from './editorial.model'

export type CommentStatus = 'pending' | 'approved' | 'rejected'

export function createCommunityRepository(db: Database) {
  return {
    transaction<T>(work: (tx: Transaction) => Promise<T>) {
      return runInTransaction(db, work)
    },
    async findPublishedId(slug: string) {
      const [row] = await db
        .select({ id: content.id })
        .from(content)
        .where(and(eq(content.slug, slug), eq(content.status, 'published')))
        .limit(1)
      return row?.id
    },
    async insertComment(values: { contentId: string; authorName: string; body: string }) {
      const [row] = await db
        .insert(comments)
        .values(values)
        .returning({ id: comments.id, status: comments.status })
      return row
    },
    listApproved(contentId: string, limit: number, cursor: CursorKey | undefined) {
      return db
        .select({
          id: comments.id,
          authorName: comments.authorName,
          body: comments.body,
          createdAt: comments.createdAt,
        })
        .from(comments)
        .where(
          and(
            eq(comments.contentId, contentId),
            eq(comments.status, 'approved'),
            keysetCondition(comments, 'desc', cursor),
          ),
        )
        .orderBy(...keysetOrder(comments, 'desc'))
        .limit(limit + 1)
    },
    listComments(status: CommentStatus, limit: number, cursor: CursorKey | undefined) {
      return db
        .select({
          id: comments.id,
          contentId: comments.contentId,
          contentTitle: content.title,
          contentSlug: content.slug,
          authorName: comments.authorName,
          body: comments.body,
          status: comments.status,
          createdAt: comments.createdAt,
        })
        .from(comments)
        .innerJoin(content, eq(content.id, comments.contentId))
        .where(and(eq(comments.status, status), keysetCondition(comments, 'desc', cursor)))
        .orderBy(...keysetOrder(comments, 'desc'))
        .limit(limit + 1)
    },
    async setCommentStatus(tx: Transaction, id: string, status: CommentStatus) {
      const [row] = await tx.update(comments).set({ status }).where(eq(comments.id, id)).returning()
      return row
    },

    async updateComment(
      tx: Transaction,
      id: string,
      changes: { status?: CommentStatus; authorName?: string; body?: string },
    ) {
      const [row] = await tx.update(comments).set(changes).where(eq(comments.id, id)).returning()
      return row
    },

    async contentExists(id: string) {
      const [row] = await db.select({ id: content.id }).from(content).where(eq(content.id, id))
      return row !== undefined
    },

    async insertApproved(
      tx: Transaction,
      values: { contentId: string; authorName: string; body: string },
    ) {
      const [row] = await tx
        .insert(comments)
        .values({ ...values, status: 'approved' })
        .returning()
      return row
    },
    async deleteComment(tx: Transaction, id: string) {
      const rows = await tx
        .delete(comments)
        .where(eq(comments.id, id))
        .returning({ id: comments.id })
      return rows.length > 0
    },
    async saveRating(contentId: string, voterHash: string, score: number) {
      await db
        .insert(ratings)
        .values({ contentId, voterHash, score })
        .onConflictDoUpdate({
          target: [ratings.contentId, ratings.voterHash],
          set: { score, updatedAt: new Date() },
        })
    },
    async ratingSummary(contentId: string, voterHash: string | undefined) {
      const [totals] = await db
        .select({
          average: sql<number>`coalesce(avg(${ratings.score}), 0)`.mapWith(Number),
          count: sql<number>`count(*)`.mapWith(Number),
        })
        .from(ratings)
        .where(eq(ratings.contentId, contentId))
      const [own] = voterHash
        ? await db
            .select({ score: ratings.score })
            .from(ratings)
            .where(and(eq(ratings.contentId, contentId), eq(ratings.voterHash, voterHash)))
        : []
      return { average: totals?.average ?? 0, count: totals?.count ?? 0, mine: own?.score ?? null }
    },
    listRatings(limit: number, cursor: CursorKey | undefined) {
      return db
        .select({
          id: ratings.id,
          contentId: ratings.contentId,
          score: ratings.score,
          createdAt: ratings.createdAt,
        })
        .from(ratings)
        .where(keysetCondition(ratings, 'desc', cursor))
        .orderBy(...keysetOrder(ratings, 'desc'))
        .limit(limit + 1)
    },
    async deleteRating(tx: Transaction, id: string) {
      const rows = await tx.delete(ratings).where(eq(ratings.id, id)).returning({ id: ratings.id })
      return rows.length > 0
    },
  }
}

export type CommunityRepository = ReturnType<typeof createCommunityRepository>
