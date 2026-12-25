import { eq } from 'drizzle-orm'
import { Hono, type MiddlewareHandler } from 'hono'
import { z } from 'zod'

import type { AuditRecorder } from '@/common/audit'
import { type Database, runInTransaction } from '@/common/database'
import { type AppEnv, ok, validate } from '@/common/http'
import { type Csrf, requirePermission } from '@/common/security'

import { type SiteSettings, siteSettings } from './infrastructure/site.model'

const DEFAULTS: SiteSettings = { title: 'تادائی', description: '', about: '', socialLinks: [] }

const body = z.strictObject({
  title: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500),
  about: z.string().trim().max(10_000),
  socialLinks: z
    .array(
      z.strictObject({
        platform: z.string().trim().min(1).max(30),
        url: z.url({ protocol: /^https$/ }).max(2048),
      }),
    )
    .max(10),
})

export function createSiteModules(
  db: Database,
  audit: AuditRecorder,
  guards: { authenticate: MiddlewareHandler<AppEnv>; csrf: Csrf },
) {
  const read = async () => {
    const [row] = await db.select().from(siteSettings).where(eq(siteSettings.id, 1))
    return row?.data ?? DEFAULTS
  }

  const admin = new Hono<AppEnv>()
  admin.use(
    '*',
    guards.authenticate,
    requirePermission('site_settings.manage'),
    guards.csrf.protect,
  )
  admin.get('/', async (c) => ok(c, await read()))
  admin.put('/', validate('json', body), async (c) => {
    const data = c.req.valid('json')
    await runInTransaction(db, async (tx) => {
      await tx
        .insert(siteSettings)
        .values({ id: 1, data })
        .onConflictDoUpdate({ target: siteSettings.id, set: { data, updatedAt: new Date() } })
      await audit.record(
        {
          actorId: c.var.auth.userId,
          action: 'site.settingsChanged',
          requestId: c.var.requestId,
        },
        tx,
      )
    })
    return ok(c, data)
  })

  return [
    { basePath: '/admin/site-settings', routes: admin },
    {
      basePath: '/public/site',
      routes: new Hono<AppEnv>().get('/', async (c) => ok(c, await read())),
    },
  ]
}
