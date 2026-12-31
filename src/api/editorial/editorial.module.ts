import { Hono } from 'hono'

import type { AuditRecorder } from '@/common/audit'
import type { Database } from '@/common/database'
import { type AppEnv, ok } from '@/common/http'
import type { FileStorage } from '@/common/storage'

import { createEditorialService } from './application/editorial.service'
import { createMediaService } from './application/media.service'
import { createEditorialRepository } from './infrastructure/editorial.repository'
import { createMediaRepository } from './infrastructure/media.repository'
import { createTermRepository } from './infrastructure/term.repository'
import {
  createAuthorRoutes,
  createContentRoutes,
  createPublicRoutes,
  type Guards,
} from './presentation/editorial.routes'
import { createMediaRoutes, createPublicMediaRoutes } from './presentation/media.routes'
import { createTermRoutes } from './presentation/term.routes'

export function createEditorialModules(
  db: Database,
  audit: AuditRecorder,
  storage: FileStorage,
  guards: Guards,
  isSiteMedia: (id: string) => Promise<boolean>,
) {
  const media = createMediaRepository(db)
  const terms = createTermRepository(db)
  const service = createEditorialService(createEditorialRepository(db), audit, media, terms)
  const files = createMediaService(media, storage, isSiteMedia)
  return [
    { basePath: '/admin/content', routes: createContentRoutes(service, guards) },
    { basePath: '/admin/authors', routes: createAuthorRoutes(service, guards) },
    { basePath: '/admin/media', routes: createMediaRoutes(files, guards) },
    { basePath: '/admin/categories', routes: createTermRoutes(terms, 'category', guards) },
    { basePath: '/admin/tags', routes: createTermRoutes(terms, 'tag', guards) },
    { basePath: '/public/media', routes: createPublicMediaRoutes(files) },
    {
      basePath: '/public/categories',
      routes: new Hono<AppEnv>().get('/', async (c) => ok(c, await terms.list('category'))),
    },
    {
      basePath: '/public/tags',
      routes: new Hono<AppEnv>().get('/', async (c) => ok(c, await terms.list('tag'))),
    },
    { basePath: '/public', routes: createPublicRoutes(service) },
  ]
}
