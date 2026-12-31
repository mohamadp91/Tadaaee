import type { AuditRecorder } from '@/common/audit'
import type { Transaction } from '@/common/database'
import { ConflictError, ForbiddenError, NotFoundError } from '@/common/errors'
import type { Principal } from '@/common/http'
import { decodeCursor, encodeCursor, toPage } from '@/common/pagination'
import { can } from '@/common/security'

import { buildSearchText, buildSnippet, searchTokens } from '../domain/search-text'
import { matchesBody, POST_TYPES, type PostType } from '../domain/post-type'
import { type Body, hasText, mediaRefsOf } from '../domain/body'
import type { MediaRepository } from '../infrastructure/media.repository'
import type { EditorialRepository } from '../infrastructure/editorial.repository'
import type { TermRepository } from '../infrastructure/term.repository'

type Status = 'draft' | 'published' | 'archived'
export type Action = 'publish' | 'unpublish' | 'archive'

const TRANSITIONS: Record<Action, { from: readonly Status[]; to: Status }> = {
  publish: { from: ['draft'], to: 'published' },
  unpublish: { from: ['published', 'archived'], to: 'draft' },
  archive: { from: ['draft', 'published'], to: 'archived' },
}

export interface Draft {
  slug: string
  title: string
  summary?: string | null
  body: Body
  postType: PostType
  authorId: string
  coverMediaId?: string | null
  textAuthor?: string | null
  seoTitle?: string | null
  seoDescription?: string | null
  media?: Array<{
    alt?: string
    caption?: string
    credit?: string
    durationSec?: number
    pages?: number
  }>
}

const stale = () => new ConflictError({ code: 'CONTENT_VERSION_CONFLICT' })

function assertPostType(postType: PostType, bodyType: Body['type']) {
  if (!matchesBody(postType, bodyType)) {
    throw new ConflictError({ code: 'POST_TYPE_BODY_MISMATCH' })
  }
}
const after = (cursor?: string) => (cursor ? decodeCursor(cursor) : undefined)

export function createEditorialService(
  repository: EditorialRepository,
  audit: AuditRecorder,
  media: MediaRepository,
  terms: TermRepository,
) {
  async function owned(actor: Principal, id: string) {
    const item = await repository.findContent(id)
    if (!item || (item.createdBy !== actor.userId && !can(actor.role, 'content.update.any'))) {
      throw new NotFoundError()
    }
    return item
  }

  async function checkAuthor(actor: Principal, authorId: string) {
    const author = await repository.findAuthor(authorId)
    if (!author) throw new NotFoundError({ code: 'AUTHOR_NOT_FOUND' })
    if (author.userId !== actor.userId && !can(actor.role, 'content.publish.any')) {
      throw new ForbiddenError()
    }
  }

  const MIME = { image: 'image/', audio: 'audio/', video: 'video/', pdf: 'application/pdf' }

  async function checkMedia(draft: Partial<Draft>) {
    const refs: { id: string; kind: keyof typeof MIME }[] = draft.body
      ? mediaRefsOf(draft.body)
      : []
    if (draft.coverMediaId) refs.push({ id: draft.coverMediaId, kind: 'image' })
    const found = await media.findMany(refs.map((ref) => ref.id))
    const fits = refs.every((ref) =>
      found.find((item) => item.id === ref.id)?.contentType.startsWith(MIME[ref.kind]),
    )
    if (!fits) throw new NotFoundError({ code: 'MEDIA_NOT_FOUND' })
  }

  async function withTerms<T extends { id: string }>(items: readonly T[]) {
    const [termRows, ratingRows] = await Promise.all([
      repository.findTermsFor(items.map((item) => item.id)),
      repository.findRatingsFor(items.map((item) => item.id)),
    ])
    return items.map((item) => {
      const rating = ratingRows.find((row) => row.contentId === item.id)
      return {
        ...item,
        ratingAverage: rating?.average ?? null,
        ratingCount: rating?.count ?? 0,
        terms: termRows
          .filter((row) => row.contentId === item.id)
          .map(({ contentId, ...term }) => term),
      }
    })
  }

  const record = (
    tx: Transaction,
    actor: Principal,
    action: string,
    targetId: string,
    requestId: string,
  ) =>
    audit.record({ actorId: actor.userId, action, targetType: 'content', targetId, requestId }, tx)

  return {
    async list(
      actor: Principal,
      query: {
        limit: number
        cursor?: string
        status?: Status
        postType?: PostType
      },
    ) {
      const createdBy = can(actor.role, 'content.update.any') ? undefined : actor.userId
      const rows = await repository.listContent(
        { createdBy, status: query.status, postType: query.postType },
        query.limit,
        after(query.cursor),
      )
      return toPage(rows, query.limit, encodeCursor)
    },

    async get(actor: Principal, id: string) {
      const item = await owned(actor, id)
      return { ...item, termIds: await repository.findTermIds(id) }
    },

    async create(actor: Principal, draft: Draft, requestId: string) {
      await checkAuthor(actor, draft.authorId)
      assertPostType(draft.postType, draft.body.type)
      await checkMedia(draft)
      return repository.transaction(async (tx) => {
        const item = await repository.insertContent(tx, {
          ...draft,
          type: draft.body.type,
          searchText: buildSearchText(draft),
          createdBy: actor.userId,
        })
        await record(tx, actor, 'content.created', item.id, requestId)
        return item
      })
    },

    async update(
      actor: Principal,
      id: string,
      version: number,
      changes: Partial<Draft>,
      requestId: string,
    ) {
      const item = await owned(actor, id)
      assertPostType(changes.postType ?? item.postType, item.type)
      if (changes.authorId) await checkAuthor(actor, changes.authorId)
      await checkMedia(changes)
      if (changes.body && changes.body.type !== item.type) {
        throw new ConflictError({ code: 'CONTENT_TYPE_FIXED' })
      }
      if (changes.body && item.status === 'published' && !hasText(changes.body)) {
        throw new ConflictError({ code: 'CONTENT_EMPTY' })
      }

      return repository.transaction(async (tx) => {
        const updated = await repository.changeContent(tx, id, version, {
          ...changes,
          searchText: buildSearchText({
            title: changes.title ?? item.title,
            summary: changes.summary === undefined ? item.summary : changes.summary,
            body: changes.body ?? item.body,
          }),
        })
        if (!updated) throw stale()
        await record(tx, actor, 'content.updated', id, requestId)
        return updated
      })
    },

    async transition(actor: Principal, id: string, action: Action, requestId: string) {
      const item = await owned(actor, id)
      const { from, to } = TRANSITIONS[action]
      if (!from.includes(item.status)) {
        throw new ConflictError({ code: 'INVALID_STATUS_TRANSITION' })
      }
      if (action === 'publish') {
        await checkAuthor(actor, item.authorId)
        if (!hasText(item.body)) throw new ConflictError({ code: 'CONTENT_EMPTY' })
      }

      return repository.transaction(async (tx) => {
        const updated = await repository.changeContent(tx, id, item.version, {
          status: to,
          publishedAt: to === 'published' ? new Date() : null,
        })
        if (!updated) throw stale()
        await record(tx, actor, `content.${action}`, id, requestId)
        return updated
      })
    },

    async remove(actor: Principal, id: string, requestId: string) {
      if (!can(actor.role, 'content.delete')) throw new ForbiddenError()
      await owned(actor, id)
      await repository.transaction(async (tx) => {
        if (!(await repository.deleteContent(tx, id))) {
          throw new ConflictError({ code: 'CONTENT_PUBLISHED' })
        }
        await record(tx, actor, 'content.deleted', id, requestId)
      })
    },

    async setTerms(actor: Principal, id: string, termIds: string[]) {
      await owned(actor, id)
      const unique = [...new Set(termIds)]
      if ((await terms.countExisting(unique)) !== unique.length) {
        throw new NotFoundError({ code: 'TERM_NOT_FOUND' })
      }
      await terms.assign(id, unique)
    },

    async listAuthors(limit: number, cursor?: string) {
      return toPage(await repository.listAuthors(limit, after(cursor)), limit, encodeCursor)
    },

    createAuthor: repository.insertAuthor,

    async updateAuthor(id: string, changes: Parameters<typeof repository.updateAuthor>[1]) {
      const author = await repository.updateAuthor(id, changes)
      if (!author) throw new NotFoundError()
      return author
    },

    async listPublished(
      limit: number,
      cursor?: string,
      authorSlug?: string,
      filter: { category?: string; tag?: string; search?: string[]; postType?: PostType } = {},
    ) {
      const author = authorSlug ? await repository.findPublicAuthor(authorSlug) : undefined
      if (authorSlug && !author) throw new NotFoundError()
      const rows = await repository.listPublished(limit, after(cursor), author?.id, filter)
      const page = toPage(rows, limit, (row: { id: string; publishedAt: Date | null }) =>
        encodeCursor({ id: row.id, createdAt: row.publishedAt ?? new Date(0) }),
      )
      return { ...page, items: await withTerms(page.items) }
    },

    async postTypeCounts() {
      const rows = await repository.countPublishedByPostType()
      const counts = new Map(rows.map((row) => [row.postType, row.count]))
      return POST_TYPES.map((postType) => ({ postType, count: counts.get(postType) ?? 0 }))
    },

    async getPublished(slug: string) {
      const item = await repository.findPublished(slug)
      if (!item) throw new NotFoundError()
      const [result] = await withTerms([item])
      return result
    },

    async listPopular(limit: number, postType?: PostType) {
      return withTerms(await repository.listPopular(limit, postType))
    },

    async getAuthor(slug: string) {
      const author = await repository.findPublicAuthor(slug)
      if (!author) throw new NotFoundError()
      return author
    },

    async search(query: string, limit: number, cursor?: string, postType?: PostType) {
      const rows = await repository.listPublished(limit, after(cursor), undefined, {
        search: searchTokens(query),
        postType,
      })
      const page = toPage(rows, limit, (row) =>
        encodeCursor({ id: row.id, createdAt: row.publishedAt ?? new Date(0) }),
      )
      const bodies = await repository.findBodies(page.items.map((item) => item.id))
      const items = (await withTerms(page.items)).map((item) => {
        const body = bodies.find((row) => row.id === item.id)?.body
        return { ...item, snippet: body ? buildSnippet(body, item.summary, query) : null }
      })
      return { ...page, items }
    },

    async searchCounts(query: string) {
      const rows = await repository.countByPostType(searchTokens(query))
      const typeCounts = POST_TYPES.map((postType) => ({
        postType,
        count: rows.find((row) => row.postType === postType)?.count ?? 0,
      }))
      return { total: typeCounts.reduce((sum, row) => sum + row.count, 0), typeCounts }
    },

    async statusCounts(actor: Principal) {
      const createdBy = can(actor.role, 'content.update.any') ? undefined : actor.userId
      const rows = await repository.countByStatus(createdBy)
      const of = (status: Status) => rows.find((row) => row.status === status)?.count ?? 0
      const counts = { draft: of('draft'), published: of('published'), archived: of('archived') }
      return { total: counts.draft + counts.published + counts.archived, ...counts }
    },

    listTeam: repository.listTeam,
  }
}

export type EditorialService = ReturnType<typeof createEditorialService>
