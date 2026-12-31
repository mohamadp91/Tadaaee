import { Hono } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { z } from 'zod'

import { type AppEnv, created, noContent, ok, paginated, validate } from '@/common/http'
import { pageQuerySchema, pageQueryShape } from '@/common/pagination'
import { generateToken, requirePermission } from '@/common/security'

import type { CommunityService } from '../application/community.service'
import { slugSchema } from '../domain/body'
import type { Guards } from './editorial.routes'

const slugParam = z.strictObject({ slug: slugSchema })
const idParam = z.strictObject({ id: z.uuid() })
const commentBody = z.strictObject({
  authorName: z.string().trim().min(1).max(60),
  body: z.string().trim().min(1).max(2000),
})
const ratingBody = z.strictObject({ score: z.number().int().min(1).max(5) })
const status = z.enum(['pending', 'approved', 'rejected'])

export function createPublicCommunityRoutes(service: CommunityService, secure: boolean) {
  const routes = new Hono<AppEnv>()
  const cookie = 'tadaee_voter'
  routes.get(
    '/:slug/comments',
    validate('param', slugParam),
    validate('query', pageQuerySchema),
    async (c) => {
      const { limit, cursor } = c.req.valid('query')
      return paginated(c, await service.approvedComments(c.req.valid('param').slug, limit, cursor))
    },
  )
  routes.post(
    '/:slug/comments',
    validate('param', slugParam),
    validate('json', commentBody),
    async (c) =>
      created(c, await service.addComment(c.req.valid('param').slug, c.req.valid('json'))),
  )
  routes.get('/:slug/rating', validate('param', slugParam), async (c) =>
    ok(c, await service.rating(c.req.valid('param').slug, getCookie(c, cookie))),
  )
  routes.put(
    '/:slug/rating',
    validate('param', slugParam),
    validate('json', ratingBody),
    async (c) => {
      const voter = getCookie(c, cookie) ?? generateToken()
      const summary = await service.rate(
        c.req.valid('param').slug,
        voter,
        c.req.valid('json').score,
      )
      setCookie(c, cookie, voter, {
        httpOnly: true,
        secure,
        sameSite: 'Lax',
        path: '/api/v1/public',
        maxAge: 365 * 24 * 60 * 60,
      })
      return ok(c, summary)
    },
  )
  return routes
}

export function createCommentModerationRoutes(service: CommunityService, guards: Guards) {
  const routes = new Hono<AppEnv>()
  routes.use('*', guards.authenticate, requirePermission('comments.moderate'), guards.csrf.protect)
  routes.get(
    '/',
    validate('query', z.strictObject({ ...pageQueryShape, status: status.default('pending') })),
    async (c) => {
      const query = c.req.valid('query')
      return paginated(c, await service.comments(query.status, query.limit, query.cursor))
    },
  )
  routes.post('/', validate('json', commentBody.extend({ contentId: z.uuid() })), async (c) =>
    created(c, await service.createByAdmin(c.var.auth, c.req.valid('json'), c.var.requestId)),
  )
  routes.patch(
    '/:id',
    validate('param', idParam),
    validate(
      'json',
      commentBody
        .partial()
        .extend({ status: status.optional() })
        .refine((body) => Object.keys(body).length > 0),
    ),
    async (c) => {
      const { id } = c.req.valid('param')
      return ok(c, await service.update(c.var.auth, id, c.req.valid('json'), c.var.requestId))
    },
  )
  routes.delete('/:id', validate('param', idParam), async (c) => {
    await service.removeComment(c.var.auth, c.req.valid('param').id, c.var.requestId)
    return noContent(c)
  })
  return routes
}

export function createRatingModerationRoutes(service: CommunityService, guards: Guards) {
  const routes = new Hono<AppEnv>()
  routes.use('*', guards.authenticate, requirePermission('ratings.moderate'), guards.csrf.protect)
  routes.get('/', validate('query', pageQuerySchema), async (c) => {
    const { limit, cursor } = c.req.valid('query')
    return paginated(c, await service.ratings(limit, cursor))
  })
  routes.delete('/:id', validate('param', idParam), async (c) => {
    await service.removeRating(c.var.auth, c.req.valid('param').id, c.var.requestId)
    return noContent(c)
  })
  return routes
}
