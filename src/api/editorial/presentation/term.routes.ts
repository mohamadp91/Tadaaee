import { Hono } from 'hono'
import { z } from 'zod'

import { NotFoundError } from '@/common/errors'
import { type AppEnv, created, noContent, ok, validate } from '@/common/http'
import { requirePermission } from '@/common/security'

import { slugSchema } from '../domain/body'
import type { TermRepository } from '../infrastructure/term.repository'
import type { Guards } from './editorial.routes'

const idParam = z.strictObject({ id: z.uuid() })
const shape = { slug: slugSchema, name: z.string().trim().min(1).max(100) }

/** Plain create, read, update and delete, so there is no service layer. */
export function createTermRoutes(
  repository: TermRepository,
  kind: 'category' | 'tag',
  { authenticate, csrf }: Guards,
) {
  const routes = new Hono<AppEnv>()
  routes.use('*', authenticate, requirePermission('content.create'), csrf.protect)
  const manage = requirePermission('taxonomy.manage')

  routes.get('/', async (c) => ok(c, await repository.list(kind)))
  routes.post('/', manage, validate('json', z.strictObject(shape)), async (c) =>
    created(c, await repository.insert({ ...c.req.valid('json'), kind })),
  )
  routes.patch(
    '/:id',
    manage,
    validate('param', idParam),
    validate('json', z.strictObject(shape).partial()),
    async (c) => {
      const term = await repository.update(kind, c.req.valid('param').id, c.req.valid('json'))
      if (!term) throw new NotFoundError()
      return ok(c, term)
    },
  )
  routes.delete('/:id', manage, validate('param', idParam), async (c) => {
    await repository.remove(kind, c.req.valid('param').id)
    return noContent(c)
  })

  return routes
}
