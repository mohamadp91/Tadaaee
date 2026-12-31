import { integer, jsonb, pgTable } from 'drizzle-orm/pg-core'

import { timestamps } from '@/common/database'

export interface SiteSettings {
  title: string
  description: string
  about: string
  socialLinks: { platform: string; url: string }[]
  hero?: { title: string; text: string; mediaId: string | null }
  contact?: {
    email?: string
    phone?: string
    telegram?: string
    instagram?: string
    eitaa?: string
  }
  defaultCovers?: Record<string, string>
  seo?: { title: string; description: string }
  weeklyQuote?: { text: string; attribution: string } | null
}

export const siteSettings = pgTable('site_settings', {
  id: integer().primaryKey(),
  data: jsonb().$type<SiteSettings>().notNull(),
  ...timestamps(),
})
