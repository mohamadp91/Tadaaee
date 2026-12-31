import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'

import { sql } from 'drizzle-orm'

import { idColumn, timestamps } from '@/common/database'

import type { Body } from '../domain/body'
import type { PostType } from '../domain/post-type'

export const media = pgTable('media', {
  id: idColumn(),
  storageKey: varchar({ length: 255 }).notNull().unique(),
  contentType: varchar({ length: 32 }).notNull(),
  size: integer().notNull(),
  status: varchar({ length: 8 }).$type<'pending' | 'ready'>().notNull().default('ready'),
  caption: varchar({ length: 500 }),
  credit: varchar({ length: 200 }),
  durationSec: integer(),
  pages: integer(),
  posterId: uuid(),
  transcript: text(),
  alt: varchar({ length: 300 }).notNull().default(''),
  createdBy: uuid().notNull(),
  ...timestamps(),
})

export const authors = pgTable('authors', {
  id: idColumn(),
  slug: varchar({ length: 160 }).notNull().unique(),
  name: varchar({ length: 100 }).notNull(),
  bio: text(),
  portraitMediaId: uuid().references(() => media.id, { onDelete: 'restrict' }),
  teamTitle: varchar({ length: 100 }),
  teamOrder: integer().notNull().default(0),
  userId: uuid().unique(),
  ...timestamps(),
})

export const terms = pgTable(
  'terms',
  {
    id: idColumn(),
    kind: varchar({ length: 16 }).$type<'category' | 'tag'>().notNull(),
    slug: varchar({ length: 160 }).notNull(),
    name: varchar({ length: 100 }).notNull(),
    ...timestamps(),
  },
  (table) => [unique().on(table.kind, table.slug)],
)

export const content = pgTable(
  'content',
  {
    id: idColumn(),
    type: varchar({ length: 16 }).$type<Body['type']>().notNull(),
    postType: varchar({ length: 16 }).$type<PostType>().notNull(),
    status: varchar({ length: 16 })
      .$type<'draft' | 'published' | 'archived'>()
      .notNull()
      .default('draft'),
    slug: varchar({ length: 160 }).notNull().unique(),
    title: varchar({ length: 200 }).notNull(),
    summary: varchar({ length: 500 }),
    body: jsonb().$type<Body>().notNull(),
    searchText: text().notNull().default(''),
    textAuthor: varchar({ length: 100 }),
    seoTitle: varchar({ length: 100 }),
    seoDescription: varchar({ length: 200 }),
    coverMediaId: uuid().references(() => media.id, { onDelete: 'restrict' }),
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
    index('content_post_type_idx').on(table.postType, table.status, table.publishedAt, table.id),
    check(
      'content_post_type_valid',
      sql`${table.postType} in ('shabzi', 'ravi', 'daricheh', 'hezartu', 'panjareh', 'qafaseh', 'shabahang', 'karaneh', 'others')`,
    ),
    check(
      'content_post_type_body',
      sql`(${table.postType} = 'shabahang') = (${table.type} = 'poem')`,
    ),
  ],
)

export const contentTerms = pgTable(
  'content_terms',
  {
    contentId: uuid()
      .notNull()
      .references(() => content.id, { onDelete: 'cascade' }),
    termId: uuid()
      .notNull()
      .references(() => terms.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.contentId, table.termId] }),
    index('content_terms_term_idx').on(table.termId),
  ],
)
