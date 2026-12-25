import { index, pgTable, uuid, varchar } from 'drizzle-orm/pg-core'

import { createdAtColumn, idColumn } from '@/common/database'

export const auditEvents = pgTable(
  'audit_events',
  {
    id: idColumn(),
    actorId: uuid(),
    action: varchar({ length: 100 }).notNull(),
    requestId: varchar({ length: 100 }).notNull(),
    targetType: varchar({ length: 50 }),
    targetId: uuid(),
    createdAt: createdAtColumn(),
  },
  (table) => [index('audit_events_created_idx').on(table.createdAt, table.id)],
)
