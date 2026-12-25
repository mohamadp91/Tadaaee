import { sql } from 'drizzle-orm'
import { check, index, integer, pgTable, unique, uuid, varchar } from 'drizzle-orm/pg-core'

import { idColumn, timestamps } from '@/common/database'

import { content } from './editorial.model'

const contentId = () =>
  uuid()
    .notNull()
    .references(() => content.id, { onDelete: 'cascade' })

export const comments = pgTable(
  'comments',
  {
    id: idColumn(),
    contentId: contentId(),
    authorName: varchar({ length: 60 }).notNull(),
    body: varchar({ length: 2000 }).notNull(),
    status: varchar({ length: 16 })
      .$type<'pending' | 'approved' | 'rejected'>()
      .notNull()
      .default('pending'),
    ...timestamps(),
  },
  (table) => [
    index('comments_content_idx').on(table.contentId, table.status, table.createdAt, table.id),
    index('comments_moderation_idx').on(table.status, table.createdAt, table.id),
  ],
)

export const ratings = pgTable(
  'ratings',
  {
    id: idColumn(),
    contentId: contentId(),
    voterHash: varchar({ length: 64 }).notNull(),
    score: integer().notNull(),
    ...timestamps(),
  },
  (table) => [
    unique().on(table.contentId, table.voterHash),
    index('ratings_created_idx').on(table.createdAt, table.id),
    check('ratings_score_range', sql`${table.score} between 1 and 5`),
  ],
)
