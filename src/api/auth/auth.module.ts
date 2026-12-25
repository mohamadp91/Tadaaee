import type { AuditRecorder } from '@/common/audit'
import type { Database } from '@/common/database'

import { createAuthService } from './application/auth.service'
import { createAdminAccount } from './application/create-admin'
import { createUserService } from './application/user.service'
import { createAuthRepository } from './infrastructure/auth.repository'
import { createUserRepository } from './infrastructure/user.repository'
import { type AuthRoutesOptions, createAuthRoutes } from './presentation/auth.routes'
import { createProfileRoutes, createUserRoutes } from './presentation/user.routes'

export function createAuthModule(db: Database, audit: AuditRecorder, options: AuthRoutesOptions) {
  const service = createAuthService(createAuthRepository(db), audit)
  const { routes, authenticate, csrf } = createAuthRoutes(service, options)
  const userService = createUserService(createUserRepository(db), audit)
  return {
    module: { basePath: '/admin/auth', routes },
    userModule: {
      basePath: '/admin/users',
      routes: createUserRoutes(userService, { authenticate, csrf }),
    },
    profileModule: {
      basePath: '/admin/profile',
      routes: createProfileRoutes(userService, { authenticate, csrf }),
    },
    authenticate,
    csrf,
  }
}

export function createAdmin(db: Database, input: Parameters<typeof createAdminAccount>[1]) {
  return createAdminAccount(createAuthRepository(db), input)
}

export function deleteDeadSessions(db: Database): Promise<number> {
  return createAuthRepository(db).deleteDeadSessions(new Date())
}
