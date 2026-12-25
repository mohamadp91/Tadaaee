import { type Context, Hono } from 'hono'
import { z } from 'zod'

import { type AppEnv, created, noContent, ok, paginated, validate } from '@/common/http'
import { pageQuerySchema } from '@/common/pagination'
import { requestBodyLimit, requireContentType, requirePermission } from '@/common/security'

import type { MediaService } from '../application/media.service'
import type { Guards } from './editorial.routes'

const idParam = z.strictObject({ id: z.uuid() })

const send = (
  c: Context<AppEnv>,
  file: { bytes: Uint8Array; contentType: string },
  cache: string,
) =>
  c.body(new Uint8Array(file.bytes), 200, {
    'Content-Type': file.contentType,
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
  })

export function createMediaRoutes(service: MediaService, { authenticate, csrf }: Guards) {
  const routes = new Hono<AppEnv>()
  routes.use('*', authenticate, requirePermission('content.create'), csrf.protect)

  routes.post(
    '/',
    requestBodyLimit({ maxBytes: 5 * 1024 * 1024 }),
    requireContentType(['image/jpeg', 'image/png', 'image/webp']),
    async (c) => {
      const bytes = new Uint8Array(await c.req.arrayBuffer())
      const { storageKey, ...item } = await service.upload(c.var.auth, bytes)
      return created(c, item)
    },
  )
  routes.get('/', validate('query', pageQuerySchema), async (c) => {
    const { limit, cursor } = c.req.valid('query')
    const page = await service.list(c.var.auth, limit, cursor)
    return paginated(c, { ...page, items: page.items.map(({ storageKey, ...item }) => item) })
  })
  routes.get('/:id/file', validate('param', idParam), async (c) =>
    send(c, await service.preview(c.var.auth, c.req.valid('param').id), 'private, no-store'),
  )
  routes.patch(
    '/:id',
    validate('param', idParam),
    validate('json', z.strictObject({ alt: z.string().trim().max(300) })),
    async (c) => {
      const { id } = c.req.valid('param')
      const item = await service.setAlt(c.var.auth, id, c.req.valid('json').alt)
      return ok(c, { id, alt: item?.alt })
    },
  )
  routes.delete('/:id', validate('param', idParam), async (c) => {
    await service.remove(c.var.auth, c.req.valid('param').id)
    return noContent(c)
  })

  return routes
}

export function createPublicMediaRoutes(service: MediaService) {
  const routes = new Hono<AppEnv>()
  routes.get('/:id', validate('param', idParam), async (c) =>
    send(c, await service.publicFile(c.req.valid('param').id), 'public, max-age=300'),
  )
  return routes
}
