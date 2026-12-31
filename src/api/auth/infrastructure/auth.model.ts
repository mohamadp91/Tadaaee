import { boolean, index, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core'

import { createdAtColumn, idColumn, timestamps } from '@/common/database'
import type { Role } from '@/common/http'

const instant = () => timestamp({ withTimezone: true, precision: 3, mode: 'date' })

export const users = pgTable('users', {
  id: idColumn(),
  email: varchar({ length: 254 }).notNull().unique(),
  passwordHash: varchar({ length: 255 }).notNull(),
  displayName: varchar({ length: 100 }).notNull(),
  firstName: varchar({ length: 60 }),
  lastName: varchar({ length: 60 }),
  phone: varchar({ length: 20 }),
  role: varchar({ length: 16 }).$type<Role>().notNull(),
  active: boolean().notNull().default(true),
  ...timestamps(),
})

export const sessions = pgTable(
  'sessions',
  {
    id: idColumn(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: instant().notNull(),
    revokedAt: instant(),
    ...timestamps(),
  },
  (table) => [index('sessions_user_idx').on(table.userId)],
)

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: idColumn(),
    sessionId: uuid()
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    tokenHash: varchar({ length: 64 }).notNull().unique(),
    usedAt: instant(),
    createdAt: createdAtColumn(),
  },
  (table) => [index('refresh_tokens_session_idx').on(table.sessionId)],
)
