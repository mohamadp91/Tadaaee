import { index, integer, jsonb, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core'

import { idColumn, timestamps } from '@/common/database'

import type { Body } from '../domain/body'

export const authors = pgTable('authors', {
  id: idColumn(),
  slug: varchar({ length: 160 }).notNull().unique(),
  name: varchar({ length: 100 }).notNull(),
  bio: text(),
  userId: uuid().unique(),
  ...timestamps(),
})

export const content = pgTable(
  'content',
  {
    id: idColumn(),
    type: varchar({ length: 16 }).$type<Body['type']>().notNull(),
    status: varchar({ length: 16 })
      .$type<'draft' | 'published' | 'archived'>()
      .notNull()
      .default('draft'),
    slug: varchar({ length: 160 }).notNull().unique(),
    title: varchar({ length: 200 }).notNull(),
    summary: varchar({ length: 500 }),
    body: jsonb().$type<Body>().notNull(),
    authorId: uuid()
      .notNull()
      .references(() => authors.id, { onDelete: 'restrict' }),
    createdBy: uuid().notNull(),
    version: integer().notNull().default(1),
    publishedAt: timestamp({ withTimezone: true, precision: 3, mode: 'date' }),
    ...timestamps(),
  },
  (table) => [
    index('content_public_idx').on(table.status, table.publishedAt, table.id),
    index('content_author_idx').on(table.authorId, table.status, table.publishedAt),
    index('content_admin_idx').on(table.createdBy, table.createdAt, table.id),
  ],
)
