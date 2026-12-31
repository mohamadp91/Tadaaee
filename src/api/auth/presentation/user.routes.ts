import { Hono } from 'hono'
import { z } from 'zod'

import { type AppEnv, created, noContent, ok, validate } from '@/common/http'
import { type Csrf, requirePermission } from '@/common/security'

import type { UserService } from '../application/user.service'
import type { MiddlewareHandler } from 'hono'

interface Guards {
  readonly authenticate: MiddlewareHandler<AppEnv>
  readonly csrf: Csrf
}

const role = z.enum(['admin', 'writer', 'user'])
const userId = z.uuid()

const name = z.string().trim().min(1).max(60).nullable().optional()

const nameShape = {
  firstName: name,
  lastName: name,
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{7,15}$/)
    .nullable()
    .optional(),
}

const createUserBody = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(12).max(128),
  displayName: z.string().trim().min(1).max(100),
  role,
  ...nameShape,
})

const updateUserBody = z
  .strictObject({
    ...nameShape,
    displayName: z.string().trim().min(1).max(100).optional(),
    role: role.optional(),
    active: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0)

const passwordBody = z.strictObject({ password: z.string().min(12).max(128) })

export function createUserRoutes(service: UserService, { authenticate, csrf }: Guards) {
  const routes = new Hono<AppEnv>()
  routes.use('*', authenticate, requirePermission('users.manage'), csrf.protect)

  routes.get('/', async (c) => ok(c, { items: await service.list() }))

  routes.post('/', validate('json', createUserBody), async (c) => {
    const user = await service.create(c.req.valid('json'), c.var.auth.userId, c.var.requestId)
    return created(c, { user })
  })

  routes.get('/:id', validate('param', z.strictObject({ id: userId })), async (c) =>
    ok(c, { user: await service.get(c.req.valid('param').id) }),
  )

  routes.patch(
    '/:id',
    validate('param', z.strictObject({ id: userId })),
    validate('json', updateUserBody),
    async (c) =>
      ok(c, {
        user: await service.update(
          c.req.valid('param').id,
          c.req.valid('json'),
          c.var.auth.userId,
          c.var.requestId,
        ),
      }),
  )

  routes.put(
    '/:id/password',
    validate('param', z.strictObject({ id: userId })),
    validate('json', passwordBody),
    async (c) => {
      await service.resetPassword(
        c.req.valid('param').id,
        c.req.valid('json').password,
        c.var.auth.userId,
        c.var.requestId,
      )
      return noContent(c)
    },
  )

  return routes
}

const profileBody = z
  .strictObject({ ...nameShape, displayName: z.string().trim().min(1).max(100).optional() })
  .refine((body) => Object.keys(body).length > 0)

export function createProfileRoutes(service: UserService, { authenticate, csrf }: Guards) {
  const routes = new Hono<AppEnv>()
  routes.use('*', authenticate, csrf.protect)

  routes.get('/', async (c) => ok(c, await service.get(c.var.auth.userId)))

  routes.patch('/', validate('json', profileBody), async (c) =>
    ok(c, {
      user: await service.updateProfile(c.var.auth, c.req.valid('json'), c.var.requestId),
    }),
  )

  routes.put('/', validate('json', changePasswordBody), async (c) => {
    const { currentPassword, password } = c.req.valid('json')
    await service.changePassword(c.var.auth, currentPassword, password, c.var.requestId)
    return noContent(c)
  })

  return routes
}

const changePasswordBody = z.strictObject({
  currentPassword: z.string().min(1).max(128),
  password: z.string().min(12).max(128),
})
