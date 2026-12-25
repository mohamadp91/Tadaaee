import { integer, jsonb, pgTable } from 'drizzle-orm/pg-core'

import { timestamps } from '@/common/database'

export interface SiteSettings {
  title: string
  description: string
  about: string
  socialLinks: { platform: string; url: string }[]
}

export const siteSettings = pgTable('site_settings', {
  id: integer().primaryKey(),
  data: jsonb().$type<SiteSettings>().notNull(),
  ...timestamps(),
})
