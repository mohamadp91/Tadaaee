import { Hono, type MiddlewareHandler } from 'hono'
import { z } from 'zod'

import { type AppEnv, created, noContent, ok, paginated, validate } from '@/common/http'
import { pageQuerySchema, pageQueryShape } from '@/common/pagination'
import { type Csrf, requirePermission } from '@/common/security'

import type { EditorialService } from '../application/editorial.service'
import { bodySchema, slugSchema } from '../domain/body'
import { postTypeSchema } from '../domain/post-type'

export interface Guards {
  readonly authenticate: MiddlewareHandler<AppEnv>
  readonly csrf: Csrf
}

const idParam = z.strictObject({ id: z.uuid() })
const slugParam = z.strictObject({ slug: slugSchema })

const draftShape = {
  slug: slugSchema,
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().max(500).nullable().optional(),
  body: bodySchema,
  postType: postTypeSchema,
  authorId: z.uuid(),
  coverMediaId: z.uuid().nullable().optional(),
  textAuthor: z.string().trim().min(1).max(100).nullable().optional(),
  seoTitle: z.string().trim().min(1).max(100).nullable().optional(),
  seoDescription: z.string().trim().min(1).max(200).nullable().optional(),
}
const createBody = z.strictObject(draftShape)
const updateBody = z
  .strictObject(draftShape)
  .partial()
  .extend({ version: z.number().int().min(1) })

const q = z.string().trim().min(2).max(100)

const authorShape = {
  slug: slugSchema,
  name: z.string().trim().min(1).max(100),
  bio: z.string().trim().max(5000).nullable().optional(),
  portraitMediaId: z.uuid().nullable().optional(),
  teamTitle: z.string().trim().min(1).max(100).nullable().optional(),
  teamOrder: z.number().int().min(0).max(1000).optional(),
  userId: z.uuid().nullable().optional(),
}

const adminQuery = z.strictObject({
  ...pageQueryShape,
  status: z.enum(['draft', 'published', 'archived']).optional(),
  postType: postTypeSchema.optional(),
})

export function createContentRoutes(service: EditorialService, { authenticate, csrf }: Guards) {
  const routes = new Hono<AppEnv>()
  routes.use('*', authenticate, requirePermission('content.create'), csrf.protect)

  routes.get('/', validate('query', adminQuery), async (c) =>
    paginated(c, await service.list(c.var.auth, c.req.valid('query'))),
  )
  routes.get('/counts', async (c) => ok(c, await service.statusCounts(c.var.auth)))

  routes.get('/:id', validate('param', idParam), async (c) =>
    ok(c, await service.get(c.var.auth, c.req.valid('param').id)),
  )
  routes.post('/', validate('json', createBody), async (c) =>
    created(c, await service.create(c.var.auth, c.req.valid('json'), c.var.requestId)),
  )
  routes.patch('/:id', validate('param', idParam), validate('json', updateBody), async (c) => {
    const { version, ...changes } = c.req.valid('json')
    const { id } = c.req.valid('param')
    return ok(c, await service.update(c.var.auth, id, version, changes, c.var.requestId))
  })

  for (const action of ['publish', 'unpublish', 'archive'] as const) {
    routes.post(`/:id/${action}`, async (c) => {
      const { id } = idParam.parse(c.req.param())
      return ok(c, await service.transition(c.var.auth, id, action, c.var.requestId))
    })
  }

  routes.delete('/:id', validate('param', idParam), async (c) => {
    await service.remove(c.var.auth, c.req.valid('param').id, c.var.requestId)
    return noContent(c)
  })

  routes.put(
    '/:id/terms',
    validate('param', idParam),
    validate('json', z.strictObject({ termIds: z.array(z.uuid()).max(30) })),
    async (c) => {
      await service.setTerms(c.var.auth, c.req.valid('param').id, c.req.valid('json').termIds)
      return noContent(c)
    },
  )

  return routes
}

export function createAuthorRoutes(service: EditorialService, { authenticate, csrf }: Guards) {
  const routes = new Hono<AppEnv>()
  routes.use('*', authenticate, requirePermission('content.create'), csrf.protect)
  const manage = requirePermission('authors.manage')

  routes.get('/', validate('query', pageQuerySchema), async (c) => {
    const { limit, cursor } = c.req.valid('query')
    return paginated(c, await service.listAuthors(limit, cursor))
  })
  routes.post('/', manage, validate('json', z.strictObject(authorShape)), async (c) =>
    created(c, await service.createAuthor(c.req.valid('json'))),
  )
  routes.patch(
    '/:id',
    manage,
    validate('param', idParam),
    validate('json', z.strictObject(authorShape).partial()),
    async (c) => ok(c, await service.updateAuthor(c.req.valid('param').id, c.req.valid('json'))),
  )

  return routes
}

export function createPublicRoutes(service: EditorialService) {
  const routes = new Hono<AppEnv>()
  const publicQuery = z.strictObject({
    ...pageQueryShape,
    category: slugSchema.optional(),
    tag: slugSchema.optional(),
    postType: postTypeSchema.optional(),
  })

  routes.get('/content', validate('query', publicQuery), async (c) => {
    const { limit, cursor, category, tag, postType } = c.req.valid('query')
    return paginated(
      c,
      await service.listPublished(limit, cursor, undefined, { category, tag, postType }),
    )
  })
  routes.get('/content/:slug', validate('param', slugParam), async (c) =>
    ok(c, await service.getPublished(c.req.valid('param').slug)),
  )
  routes.get(
    '/search',
    validate(
      'query',
      z.strictObject({ ...pageQueryShape, q, postType: postTypeSchema.optional() }),
    ),
    async (c) => {
      const { limit, cursor, postType, ...query } = c.req.valid('query')
      return paginated(c, await service.search(query.q, limit, cursor, postType))
    },
  )
  routes.get('/search/counts', validate('query', z.strictObject({ q })), async (c) =>
    ok(c, await service.searchCounts(c.req.valid('query').q)),
  )
  routes.get('/post-types', async (c) => ok(c, await service.postTypeCounts()))
  routes.get(
    '/popular',
    validate(
      'query',
      z.strictObject({
        limit: z.coerce.number().int().min(1).max(20).default(6),
        postType: postTypeSchema.optional(),
      }),
    ),
    async (c) => {
      const { limit, postType } = c.req.valid('query')
      return ok(c, await service.listPopular(limit, postType))
    },
  )
  routes.get('/team', async (c) => ok(c, await service.listTeam()))
  routes.get('/authors/:slug', validate('param', slugParam), async (c) =>
    ok(c, await service.getAuthor(c.req.valid('param').slug)),
  )
  routes.get(
    '/authors/:slug/content',
    validate('param', slugParam),
    validate('query', pageQuerySchema),
    async (c) => {
      const { limit, cursor } = c.req.valid('query')
      return paginated(c, await service.listPublished(limit, cursor, c.req.valid('param').slug))
    },
  )

  return routes
}
