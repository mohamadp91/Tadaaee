import type { AuditRecorder } from '@/common/audit'
import type { Database } from '@/common/database'

import { createCommunityService } from './application/community.service'
import { createCommunityRepository } from './infrastructure/community.repository'
import {
  createCommentModerationRoutes,
  createPublicCommunityRoutes,
  createRatingModerationRoutes,
} from './presentation/community.routes'
import type { Guards } from './presentation/editorial.routes'

export function createCommunityModules(
  db: Database,
  audit: AuditRecorder,
  guards: Guards,
  options: { secureCookies: boolean },
) {
  const service = createCommunityService(createCommunityRepository(db), audit)
  return [
    {
      basePath: '/public/content',
      routes: createPublicCommunityRoutes(service, options.secureCookies),
    },
    { basePath: '/admin/comments', routes: createCommentModerationRoutes(service, guards) },
    { basePath: '/admin/ratings', routes: createRatingModerationRoutes(service, guards) },
  ]
}
