import type { AuditRecorder } from '@/common/audit'
import type { Database } from '@/common/database'

import { createEditorialService } from './application/editorial.service'
import { createEditorialRepository } from './infrastructure/editorial.repository'
import {
  createAuthorRoutes,
  createContentRoutes,
  createPublicRoutes,
  type Guards,
} from './presentation/editorial.routes'

export function createEditorialModules(db: Database, audit: AuditRecorder, guards: Guards) {
  const service = createEditorialService(createEditorialRepository(db), audit)
  return [
    { basePath: '/admin/content', routes: createContentRoutes(service, guards) },
    { basePath: '/admin/authors', routes: createAuthorRoutes(service, guards) },
    { basePath: '/public', routes: createPublicRoutes(service) },
  ]
}
