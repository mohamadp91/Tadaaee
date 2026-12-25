import type { MiddlewareHandler } from 'hono'

import { ForbiddenError, UnauthenticatedError } from '@/common/errors'
import type { AppEnv, Role } from '@/common/http'

const writer = [
  'content.read',
  'content.create',
  'content.update.own',
  'content.publish.own',
  'profile.manage',
] as const

const admin = [
  ...writer,
  'content.update.any',
  'content.publish.any',
  'content.delete',
  'comments.moderate',
  'ratings.moderate',
  'users.manage',
  'authors.manage',
  'taxonomy.manage',
  'site_settings.manage',
] as const

export type Permission = (typeof admin)[number]

const BY_ROLE: Record<Role, readonly Permission[]> = {
  admin,
  writer,
  user: ['content.read', 'profile.manage'],
}

export function can(role: Role, permission: Permission): boolean {
  return BY_ROLE[role].includes(permission)
}

export function requirePermission(permission: Permission): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const principal = c.var.auth
    if (!principal) throw new UnauthenticatedError()
    if (!can(principal.role, permission)) throw new ForbiddenError()
    await next()
  }
}
