import type { AuditRecorder } from '@/common/audit'
import type { Transaction } from '@/common/database'
import { NotFoundError } from '@/common/errors'
import type { Principal } from '@/common/http'
import { decodeCursor, encodeCursor, toPage } from '@/common/pagination'
import { hashToken } from '@/common/security'

import type { CommentStatus, CommunityRepository } from '../infrastructure/community.repository'

const after = (cursor?: string) => (cursor ? decodeCursor(cursor) : undefined)

export function createCommunityService(repository: CommunityRepository, audit: AuditRecorder) {
  async function publishedId(slug: string) {
    const id = await repository.findPublishedId(slug)
    if (!id) throw new NotFoundError()
    return id
  }

  function moderate<T>(
    actor: Principal,
    action: string,
    targetType: 'comment' | 'rating',
    targetId: string,
    requestId: string,
    change: (tx: Transaction) => Promise<T | undefined | false>,
  ) {
    return repository.transaction(async (tx) => {
      const result = await change(tx)
      if (!result) throw new NotFoundError()
      await audit.record({ actorId: actor.userId, action, targetType, targetId, requestId }, tx)
      return result
    })
  }

  return {
    async addComment(slug: string, input: { authorName: string; body: string }) {
      return repository.insertComment({ ...input, contentId: await publishedId(slug) })
    },
    async approvedComments(slug: string, limit: number, cursor?: string) {
      return toPage(
        await repository.listApproved(await publishedId(slug), limit, after(cursor)),
        limit,
        encodeCursor,
      )
    },
    async rating(slug: string, voter: string | undefined) {
      const id = await publishedId(slug)
      return repository.ratingSummary(id, voter ? hashToken(voter) : undefined)
    },
    async rate(slug: string, voter: string, score: number) {
      const id = await publishedId(slug)
      await repository.saveRating(id, hashToken(voter), score)
      return repository.ratingSummary(id, hashToken(voter))
    },
    async comments(status: CommentStatus, limit: number, cursor?: string) {
      return toPage(
        await repository.listComments(status, limit, after(cursor)),
        limit,
        encodeCursor,
      )
    },
    async ratings(limit: number, cursor?: string) {
      return toPage(await repository.listRatings(limit, after(cursor)), limit, encodeCursor)
    },
    update(
      actor: Principal,
      id: string,
      changes: { status?: CommentStatus; authorName?: string; body?: string },
      requestId: string,
    ) {
      return moderate(actor, 'comment.updated', 'comment', id, requestId, (tx) =>
        repository.updateComment(tx, id, changes),
      )
    },

    async createByAdmin(
      actor: Principal,
      input: { contentId: string; authorName: string; body: string },
      requestId: string,
    ) {
      if (!(await repository.contentExists(input.contentId))) throw new NotFoundError()
      return repository.transaction(async (tx) => {
        const comment = await repository.insertApproved(tx, input)
        if (!comment) throw new Error('Insert returned no row')
        await audit.record(
          {
            actorId: actor.userId,
            action: 'comment.created',
            targetType: 'comment',
            targetId: comment.id,
            requestId,
          },
          tx,
        )
        return comment
      })
    },

    setStatus(actor: Principal, id: string, status: CommentStatus, requestId: string) {
      return moderate(actor, `comment.${status}`, 'comment', id, requestId, (tx) =>
        repository.setCommentStatus(tx, id, status),
      )
    },
    removeComment(actor: Principal, id: string, requestId: string) {
      return moderate(actor, 'comment.deleted', 'comment', id, requestId, (tx) =>
        repository.deleteComment(tx, id),
      )
    },
    removeRating(actor: Principal, id: string, requestId: string) {
      return moderate(actor, 'rating.deleted', 'rating', id, requestId, (tx) =>
        repository.deleteRating(tx, id),
      )
    },
  }
}

export type CommunityService = ReturnType<typeof createCommunityService>
