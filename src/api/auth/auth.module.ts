import type { AuditRecorder } from '@/common/audit'
import type { Database } from '@/common/database'

import { createAuthService } from './application/auth.service'
import { createAdminAccount } from './application/create-admin'
import { createAuthRepository } from './infrastructure/auth.repository'
import { type AuthRoutesOptions, createAuthRoutes } from './presentation/auth.routes'

export function createAuthModule(db: Database, audit: AuditRecorder, options: AuthRoutesOptions) {
  const service = createAuthService(createAuthRepository(db), audit)
  const { routes, authenticate, csrf } = createAuthRoutes(service, options)
  return { module: { basePath: '/admin/auth', routes }, authenticate, csrf }
}

export function createAdmin(db: Database, input: Parameters<typeof createAdminAccount>[1]) {
  return createAdminAccount(createAuthRepository(db), input)
}
